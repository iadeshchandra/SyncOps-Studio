import { test, expect, type Page, type Locator } from '@playwright/test';

/**
 * Smoke journeys for the live site. Every expected string below is copied
 * from the shipped components, and every number is a known answer already
 * verified against the tool engines (scripts/test-tools.mjs). If a journey
 * breaks, this suite — not a visitor — should be the first to know.
 */

/**
 * Click a button whose handler only exists after React hydration. On a
 * cold CI browser the first click can land before hydration and be
 * swallowed without any error; a real visitor simply clicks again, so
 * the test does the same: short confirmation window, one re-click, then
 * the full window. (Never wait for 'networkidle' on this site — Tawk,
 * Firestore and GA hold persistent connections, the network never idles,
 * and that wait ate the whole test budget in run #91.)
 */
async function clickPastHydration(
  button: Locator,
  confirm: (timeoutMs: number) => Promise<void>,
): Promise<void> {
  await button.click();
  try {
    await confirm(6_000);
  } catch {
    await button.click();
    await confirm(30_000);
  }
}

/**
 * Assert a field still holds the value a fill gave it. A fill that lands
 * before hydration is reset to the field's default when React takes
 * over (run #91: the UTM base URL reverted to the sample store while
 * the later fills stuck). Re-fill once if the value did not survive.
 */
async function expectValueStuck(field: Locator, value: string): Promise<void> {
  try {
    await expect(field).toHaveValue(value, { timeout: 3_000 });
  } catch {
    await field.fill(value);
    await expect(field).toHaveValue(value);
  }
}

/** Fail the test if the page throws an uncaught error while it runs. */
function watchForPageErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  return () => expect(errors, `uncaught page errors: ${errors.join(' | ')}`).toEqual([]);
}

test('homepage renders: hero, proof, and the deferred auditor on scroll', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Reclaim the/ })).toBeVisible();
  await expect(page.getByText('Trusted where it counts')).toBeVisible();
  // The auditor is a below-the-fold deferred section: it must mount on approach.
  await page.locator('#auditor').scrollIntoViewIfNeeded();
  await expect(page.getByText('The Tracking Auditor')).toBeVisible();
  done();
});

test('pricing page shows the real packages and prices', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/pricing');
  await expect(page.getByRole('heading', { name: 'Single CAPI Node' })).toBeVisible();
  await expect(page.getByText('$2,400').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Omnichannel Server Stack' })).toBeVisible();
  done();
});

test('tools hub lists all six tools', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools');
  for (const name of [
    'Lost-Conversions Calculator',
    'UTM Builder',
    'dataLayer Validator',
    'Tracking Checker',
    'Consent Mode',
    'Cost Estimator',
  ]) {
    await expect(page.getByText(name, { exact: false }).first()).toBeVisible();
  }
  done();
});

test('UTM builder produces the exact expected URL', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/utm-builder');
  await page.locator('#utm-base').fill('https://example.com/page');
  await page.locator('#utm-source').fill('facebook');
  await page.locator('#utm-medium').fill('cpc');
  await page.locator('#utm-campaign').fill('spring_sale');
  await expectValueStuck(page.locator('#utm-base'), 'https://example.com/page');
  await expectValueStuck(page.locator('#utm-source'), 'facebook');
  await expectValueStuck(page.locator('#utm-medium'), 'cpc');
  await expectValueStuck(page.locator('#utm-campaign'), 'spring_sale');
  const panel = page.locator('div', { has: page.getByRole('heading', { name: 'Your link' }) }).last();
  await expect(panel).toContainText(
    'https://example.com/page?utm_source=facebook&utm_medium=cpc&utm_campaign=spring_sale',
  );
  done();
});

test('lost-conversions calculator returns the verified band', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/lost-conversions-calculator');
  await page.getByLabel('Orders per month').fill('1000');
  await page.getByLabel('Average order value (USD)').fill('50');
  await page.getByLabel('Main ad platform').selectOption('meta');
  await expectValueStuck(page.getByLabel('Orders per month'), '1000');
  await expectValueStuck(page.getByLabel('Average order value (USD)'), '50');
  try {
    await expect(page.getByLabel('Main ad platform')).toHaveValue('meta', { timeout: 3_000 });
  } catch {
    await page.getByLabel('Main ad platform').selectOption('meta');
  }
  // Engine-verified: 1000 orders × $50 on Meta → $3,750–$6,250 recoverable / month.
  await expect(page.getByText('3,750')).toBeVisible();
  await expect(page.getByText('6,250')).toBeVisible();
  done();
});

test('dataLayer validator flags the broken sample exactly', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/datalayer-validator');
  await clickPastHydration(page.getByRole('button', { name: 'Try a broken one' }), async (t) => {
    await expect(page.getByText(/3 errors · 2 warnings/)).toBeVisible({ timeout: t });
  });
  done();
});

test('consent checker passes the correct snippet', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/consent-mode-checker');
  await clickPastHydration(page.getByRole('button', { name: 'Try a correct snippet' }), async (t) => {
    await expect(page.getByText('Matches the Consent Mode v2 specification')).toBeVisible({ timeout: t });
  });
  done();
});

test('sGTM estimator recommends Stape Pro at the default volume', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/sgtm-cost-estimator');
  await expect(page.getByText('managed hosting (Stape) is the cheaper route')).toBeVisible();
  await expect(page.getByText('$20/month')).toBeVisible();
  done();
});

test('hire modal opens from the header', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/');
  const pill = page.locator('button[title="Start a project"]');
  await pill.waitFor({ state: 'visible' });
  const heading = page.getByText('Hire SyncOps Studio');
  await clickPastHydration(pill, async (t) => {
    await expect(heading).toBeVisible({ timeout: t });
  });
  done();
});

test('client login renders its form', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/client/login');
  await expect(page.getByText('Project Tracking Portal')).toBeVisible();
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  done();
});

test('console gate renders for a signed-out visitor', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/ekanto');
  await expect(page.getByText('Continue with Google')).toBeVisible();
  done();
});

test('unknown address shows the 404 page', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/no-such-page-smoke');
  await expect(page.getByText("That page isn't here.")).toBeVisible();
  done();
});
