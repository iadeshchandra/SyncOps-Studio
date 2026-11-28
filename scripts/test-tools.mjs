#!/usr/bin/env node
/**
 * Golden battery for the Studio Tools engines.
 *
 * Compiles the three pure engines (lostConversions, utm, datalayerValidator)
 * with the project's own TypeScript, then asserts hand-computed expected
 * values — including Google's documented GA4 examples and the edge cases
 * where free tools usually lie (duplicate UTM params, legal item-less
 * refunds, tax+shipping reconciliation).
 *
 * Run before every push that touches src/lib or src/data/tools.ts:
 *   node scripts/test-tools.mjs
 * Exit code 0 = every case passed.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'syncops-tool-tests-'));
const require = createRequire(import.meta.url);

execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/typescript/bin/tsc'),
    'src/lib/lostConversions.ts',
    'src/lib/utm.ts',
    'src/lib/datalayerValidator.ts',
    'src/data/tools.ts',
    '--outDir', out,
    '--module', 'commonjs',
    '--target', 'es2020',
    '--skipLibCheck',
  ],
  { cwd: root, stdio: 'pipe' },
);

const { computeLostConversions } = require(join(out, 'lib/lostConversions.js'));
const { buildUtmUrl, cleanUtmValue } = require(join(out, 'lib/utm.js'));
const { validateDataLayer } = require(join(out, 'lib/datalayerValidator.js'));

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) {
    passed += 1;
    console.log(`  PASS ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name} ${extra}`);
  }
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

console.log('Lost-conversions calculator');
{
  const r = computeLostConversions({ orders: 1000, aov: 60, adSpend: 0, missedShare: 0.25 });
  check('1000 orders @25% → 250 missed', near(r.missed, 250));
  check('recoverable 75–125 (30–50% band)', near(r.recLow, 75) && near(r.recHigh, 125));
  check('revenue $4,500–$7,500', near(r.revLow, 4500) && near(r.revHigh, 7500));
  check('yearly = monthly × 12', near(r.yearlyLow, 54000) && near(r.yearlyHigh, 90000));
  check('no spend → blindSpend null', r.blindSpend === null);
  const s = computeLostConversions({ orders: 1000, aov: 60, adSpend: 5000, missedShare: 0.25 });
  check('$5,000 spend @25% → $1,250 blind', near(s.blindSpend, 1250));
  const z = computeLostConversions({ orders: 0, aov: 60, adSpend: 0, missedShare: 0.25 });
  check('zero orders → invalid, zero missed', z.valid === false && near(z.missed, 0));
  const neg = computeLostConversions({ orders: -50, aov: -10, adSpend: -1, missedShare: 0.2 });
  check('negative inputs clamp to zero', neg.valid === false && near(neg.missed, 0));
  const frac = computeLostConversions({ orders: 333, aov: 10, adSpend: 0, missedShare: 0.15 });
  check('fractional orders keep precision (49.95)', near(frac.missed, 49.95));
}

console.log('UTM builder');
{
  check(
    'basic build',
    buildUtmUrl('https://shop.com/p', { source: 'facebook', medium: 'paid_social', campaign: 'spring_sale' }) ===
      'https://shop.com/p?utm_source=facebook&utm_medium=paid_social&utm_campaign=spring_sale',
  );
  check(
    'existing query preserved, & join',
    buildUtmUrl('https://shop.com/p?color=red', { source: 'google', medium: 'cpc', campaign: 'brand' }) ===
      'https://shop.com/p?color=red&utm_source=google&utm_medium=cpc&utm_campaign=brand',
  );
  check(
    'existing utm params REPLACED, never duplicated',
    buildUtmUrl('https://shop.com/p?utm_source=old&utm_medium=cpc&color=red', { source: 'facebook', medium: 'paid_social', campaign: 'x' }) ===
      'https://shop.com/p?color=red&utm_source=facebook&utm_medium=paid_social&utm_campaign=x',
  );
  check(
    'params land before #fragment',
    buildUtmUrl('https://shop.com/p#reviews', { source: 'google', medium: 'cpc', campaign: 'brand' }) ===
      'https://shop.com/p?utm_source=google&utm_medium=cpc&utm_campaign=brand#reviews',
  );
  check(
    'trailing ? does not double',
    buildUtmUrl('https://shop.com/p?', { source: 'google', medium: 'cpc', campaign: 'brand' }) ===
      'https://shop.com/p?utm_source=google&utm_medium=cpc&utm_campaign=brand',
  );
  check('clean: spaces → underscores + lowercase', cleanUtmValue('  Spring Sale 2026 ', true) === 'spring_sale_2026');
  check('clean: case kept when lowercase off', cleanUtmValue('Spring Sale', false) === 'Spring_Sale');
  check(
    'unicode value percent-encoded',
    buildUtmUrl('https://shop.com/p', { source: 'google', medium: 'cpc', campaign: 'café' }).includes('utm_campaign=caf%C3%A9'),
  );
  check('empty params → base unchanged', buildUtmUrl('https://shop.com/p', { source: '', medium: '', campaign: '' }) === 'https://shop.com/p');
  check('empty base → empty', buildUtmUrl('   ', { source: 'a', medium: 'b', campaign: 'c' }) === '');
  check(
    'term + content included when given',
    buildUtmUrl('https://shop.com/p', { source: 'google', medium: 'cpc', campaign: 'brand', term: 'shoes', content: 'v2' }).endsWith('&utm_term=shoes&utm_content=v2'),
  );
}

console.log('GA4 dataLayer validator');
{
  const J = JSON.stringify;
  const doc = validateDataLayer(J({ event: 'purchase', ecommerce: { transaction_id: 'T_12345', value: 25.42, tax: 4.9, shipping: 5.99, currency: 'USD', items: [{ item_id: 'SKU_12345', item_name: 'Stan and Friends Tee', price: 9.99, quantity: 1 }, { item_id: 'SKU_67890', item_name: 'Pet Tee', price: 4.54, quantity: 1 }] } }));
  check("Google's documented purchase example passes clean", doc.errors === 0 && doc.warnings === 0, `e=${doc.errors} w=${doc.warnings}`);
  const refund = validateDataLayer(J({ event: 'refund', ecommerce: { transaction_id: 'T_12345', currency: 'USD', value: 25.42 } }));
  check('refund without items is legal (no false error)', refund.errors === 0);
  const promo = validateDataLayer(J({ event: 'view_promotion', ecommerce: { promotion_id: 'P_1', promotion_name: 'Sale' } }));
  check('view_promotion without items is legal', promo.errors === 0 && promo.warnings === 0);
  const noCurr = validateDataLayer(J({ event: 'purchase', ecommerce: { transaction_id: 'T_1', value: 10, items: [{ item_id: 'A', price: 10, quantity: 1 }] } }));
  check('purchase missing currency → 1 error', noCurr.errors === 1);
  const dup = validateDataLayer(J([{ event: 'purchase', ecommerce: { transaction_id: 'T_9', value: 5, currency: 'USD', items: [{ item_id: 'A', price: 5, quantity: 1 }] } }, { event: 'purchase', ecommerce: { transaction_id: 'T_9', value: 5, currency: 'USD', items: [{ item_id: 'A', price: 5, quantity: 1 }] } }]));
  check('duplicate transaction_id → error', dup.errors >= 1);
  const reset = validateDataLayer(J([{ ecommerce: null }, { event: 'gtm.js', 'gtm.start': 1 }]));
  check('ecommerce:null reset + gtm.js → notes only', reset.errors === 0 && reset.warnings === 0);
  const garbage = validateDataLayer('hello world, not json');
  check('garbage input → honest parse error', typeof garbage.parseError === 'string');
  const topLevel = validateDataLayer(J({ event: 'purchase', items: [{ item_id: 'A' }] }));
  check('items outside ecommerce object → warning, not silence', topLevel.warnings >= 1);
  const mismatch = validateDataLayer(J({ event: 'purchase', ecommerce: { transaction_id: 'T_2', value: 999, currency: 'USD', items: [{ item_id: 'A', price: 10, quantity: 1 }] } }));
  check('items sum ≠ value → warning', mismatch.warnings >= 1 && mismatch.errors === 0);
}

rmSync(out, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
