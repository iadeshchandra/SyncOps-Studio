#!/usr/bin/env node
/**
 * Golden battery for the Studio Tools engines.
 *
 * Compiles the pure engines (lostConversions, utm, datalayerValidator,
 * trackingChecker, consentMode, sgtmCost, signalLeakage, ogPreview)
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
    'src/lib/trackingChecker.ts',
    'src/lib/consentMode.ts',
    'src/lib/sgtmCost.ts',
    'src/lib/signalLeakage.ts',
    'src/lib/ogPreview.ts',
    'src/lib/imageCompressor.ts',
    'src/lib/robotsSitemap.ts',
    'src/lib/driveDownload.ts',
    'src/lib/qrGenerator.ts',
    'src/lib/toolVisibility.ts',
    'src/data/tools.ts',
    'src/data/content.ts',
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
const { scanTracking, normaliseSiteUrl, extractGtmIds } = require(join(out, 'lib/trackingChecker.js'));
const { analyseConsent, generateConsentSnippets } = require(join(out, 'lib/consentMode.js'));
const { estimateSgtm, requestsFromSessions } = require(join(out, 'lib/sgtmCost.js'));
const { computeSignalLeakage } = require(join(out, 'lib/signalLeakage.js'));
const { analyseOg, buildMetaTags, buildOgReport, hostOf, ogLeadLabel, truncateTitle, truncateDescription } = require(join(out, 'lib/ogPreview.js'));
const { analyseImage, buildImageReport, fitDimensions, formatBytes, formatWord, imageLeadLabel, mimeForFormat, outputFileName, percentSaved } = require(join(out, 'lib/imageCompressor.js'));
const { analyseRobotsSitemap, blockedUrls, buildRobotsReport, buildRobotsTxt, buildSitemapXml, decidingRule, hostOfUrl, parseUrlList, robotsLeadLabel, ruleMatchesPath, siteHostFromList } = require(join(out, 'lib/robotsSitemap.js'));
const { analyseDrive, buildDriveOutput, buildDriveReport, driveBulkLeadLabel, driveLeadLabel, kindWord, parseDriveLines, parseDriveLink, shortFileId, DRIVE_BULK_MAX } = require(join(out, 'lib/driveDownload.js'));
const { analyseQr, buildQrReport, contrastRatio, hasFinderPatterns, hostOfQrUrl, isQrUrl, makeQrMatrix, parseHexColor, printSizeCm, printSizeLabel, qrLeadLabel } = require(join(out, 'lib/qrGenerator.js'));
const { TOOLS } = require(join(out, 'data/tools.js'));
const { applyToolVisibility, cleanToolVisibilityMap, effectiveToolStatus, isToolVisibility, liveTools, publicTools } = require(join(out, 'lib/toolVisibility.js'));
const { PIPELINE_STEPS, withDefaultDeliverables } = require(join(out, 'data/content.js'));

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

console.log('Lite tracking checker');
{
  const html = '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script>' +
    '<script>fbq("init", "123456789012345"); fbq("track", "PageView");</script>' +
    '<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABCD1234"></script>';
  const r = scanTracking(html, null, ['homepage']);
  const byId = Object.fromEntries(r.findings.map((f) => [f.id, f]));
  check('GTM found with ID evidence', byId.gtm.state === 'found' && byId.gtm.ids.includes('GTM-ABC123'));
  check('GA4 found with ID evidence', byId.ga4.state === 'found' && byId.ga4.ids.includes('G-ABCD1234'));
  check('Meta found with pixel ID', byId.meta.state === 'found' && byId.meta.ids.includes('123456789012345'));
  check('TikTok honestly not-found in present sources', byId.tiktok.state === 'not-found');
  check('score counts only evaluable core checks', r.score && r.score.evaluable === 5 && r.score.found === 2);

  const container = 'var x = "AW-123456789"; var c = {ad_storage:"denied", analytics_storage:"denied", ad_user_data:"denied", ad_personalization:"denied"}; var e = {event_id: "abc"};';
  const r2 = scanTracking(null, container, ['container']);
  const by2 = Object.fromEntries(r2.findings.map((f) => [f.id, f]));
  check('container alone proves GTM', by2.gtm.state === 'found');
  check('Google Ads found in container', by2['google-ads'].state === 'found' && by2['google-ads'].ids.includes('AW-123456789'));
  check('Consent Mode v2 found (4 keys)', by2['consent-mode'].state === 'found' && by2['consent-mode'].ids.length === 4);
  check('server signals found via event_id', by2['server-signals'].state === 'found');

  const r3 = scanTracking(null, null);
  check('no sources → everything unknown, no score', r3.findings.every((f) => f.state === 'unknown') && r3.score === null);

  const dupHtml = '<script>fbq("init", "111111111111111");</script><script>fbq("init", "111111111111111");</script>';
  const r4 = scanTracking(dupHtml, null);
  check('double fbq init flagged as duplicate', r4.duplicates.some((d) => d.includes('more than once')));

  const sgHtml = '<script src="https://sgtm.example.com/gtm.js?id=GTM-XYZ999"></script>';
  const r5 = scanTracking(sgHtml, null);
  const by5 = Object.fromEntries(r5.findings.map((f) => [f.id, f]));
  check('first-party GTM domain = server-side signal', by5['server-signals'].state === 'found');

  const shell = '<html><head><title>App</title></head><body><div id="root"></div><script type="module" src="/assets/index-abc.js"></script></body></html>';
  const r6 = scanTracking(shell, null);
  check('JS app shell → shellOnly, no invented verdict', r6.shellOnly === true);
  check('real source with one found signal → not shellOnly', scanTracking(html, null).shellOnly === false);

  check('normalise adds https + strips www', normaliseSiteUrl('www.shop.com')?.host === 'shop.com');
  check('normalise rejects nonsense', normaliseSiteUrl('not a url') === null);
  check('extractGtmIds dedupes', JSON.stringify(extractGtmIds('GTM-AAA111 GTM-AAA111 GTM-BBB222')) === JSON.stringify(['GTM-AAA111', 'GTM-BBB222']));

  // --- Consent Mode v2 (Phase 4) ---
  const GOOD_CONSENT = [
    "gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });",
    "gtag('js', new Date());",
    "function grant() { gtag('consent', 'update', { ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' }); }",
  ].join('\n');
  const c1 = analyseConsent(GOOD_CONSENT);
  check('consent: correct snippet → clean', c1.verdict === 'clean' && c1.errors === 0, JSON.stringify(c1.findings.map((f) => f.title)));
  const BROKEN_CONSENT = [
    "gtag('config', 'G-TEST');",
    "gtag('consent', 'default', { ad_storage: 'granted', analytics_storage: 'granted' });",
  ].join('\n');
  const c2 = analyseConsent(BROKEN_CONSENT);
  check('consent: missing v2 keys → 2 errors', c2.errors >= 2, String(c2.errors));
  check('consent: default after config → ordering error', c2.findings.some((f) => f.severity === 'error' && f.title.includes('after the tags')));
  check('consent: granted unscoped → warning', c2.findings.some((f) => f.severity === 'warning' && f.title.includes('Granted by default')));
  check('consent: no update → warning', c2.findings.some((f) => f.title.includes('No consent update')));
  check('consent: empty paste → none verdict', analyseConsent('hello world').verdict === 'none');
  const genEea = generateConsentSnippets({ posture: 'eea', waitForUpdate: 500 });
  check('generator: EEA snippet is region-scoped with all 4 keys', genEea.defaultSnippet.includes('region:') && genEea.defaultSnippet.includes('ad_user_data') && genEea.defaultSnippet.includes('ad_personalization'));
  check('generator: EEA output passes its own checker clean', analyseConsent(genEea.defaultSnippet + genEea.updateSnippet).verdict === 'clean', JSON.stringify(analyseConsent(genEea.defaultSnippet + genEea.updateSnippet).findings.map((f) => f.title)));
  const genDenied = generateConsentSnippets({ posture: 'denied', waitForUpdate: 500 });
  check('generator: denied-everywhere output passes its own checker clean', analyseConsent(genDenied.defaultSnippet + genDenied.updateSnippet).verdict === 'clean');

  // --- sGTM cost estimator (Phase 4) ---
  check('sgtm: sessions × per-session', requestsFromSessions(20000, 8) === 160000);
  check('sgtm: 10k requests → Stape Free $0', estimateSgtm(10000).stape.plan === 'Free' && estimateSgtm(10000).stape.monthlyUsd === 0);
  check('sgtm: 160k → Pro $20', estimateSgtm(160000).stape.plan === 'Pro' && estimateSgtm(160000).stape.monthlyUsd === 20);
  check('sgtm: 1.6M → Business $100', estimateSgtm(1600000).stape.plan === 'Business' && estimateSgtm(1600000).stape.monthlyUsd === 100);
  check('sgtm: 25M → custom quote', estimateSgtm(25000000).stape.custom === true);
  check('sgtm: Cloud Run production is a flat $135', estimateSgtm(160000).cloudRun.productionUsd === 135);
  check('sgtm: at 1.6M Stape is cheaper', estimateSgtm(1600000).cheaper === 'stape');
  check('sgtm: at 10M Cloud Run is cheaper', estimateSgtm(10000000).cheaper === 'cloud-run');
}

console.log('Signal leakage estimator');
{
  // The worked example, hand-computed: spend $50,000 × ROAS 2.4 = $120,000
  // reported. At 30% loss the reported figure is 70% of reality:
  // true = 120000 / 0.70 = 171,428.57…, leakage = 51,428.57…/mo.
  const w = computeSignalLeakage({ monthlySpend: 50000, roas: 2.4, lossRate: 0.3 });
  check('leakage: worked example is valid', w.valid === true);
  check('leakage: reported = spend × ROAS = $120,000', near(w.reportedRevenue, 120000));
  check('leakage: true revenue ≈ $171,428.57', near(w.trueRevenue, 120000 / 0.7), `got ${w.trueRevenue}`);
  check('leakage: monthly leakage ≈ $51,428.57', near(w.leakage, 120000 / 0.7 - 120000), `got ${w.leakage}`);
  check('leakage: displays as $51,429/mo', Math.round(w.leakage) === 51429);
  check('leakage: displays as $171,429 true', Math.round(w.trueRevenue) === 171429);
  // Annualised from the UNROUNDED monthly figure: 51,428.57… × 12 =
  // 617,142.86 → $617,143 (not $51,429 × 12 = $617,148).
  check('leakage: annual ≈ $617,142.86 → $617,143', near(w.leakageYear, (120000 / 0.7 - 120000) * 12) && Math.round(w.leakageYear) === 617143, `got ${w.leakageYear}`);
  // Band edges on the same inputs: 25% → exactly $40,000; 35% → $64,615.38…
  check('leakage: band low (25%) = $40,000 exactly', near(w.bandLow, 40000), `got ${w.bandLow}`);
  check('leakage: band high (35%) ≈ $64,615.38 → $64,615', near(w.bandHigh, 120000 / 0.65 - 120000) && Math.round(w.bandHigh) === 64615, `got ${w.bandHigh}`);
  check('leakage: captured share at 30% loss = 0.7', near(w.capturedShare, 0.7));
  // Selecting the gentle rate makes the headline equal the band's low edge.
  const g = computeSignalLeakage({ monthlySpend: 50000, roas: 2.4, lossRate: 0.25 });
  check('leakage: at 25% the headline is the band low', near(g.leakage, g.bandLow) && near(g.leakage, 40000));
  // Edges where free tools usually lie: zero/negative inputs, absurd loss.
  const z = computeSignalLeakage({ monthlySpend: 0, roas: 2.4, lossRate: 0.3 });
  check('leakage: zero spend is invalid and leaks $0', z.valid === false && near(z.leakage, 0));
  const neg = computeSignalLeakage({ monthlySpend: -5000, roas: -1, lossRate: 0.3 });
  check('leakage: negative inputs clamp to zero', neg.valid === false && near(neg.reportedRevenue, 0));
  const cap = computeSignalLeakage({ monthlySpend: 1000, roas: 1, lossRate: 1 });
  check('leakage: a 100% loss rate clamps instead of dividing by zero', Number.isFinite(cap.leakage) && cap.capturedShare >= 0.05 - 1e-9);
}

console.log('OG preview generator');
{
  const base = {
    url: 'https://example.com/page',
    title: 'A Good Title',
    description: 'A description long enough to say what the page offers and who it is for, in one full sentence.',
    imageUrl: 'https://example.com/img.jpg',
    twitterCard: 'summary_large_image',
  };
  const ids = (checks) => checks.map((c) => c.id);
  const levels = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.level]));

  check('og: 70-char title truncates at 60', truncateTitle('x'.repeat(70)).truncated === true && truncateTitle('x'.repeat(70)).display.length === 61);
  check('og: 60-char title shows in full', truncateTitle('x'.repeat(60)).truncated === false);
  check('og: 170-char description truncates at 160', truncateDescription('y'.repeat(170)).truncated === true && truncateDescription('y'.repeat(170)).display.length === 161);
  check('og: empty everything → title/description/image errors + no-url warning', (() => {
    const c = analyseOg({ url: '', title: '', description: '', imageUrl: '', twitterCard: 'summary_large_image' }, { status: 'none' });
    const l = levels(c);
    return l['no-title'] === 'error' && l['no-description'] === 'error' && l['no-image'] === 'error' && l['no-url'] === 'warning';
  })());
  check('og: empty label names the host gap and the top findings', ogLeadLabel({ url: '', title: '', description: '', imageUrl: '', twitterCard: 'summary_large_image' }, analyseOg({ url: '', title: '', description: '', imageUrl: '', twitterCard: 'summary_large_image' }, { status: 'none' })) === 'no URL given · no title · no description · no OG image');
  check('og: 800×400 image is too small but the ratio passes', (() => {
    const c = analyseOg(base, { status: 'loaded', width: 800, height: 400 });
    return ids(c).includes('image-small') && !ids(c).includes('image-ratio');
  })());
  check('og: 800×800 image is too small AND the wrong shape', (() => {
    const c = analyseOg(base, { status: 'loaded', width: 800, height: 800 });
    return ids(c).includes('image-small') && ids(c).includes('image-ratio');
  })());
  check('og: 1200×630 + large card → every check ok', (() => {
    const c = analyseOg(base, { status: 'loaded', width: 1200, height: 630 });
    return c.length > 0 && c.every((x) => x.level === 'ok') && ids(c).includes('image-size-ok') && ids(c).includes('card-matches');
  })());
  check('og: summary card + wide image → mismatch warning', ids(analyseOg({ ...base, twitterCard: 'summary' }, { status: 'loaded', width: 1200, height: 630 })).includes('card-mismatch'));
  check('og: large card + no image → card-no-image warning', ids(analyseOg({ ...base, imageUrl: '' }, { status: 'none' })).includes('card-no-image'));
  check('og: unloadable image → image-error, never a guessed size', (() => {
    const c = analyseOg(base, { status: 'error' });
    return levels(c)['image-error'] === 'error' && !ids(c).some((id) => id.startsWith('image-size') || id === 'image-small' || id === 'image-ratio');
  })());
  check('og: tags escape quotes/ampersand and skip empty values', (() => {
    const tags = buildMetaTags({ ...base, title: 'Tom & "Jerry" <Sale>', imageUrl: '' });
    return tags.includes('Tom &amp; &quot;Jerry&quot; &lt;Sale&gt;') && !tags.includes('og:image') && tags.includes('og:type') && tags.includes('twitter:card');
  })());
  check('og: complete input → label says tags look complete', ogLeadLabel(base, analyseOg(base, { status: 'loaded', width: 1200, height: 630 })) === 'example.com · tags look complete');
  check('og: 30-char description is too short', ids(analyseOg({ ...base, description: 'Short. Too short to say much.' }, { status: 'loaded', width: 1200, height: 630 })).includes('description-short'));
  check('og: hostOf parses, rejects nonsense', hostOf('https://shop.com/p') === 'shop.com' && hostOf('not a url') === null && hostOf('') === null);
  check('og: report carries the slug and the honest scope', (() => {
    const r = buildOgReport(base, analyseOg(base, { status: 'loaded', width: 1200, height: 630 }), { status: 'loaded', width: 1200, height: 630 });
    return r.tool === 'og-preview-generator' && r.scopeNote.includes('cannot see schema, pixels, consent');
  })());
}

console.log('Image compressor');
{
  const pngPhoto = { name: 'hero.png', mime: 'image/png', width: 2400, height: 1600, size: 2400000 };
  const webPhoto = { name: 'hero.webp', mime: 'image/webp', width: 1920, height: 1080, size: 320000 };
  const smallJpg = { name: 'thumb.jpg', mime: 'image/jpeg', width: 800, height: 600, size: 45000 };
  const ids = (checks) => checks.map((c) => c.id);
  const levels = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.level]));

  check('img: formatBytes shows real bytes, never rounded flat', formatBytes(0) === '0 B' && formatBytes(512) === '512 B' && formatBytes(1536) === '1.50 KB' && formatBytes(2400000) === '2.29 MB');
  check('img: percentSaved is one decimal and never negative', percentSaved(1000, 200) === 80 && percentSaved(1000, 900) === 10 && percentSaved(1000, 1200) === 0 && percentSaved(0, 0) === 0);
  check('img: fitDimensions keeps the shape and never scales up', (() => {
    const a = fitDimensions(2400, 1600, 1920, null);
    const b = fitDimensions(800, 600, 1920, 1080);
    const c = fitDimensions(1000, 2000, 1920, 1080);
    return a.width === 1920 && a.height === 1280 && b.width === 800 && b.height === 600 && c.width === 540 && c.height === 1080;
  })());
  check('img: outputFileName swaps the extension', outputFileName('hero-photo.png', 'webp') === 'hero-photo.webp' && outputFileName('a.b.c.jpg', 'jpeg') === 'a.b.c.jpeg');
  check('img: mimeForFormat maps each output format', mimeForFormat('jpeg') === 'image/jpeg' && mimeForFormat('webp') === 'image/webp' && mimeForFormat('png') === 'image/png');
  check('img: formatWord names the source format', formatWord('image/png') === 'PNG' && formatWord('image/jpeg') === 'JPEG' && formatWord('image/webp') === 'WebP' && formatWord('') === 'image');
  check('img: large PNG photo flags the format and the width', (() => {
    const c = analyseImage(pngPhoto, null);
    return ids(c).includes('png-photo') && ids(c).includes('too-wide');
  })());
  check('img: 2400×1600 at max 1920 → 1920×1280', (() => {
    const f = fitDimensions(2400, 1600, 1920, null);
    return f.width === 1920 && f.height === 1280;
  })());
  check('img: 86% saving reads as a win, not a guess', (() => {
    const c = analyseImage(pngPhoto, { width: 1920, height: 1280, size: 320000, format: 'webp', quality: 0.8 });
    return levels(c)['saved-well'] === 'ok' && ids(c).includes('saved-well');
  })());
  check('img: under 10% saving says already small', (() => {
    const c = analyseImage(webPhoto, { width: 1920, height: 1080, size: 300000, format: 'webp', quality: 0.8 });
    return levels(c)['already-small'] === 'warning';
  })());
  check('img: PNG output notes lossless, slider does nothing', (() => {
    const c = analyseImage(pngPhoto, { width: 1920, height: 1280, size: 1800000, format: 'png', quality: 0 });
    return levels(c)['png-lossless'] === 'ok';
  })());
  check('img: small web-friendly file is already friendly', (() => {
    const c = analyseImage(smallJpg, { width: 800, height: 600, size: 42000, format: 'jpeg', quality: 0.8 });
    return ids(c).includes('already-friendly');
  })());
  check('img: lead label carries format, sizes and % saved', imageLeadLabel(pngPhoto, { width: 1920, height: 1280, size: 320000, format: 'webp', quality: 0.8 }) === 'PNG · 2.29 MB → 313 KB · 86.7% saved');
  check('img: lead label before compression says not compressed yet', imageLeadLabel(pngPhoto, null) === 'PNG · 2.29 MB · not compressed yet');
  check('img: report carries the slug and the honest scope', (() => {
    const r = buildImageReport(pngPhoto, { width: 1920, height: 1280, size: 320000, format: 'webp', quality: 0.8 }, analyseImage(pngPhoto, { width: 1920, height: 1280, size: 320000, format: 'webp', quality: 0.8 }), 1920, null, 0.8);
    return r.tool === 'image-compressor' && r.scopeNote.includes('single image') && r.sections.some((s) => s.heading === 'Before and after');
  })());
}

console.log('Robots & sitemap generator');
{
  const ids = (checks) => checks.map((c) => c.id);
  const levels = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.level]));
  const defaultRules = [{ id: 'r1', userAgent: '*', type: 'disallow', path: '/private/' }];
  const threeList = parseUrlList('https://example.com/\nhttps://example.com/about\nhttps://example.com/private/page');

  check('robots: parse splits valid, invalid, duplicates and blanks', (() => {
    const r = parseUrlList('https://example.com/\nhttps://example.com/about\nnot a url\nhttps://example.com/about\n\nftp://example.com/x');
    return r.valid.length === 2 && r.invalid.length === 2 && r.duplicates === 1 && r.totalLines === 5;
  })());
  check('robots: canonical form lower-cases the host', parseUrlList('HTTPS://Example.COM/Page').valid[0] === 'https://example.com/Page');
  check('robots: a relative path is invalid, never guessed absolute', parseUrlList('/about\nhttps://example.com/').invalid[0] === '/about');
  check('robots: hostOfUrl parses, rejects nonsense', hostOfUrl('https://shop.com/p') === 'shop.com' && hostOfUrl('not a url') === null && hostOfUrl('') === null);
  check('robots: site host comes from the first valid URL', siteHostFromList(threeList.valid) === 'example.com' && siteHostFromList([]) === null);
  check('robots: prefix match blocks under the path, not beside it', ruleMatchesPath('/private/', '/private/page') === true && ruleMatchesPath('/private/', '/private/') === true && ruleMatchesPath('/private/', '/public/page') === false);
  check('robots: wildcard * matches any run', ruleMatchesPath('/old-*.html', '/old-page.html') === true && ruleMatchesPath('/old-*.html', '/old-page.htm') === false);
  check('robots: trailing $ anchors the end', ruleMatchesPath('/exact$', '/exact') === true && ruleMatchesPath('/exact$', '/exact/more') === false);
  check('robots: an empty Disallow matches nothing', ruleMatchesPath('', '/anything') === false);
  check('robots: longest matching rule wins', (() => {
    const rules = [
      { id: 'a', userAgent: '*', type: 'disallow', path: '/private/' },
      { id: 'b', userAgent: '*', type: 'allow', path: '/private/page' },
    ];
    const d = decidingRule('https://example.com/private/page', rules);
    return d !== null && d.id === 'b' && d.type === 'allow';
  })());
  check('robots: on a tie Allow beats Disallow', (() => {
    const rules = [
      { id: 'a', userAgent: '*', type: 'disallow', path: '/x' },
      { id: 'b', userAgent: '*', type: 'allow', path: '/x' },
    ];
    const d = decidingRule('https://example.com/x', rules);
    return d !== null && d.type === 'allow';
  })());
  check('robots: cross-check flags exactly the blocked URL', (() => {
    const b = blockedUrls(threeList.valid, defaultRules);
    return b.length === 1 && b[0].url === 'https://example.com/private/page' && b[0].rule.path === '/private/';
  })());
  check('robots: robots.txt groups by agent and carries the Sitemap line', (() => {
    const txt = buildRobotsTxt(
      [
        { id: 'a', userAgent: '*', type: 'disallow', path: '/private/' },
        { id: 'b', userAgent: 'Googlebot', type: 'allow', path: '/' },
      ],
      'https://example.com/sitemap.xml',
    );
    return txt.includes('User-agent: *\nDisallow: /private/') && txt.includes('User-agent: Googlebot\nAllow: /') && txt.includes('Sitemap: https://example.com/sitemap.xml');
  })());
  check('robots: no sitemap address means no Sitemap line', !buildRobotsTxt(defaultRules, '').includes('Sitemap:'));
  check('robots: sitemap XML lists locs, escapes, invents no lastmod', (() => {
    const xml = buildSitemapXml(['https://example.com/a?x=1&y=2', 'https://example.com/b']);
    return xml.includes('<loc>https://example.com/a?x=1&amp;y=2</loc>') && xml.includes('<loc>https://example.com/b</loc>') && !xml.includes('lastmod');
  })());
  check('robots: empty list is an error, not a silent empty file', levels(analyseRobotsSitemap(parseUrlList(''), defaultRules, null, 0))['empty-list'] === 'error');
  check('robots: all-invalid list says so plainly', levels(analyseRobotsSitemap(parseUrlList('about\n/contact'), defaultRules, null, 0))['all-invalid'] === 'error');
  check('robots: duplicates and http lines are warnings, not errors', (() => {
    const l = parseUrlList('http://example.com/\nhttp://example.com/\nhttps://example.com/about');
    const lv = levels(analyseRobotsSitemap(l, defaultRules, 'example.com', 0));
    return lv['duplicates'] === 'warning' && lv['mixed-http'] === 'warning';
  })());
  check('robots: another host is flagged, not silently kept', (() => {
    const l = parseUrlList('https://example.com/\nhttps://other.com/page');
    return ids(analyseRobotsSitemap(l, defaultRules, 'example.com', 0)).includes('other-host');
  })());
  check('robots: a blocked URL is a Fix-now error', levels(analyseRobotsSitemap(threeList, defaultRules, 'example.com', 0))['blocked-by-robots'] === 'error');
  check('robots: a clean list says nothing is blocked', (() => {
    const l = parseUrlList('https://example.com/\nhttps://example.com/about');
    const c = analyseRobotsSitemap(l, defaultRules, 'example.com', 0);
    return levels(c)['nothing-blocked'] === 'ok' && !ids(c).includes('blocked-by-robots');
  })());
  check('robots: 1,001 URLs cap at 1,000 with a warning', (() => {
    const lines = Array.from({ length: 1001 }, (_, i) => `https://example.com/p${i}`).join('\n');
    const l = parseUrlList(lines);
    const c = analyseRobotsSitemap(l, defaultRules, 'example.com', l.valid.length - 1000);
    return l.valid.length === 1001 && levels(c)['over-cap'] === 'warning';
  })());
  check('robots: lead label carries host, count and blocked count', robotsLeadLabel('example.com', 3, 1) === 'example.com · 3 URLs · 1 blocked by robots' && robotsLeadLabel('example.com', 3, 0) === 'example.com · 3 URLs · none blocked' && robotsLeadLabel(null, 0, 0) === 'no URLs given · 0 URLs · none blocked');
  check('robots: report carries the slug and the no-crawl scope', (() => {
    const r = buildRobotsReport(threeList, defaultRules, 'example.com', analyseRobotsSitemap(threeList, defaultRules, 'example.com', 0), buildRobotsTxt(defaultRules, ''), buildSitemapXml(threeList.valid));
    return r.tool === 'robots-sitemap-generator' && r.scopeNote.includes('never crawled') && r.sections.some((s) => s.heading === 'What was blocked, and by which rule');
  })());
}

console.log('Google Drive direct-download generator');
{
  const ids = (checks) => checks.map((c) => c.id);
  const levels = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.level]));
  const ID = '1AbC2dEfGhIjKlMnOpQrStUvWxYz';
  const FILE_LINK = `https://drive.google.com/file/d/${ID}/view?usp=sharing`;
  const FILE_LINK_RK = `https://drive.google.com/file/d/${ID}/view?usp=sharing&resourcekey=0-AbCdEfGhIjKlMn`;
  const DOC_LINK = `https://docs.google.com/document/d/${ID}/edit?usp=sharing`;
  const SHEET_LINK = `https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing&gid=123456789#gid=123456789`;
  const SLIDE_LINK = `https://docs.google.com/presentation/d/${ID}/edit?usp=sharing`;
  const FOLDER_LINK = `https://drive.google.com/drive/folders/${ID}?usp=sharing`;
  const OPEN_LINK = `https://drive.google.com/open?id=${ID}`;
  const DIRECT_LINK = `https://drive.google.com/uc?export=download&id=${ID}`;
  const EXPORT_LINK = `https://docs.google.com/document/d/${ID}/export?format=pdf`;
  const USERCONTENT_LINK = `https://drive.usercontent.google.com/download?id=${ID}&export=download`;
  const FORMATS = { doc: 'pdf', sheet: 'xlsx', slide: 'pdf' };
  const out = (line, formats = FORMATS) => buildDriveOutput(parseDriveLink(line), formats);

  check('drive: file share link parses as a file with its ID', parseDriveLink(FILE_LINK).kind === 'file' && parseDriveLink(FILE_LINK).fileId === ID);
  check('drive: doc, sheet and slide links parse by their path', parseDriveLink(DOC_LINK).kind === 'doc' && parseDriveLink(SHEET_LINK).kind === 'sheet' && parseDriveLink(SLIDE_LINK).kind === 'slide' && parseDriveLink(DOC_LINK).fileId === ID);
  check('drive: folder link parses as a folder, never a file', parseDriveLink(FOLDER_LINK).kind === 'folder' && parseDriveLink(FOLDER_LINK).fileId === ID);
  check('drive: old open?id link still works', parseDriveLink(OPEN_LINK).kind === 'file' && parseDriveLink(OPEN_LINK).fileId === ID);
  check('drive: a bare file ID parses as a file', parseDriveLink(ID).kind === 'file' && parseDriveLink(ID).fileId === ID);
  check('drive: resourcekey and gid are read from the link', parseDriveLink(FILE_LINK_RK).resourcekey === '0-AbCdEfGhIjKlMn' && parseDriveLink(SHEET_LINK).gid === '123456789' && parseDriveLink(FILE_LINK).resourcekey === null);
  check('drive: a non-Drive link, plain text and empty input have no ID', parseDriveLink('https://example.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view').kind === 'unknown' && parseDriveLink('hello world').kind === 'unknown' && parseDriveLink('').kind === 'unknown' && parseDriveLink('').fileId === null);
  check('drive: file transforms to uc?export=download with the ID', out(FILE_LINK).primaryUrl === `https://drive.google.com/uc?export=download&id=${ID}` && out(FILE_LINK).primaryLabel === 'Direct download link');
  check('drive: resourcekey is carried onto the direct link', out(FILE_LINK_RK).primaryUrl === `https://drive.google.com/uc?export=download&id=${ID}&resourcekey=0-AbCdEfGhIjKlMn`);
  check('drive: doc exports to the picked format, all four listed', (() => {
    const o = out(DOC_LINK, { doc: 'docx', sheet: 'xlsx', slide: 'pdf' });
    return o.primaryUrl === `https://docs.google.com/document/d/${ID}/export?format=docx` && o.exportUrls.length === 4 && o.exportUrls.map((e) => e.format).join(',') === 'docx,pdf,txt,md';
  })());
  check('drive: sheet export carries the tab gid', out(SHEET_LINK).primaryUrl === `https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx&gid=123456789`);
  check('drive: slide exports as /export/pdf, not ?format=', out(SLIDE_LINK).primaryUrl === `https://docs.google.com/presentation/d/${ID}/export/pdf` && out(SLIDE_LINK, { doc: 'pdf', sheet: 'xlsx', slide: 'pptx' }).primaryUrl === `https://docs.google.com/presentation/d/${ID}/export/pptx`);
  check('drive: thumbnail link is built for files, not for docs', out(FILE_LINK).thumbnailUrl === `https://drive.google.com/thumbnail?id=${ID}&sz=w1000` && out(DOC_LINK).thumbnailUrl === null);
  check('drive: an already-direct link is shown as-is', out(DIRECT_LINK).alreadyDirect === true && out(DIRECT_LINK).primaryUrl === DIRECT_LINK);
  check('drive: an already-export link is shown as-is', out(EXPORT_LINK).alreadyDirect === true && out(EXPORT_LINK).primaryUrl === EXPORT_LINK);
  check('drive: drive.usercontent download link is already direct', out(USERCONTENT_LINK).alreadyDirect === true && out(USERCONTENT_LINK).primaryUrl === USERCONTENT_LINK);
  check('drive: folder output carries the folder error and no link', out(FOLDER_LINK).primaryUrl === null && (out(FOLDER_LINK).error || '').includes('Folders don’t work'));
  check('drive: a line with no ID errors and guesses nothing', out('not a drive link').primaryUrl === null && (out('not a drive link').error || '').includes('No file ID found'));
  check('drive: lead label shows kind, short ID and format — never the full ID', (() => {
    const fileLabel = driveLeadLabel(out(FILE_LINK));
    const docLabel = driveLeadLabel(out(DOC_LINK));
    return fileLabel === 'Drive file · 1AbC2dEf… · direct download' && docLabel === 'Google Doc · 1AbC2dEf… · PDF export' && !fileLabel.includes(ID) && driveLeadLabel(out(FOLDER_LINK)) === 'Drive folder · 1AbC2dEf… · folders don’t work' && driveLeadLabel(out('nope')) === 'No file ID found · pasted text had no Drive link';
  })());
  check('drive: bulk label counts ready, folders and no-ID lines', (() => {
    const { outputs } = parseDriveLines(`${FILE_LINK}\n${DOC_LINK}\n${FOLDER_LINK}\nnot a link`, FORMATS);
    return driveBulkLeadLabel(outputs) === 'Bulk · 2 links ready · 1 folder flagged · 1 line had no file ID';
  })());
  check('drive: bulk caps at 200 with the rest counted', (() => {
    const lines = Array.from({ length: 201 }, () => FILE_LINK).join('\n');
    const { outputs, capped } = parseDriveLines(lines, FORMATS);
    return outputs.length === 200 && capped === 1;
  })());
  check('drive: checks flag folders and no-ID lines as Fix-now', (() => {
    const { outputs } = parseDriveLines(`${FILE_LINK}\n${FOLDER_LINK}\nnot a link`, FORMATS);
    const lv = levels(analyseDrive(outputs, 0));
    return lv['folder-links'] === 'error' && lv['no-file-id'] === 'error';
  })());
  check('drive: checks say links ready and resourcekey carried as Good', (() => {
    const { outputs } = parseDriveLines(FILE_LINK_RK, FORMATS);
    const lv = levels(analyseDrive(outputs, 0));
    return lv['links-ready'] === 'ok' && lv['resourcekey-carried'] === 'ok';
  })());
  check('drive: empty input is an error, not a silent empty result', levels(analyseDrive([], 0))['empty-list'] === 'error');
  check('drive: report carries the slug, the links and the no-fetch scope', (() => {
    const { outputs } = parseDriveLines(`${FILE_LINK}\n${DOC_LINK}`, FORMATS);
    const r = buildDriveReport(outputs, analyseDrive(outputs, 0), 0);
    return r.tool === 'drive-download-generator' && r.scopeNote.includes('never opened Google Drive') && r.sections.some((s) => s.heading === 'The sharing checklist — do this before you send a link') && r.sections.some((s) => s.heading === 'Your direct links');
  })());
}

console.log('QR code generator');
{
  const levels = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.level]));
  const SAMPLE = 'https://example.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=spring_sale';
  const GOOD = { url: SAMPLE, sizePx: 1000, ec: 'M', fg: '#0f172a', bg: '#ffffff', margin: 4 };
  check('qr: https and http are valid, ftp/bare/empty/relative are not', isQrUrl(SAMPLE) && isQrUrl('http://example.com/') && !isQrUrl('ftp://example.com/file') && !isQrUrl('just some words') && !isQrUrl('') && !isQrUrl('/about'));
  check('qr: host is the short word, empty for a bad address', hostOfQrUrl(SAMPLE) === 'example.com' && hostOfQrUrl('not a link') === '');
  check('qr: sample UTM link encodes to a square version-6 matrix', (() => {
    const m = makeQrMatrix(SAMPLE, 'M');
    return m !== null && m.size === 41 && m.version === 6 && m.modules.length === 41 && m.modules.every((row) => row.length === 41);
  })());
  check('qr: the matrix is neither blank nor solid', (() => {
    const m = makeQrMatrix(SAMPLE, 'M');
    if (!m) return false;
    let dark = 0;
    for (const row of m.modules) for (const cell of row) if (cell) dark += 1;
    return dark > 0 && dark < m.size * m.size;
  })());
  check('qr: all three finder patterns are present and shaped right', (() => {
    const m = makeQrMatrix(SAMPLE, 'M');
    return m !== null && hasFinderPatterns(m);
  })());
  check('qr: a matrix of all-light cells has no finder patterns', !hasFinderPatterns({ size: 21, version: 1, modules: Array.from({ length: 21 }, () => Array(21).fill(false)) }));
  check('qr: a 3000-character link is too long for any version', makeQrMatrix(`https://example.com/${'a'.repeat(3000)}`, 'M') === null);
  check('qr: higher error correction still encodes the same link', (() => {
    const m = makeQrMatrix(SAMPLE, 'H');
    return m !== null && m.size >= 41 && hasFinderPatterns(m);
  })());
  check('qr: 1000 px prints about 8.5 cm at 300 DPI', near(printSizeCm(1000), 8.466666666666667) && printSizeLabel(1000) === 'about 8.5 cm across at 300 DPI' && printSizeLabel(512).includes('4.3 cm'));
  check('qr: hex colours parse (#rgb and #rrggbb), anything else is null', JSON.stringify(parseHexColor('#fff')) === JSON.stringify({ r: 255, g: 255, b: 255 }) && JSON.stringify(parseHexColor('#0f172a')) === JSON.stringify({ r: 15, g: 23, b: 42 }) && parseHexColor('red') === null && parseHexColor('#12') === null);
  check('qr: black on white is 21:1, a colour on itself is 1:1', near(contrastRatio('#000000', '#ffffff'), 21) && near(contrastRatio('#0f172a', '#0f172a'), 1));
  check('qr: empty input is an error, not a silent empty result', levels(analyseQr({ ...GOOD, url: '' }, null))['empty-url'] === 'error');
  check('qr: a non-address is an error, never a code to nowhere', levels(analyseQr({ ...GOOD, url: 'just some words' }, null))['invalid-url'] === 'error');
  check('qr: a too-long link is an error with no matrix', (() => {
    const long = `https://example.com/${'a'.repeat(3000)}`;
    return levels(analyseQr({ ...GOOD, url: long }, makeQrMatrix(long, 'M')))['too-long'] === 'error';
  })());
  check('qr: a 210-character link warns about density', (() => {
    const long = `https://example.com/${'a'.repeat(190)}`;
    return levels(analyseQr({ ...GOOD, url: long }, makeQrMatrix(long, 'M')))['long-url'] === 'warning';
  })());
  check('qr: low-contrast colours warn', levels(analyseQr({ ...GOOD, fg: '#777777', bg: '#888888' }, makeQrMatrix(SAMPLE, 'M')))['low-contrast'] === 'warning');
  check('qr: error correction L warns, M does not', levels(analyseQr({ ...GOOD, ec: 'L' }, makeQrMatrix(SAMPLE, 'L')))['low-ec'] === 'warning' && levels(analyseQr(GOOD, makeQrMatrix(SAMPLE, 'M')))['low-ec'] === undefined);
  check('qr: no quiet zone warns, 4 modules does not', levels(analyseQr({ ...GOOD, margin: 0 }, makeQrMatrix(SAMPLE, 'M')))['no-quiet-zone'] === 'warning' && levels(analyseQr(GOOD, makeQrMatrix(SAMPLE, 'M')))['no-quiet-zone'] === undefined);
  check('qr: a good link is ready and static, with nothing to fix', (() => {
    const lv = levels(analyseQr(GOOD, makeQrMatrix(SAMPLE, 'M')));
    return lv['ready'] === 'ok' && lv['static-untracked'] === 'ok' && !Object.values(lv).includes('error') && !Object.values(lv).includes('warning');
  })());
  check('qr: lead label is host, size and error level', qrLeadLabel(SAMPLE, 1000, 'M') === 'example.com · 1000 px · EC M');
  check('qr: report carries the slug, the print guidance and the never-tracks scope', (() => {
    const m = makeQrMatrix(SAMPLE, 'M');
    const r = buildQrReport(GOOD, m, analyseQr(GOOD, m), 'data:image/png;base64,xxx');
    return r.tool === 'qr-generator' && r.scopeNote.includes('never changes') && r.scopeNote.includes('never tracks scans') && r.sections.some((s) => s.heading === 'Your QR code') && r.sections.some((s) => s.heading === 'Print guidance') && r.image !== undefined && r.image.widthMm === 55;
  })());
  check('qr: report without a drawn code carries no image', (() => {
    const r = buildQrReport({ ...GOOD, url: '' }, null, analyseQr({ ...GOOD, url: '' }, null), null);
    return r.tool === 'qr-generator' && r.image === undefined;
  })());
}

console.log('Pipeline step deliverables inherit');
{
  // Console-saved steps carry no deliverables (the console step editor
  // has no field for them): a saved "Audit" step inherits the code
  // default's 3-item list by exact title, while its own desc/mono win.
  const auditDefault = PIPELINE_STEPS.find((s) => s.title === 'Audit');
  const mergedSteps = withDefaultDeliverables([{ title: 'Audit', desc: 'Owner-edited desc', mono: 'owner mono' }]);
  check('pipeline: saved step without deliverables inherits the default list', JSON.stringify(mergedSteps[0].deliverables) === JSON.stringify(auditDefault.deliverables) && mergedSteps[0].deliverables.length === 3);
  check('pipeline: saved desc/mono always win over the default', mergedSteps[0].desc === 'Owner-edited desc' && mergedSteps[0].mono === 'owner mono');
  // A step that carries its own list keeps it untouched.
  const own = [{ title: 'Audit', desc: 'd', mono: 'm', deliverables: ['Mine only'] }];
  check('pipeline: saved step with its own deliverables keeps them', JSON.stringify(withDefaultDeliverables(own)[0].deliverables) === JSON.stringify(['Mine only']));
}

console.log('Tool visibility (console override map over code defaults)');
{
  const sample = [
    { slug: 'utm-builder', name: 'UTM Builder', status: 'live' },
    { slug: 'qr-generator', name: 'QR Code Generator', status: 'live' },
    { slug: 'future-tool', name: 'Future Tool', status: 'soon' },
  ];
  check('saved hidden wins over code live', effectiveToolStatus(sample[0], { 'utm-builder': 'hidden' }) === 'hidden');
  check('saved soon wins over code live', effectiveToolStatus(sample[0], { 'utm-builder': 'soon' }) === 'soon');
  check('saved live wins over code soon', effectiveToolStatus(sample[2], { 'future-tool': 'live' }) === 'live');
  check('missing slug keeps code default', effectiveToolStatus(sample[0], {}) === 'live' && effectiveToolStatus(sample[2], {}) === 'soon');
  check('unknown slug in map is ignored', JSON.stringify(applyToolVisibility(sample, { 'no-such-tool': 'hidden' }).map((t) => t.status)) === JSON.stringify(['live', 'live', 'soon']));
  check('invalid saved value falls back to code default', effectiveToolStatus(sample[0], { 'utm-builder': 'archived' }) === 'live' && effectiveToolStatus(sample[0], { 'utm-builder': '' }) === 'live' && effectiveToolStatus(sample[0], { 'utm-builder': 42 }) === 'live');
  check('isToolVisibility accepts only live/soon/hidden', isToolVisibility('live') && isToolVisibility('soon') && isToolVisibility('hidden') && !isToolVisibility('archived') && !isToolVisibility(null));
  check('public list drops hidden, keeps soon', (() => {
    const out = publicTools(sample, { 'utm-builder': 'hidden' });
    return out.length === 2 && out.every((t) => t.status !== 'hidden') && out.some((t) => t.slug === 'future-tool' && t.status === 'soon');
  })());
  check('live list keeps only live', (() => {
    const out = liveTools(sample, { 'qr-generator': 'hidden', 'future-tool': 'live' });
    return out.length === 2 && out.map((t) => t.slug).join(',') === 'utm-builder,future-tool';
  })());
  check('clean map drops unknown slugs, invalid values and code-default entries', JSON.stringify(cleanToolVisibilityMap({ 'utm-builder': 'hidden', 'qr-generator': 'live', 'no-such-tool': 'hidden', 'future-tool': 'archived' }, sample)) === JSON.stringify({ 'utm-builder': 'hidden' }));
  check('clean map of an empty map is empty', JSON.stringify(cleanToolVisibilityMap({})) === '{}' && JSON.stringify(cleanToolVisibilityMap(null)) === '{}');
  check('all 13 shipped tools are live by default', TOOLS.length === 13 && TOOLS.every((t) => t.status === 'live') && publicTools(TOOLS, {}).length === 13 && liveTools(TOOLS, {}).length === 13);
}

rmSync(out, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
