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
 * Form journeys are judged on their OUTPUT, never on input values: a
 * fill that lands before hydration sets the DOM value (so an input
 * check passes) but never reaches React state, and hydration then
 * resets the field to its default. Run #92 proved this the hard way —
 * every input check passed while the built link still showed defaults.
 * So each form test fills, checks the derived output on a short window,
 * and fills once more if the output does not reflect the values.
 */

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
  // The studio tagline rides under the services section, in the page's
  // own markup (and in the prerender snapshot) — not only in the feeds.
  await page.locator('#services').scrollIntoViewIfNeeded();
  await expect(page.locator('#services').getByText('Work that proves itself.')).toBeVisible();
  // The auditor is a below-the-fold deferred section: it must mount on approach.
  // Assert the heading role, not bare text: another paragraph on the page
  // also contains the words "The Tracking Auditor", and getByText strict
  // mode fails on the duplicate (proven by CI annotation, 2026-12-12).
  await page.locator('#auditor').scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'The Tracking Auditor' })).toBeVisible();
  done();
});

test('pricing page shows the real packages and prices', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/pricing');
  await expect(page.getByRole('heading', { name: 'Single-Platform CAPI Setup' })).toBeVisible();
  await expect(page.getByText('$2,400').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Omnichannel CAPI Setup' })).toBeVisible();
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
  // Every value differs from the tool's defaults (your-store.com /
  // facebook / paid_social / spring_sale) so a lost fill can never hide
  // behind a default that happens to match.
  const expected =
    'https://example.com/page?utm_source=newsletter&utm_medium=email&utm_campaign=winter_launch';
  const fillAll = async () => {
    await page.locator('#utm-base').fill('https://example.com/page');
    await page.locator('#utm-source').fill('newsletter');
    await page.locator('#utm-medium').fill('email');
    await page.locator('#utm-campaign').fill('winter_launch');
  };
  const panel = page.locator('div', { has: page.getByRole('heading', { name: 'Your link' }) }).last();
  await fillAll();
  try {
    await expect(panel).toContainText(expected, { timeout: 5_000 });
  } catch {
    await fillAll();
    await expect(panel).toContainText(expected, { timeout: 30_000 });
  }
  // The PDF report is free — no email needed — and the optional email
  // form sits under it: it emails the link sheet and asks the studio
  // to follow up once.
  await expect(page.getByRole('button', { name: 'PDF report' })).toBeVisible();
  await expect(page.locator('#utm-email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Email me the link sheet' })).toBeVisible();
  done();
});

test('OG preview generator shows previews and checks from the form', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/og-preview-generator');
  // Values differ from the tool's defaults so a lost fill can never
  // hide behind a default that happens to match. The image is left
  // empty on purpose: the missing-image check is the deterministic
  // assertion (a real image URL would depend on the network).
  // Judged on output with one refill, like every form journey here:
  // on a cold CI browser the fills can land before hydration and
  // never reach React state (proven by CI annotation, 2026-12-12 —
  // this test lacked the refill pattern and timed out 3 attempts).
  const fillAll = async () => {
    await page.locator('#og-title').fill('Test Product — Example Store');
    await page.locator('#og-description').fill('A test description for the preview, long enough to say what the page offers.');
    await page.locator('#og-url').fill('https://example.com/test-product');
  };
  await fillAll();
  try {
    await expect(page.getByText('Test Product — Example Store').first()).toBeVisible({ timeout: 5_000 });
  } catch {
    await fillAll();
    await expect(page.getByText('Test Product — Example Store').first()).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.getByRole('heading', { name: 'Google search' })).toBeVisible();
  await expect(page.getByText('No OG image').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the full PDF report' })).toBeVisible();
  done();
});

test('image compressor renders the chooser and compresses a picture', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/image-compressor');
  // The smoke suite never submits and never touches the visitor's disk:
  // the picture below is a 1x1 PNG carried as text in the test itself.
  // The controls live inside the page's {original && ...} block, so they
  // only exist once a picture is chosen — that is why this test uploads
  // first and asserts the controls after.
  const onePixelPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await expect(page.getByRole('heading', { name: 'Make your image smaller, on your device' })).toBeVisible();
  await expect(page.getByText('Your images never leave this browser — compression happens on your device.')).toBeVisible();
  await expect(page.getByLabel('Choose an image to compress')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Choose an image' })).toBeVisible();
  await page.getByLabel('Choose an image to compress').setInputFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: onePixelPng,
  });
  await expect(page.locator('#img-max-width')).toBeVisible();
  await expect(page.locator('#img-quality')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your picture' })).toBeVisible();
  done();
});

test('robots and sitemap generator cross-checks the list against the rules', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/robots-sitemap-generator');
  await expect(page.getByRole('heading', { name: 'Your robots.txt and sitemap, from a pasted list' })).toBeVisible();
  await expect(page.getByText('This page never crawls your site — you paste the URLs, it builds the files.')).toBeVisible();
  // The outputs only exist once a list is pasted — assert them after
  // the fill, never on the empty page. The fill is judged on its
  // output (the cross-check flag), and filled once more if the first
  // fill lands before hydration.
  const fillList = async () => {
    await page.locator('#rs-urls').fill('https://example.com/\nhttps://example.com/about\nhttps://example.com/private/page');
  };
  await fillList();
  try {
    await expect(page.getByText('robots.txt blocks this page but your sitemap lists it')).toBeVisible({ timeout: 5_000 });
  } catch {
    await fillList();
    await expect(page.getByText('robots.txt blocks this page but your sitemap lists it')).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.getByText('3 addresses in the sitemap')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the full PDF report' })).toBeVisible();
  done();
});

test('drive download generator rewrites a share link into a direct link', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/drive-download-generator');
  await expect(page.getByRole('heading', { name: 'Turn a Google Drive share link into a direct download' })).toBeVisible();
  await expect(page.getByText('This page never fetches, opens or checks anything on Google’s servers — it rewrites the link you paste, in your browser. Nothing you paste leaves this page.')).toBeVisible();
  // The direct link only exists once a link is pasted — assert it after
  // the fill, never on the empty page. The fill is judged on its
  // output (the direct URL), and filled once more if the first fill
  // lands before hydration.
  const fillLink = async () => {
    await page.locator('#dd-links').fill('https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing');
  };
  await fillLink();
  try {
    await expect(page.getByText('https://drive.google.com/uc?export=download&id=1AbC2dEfGhIjKlMnOpQrStUvWxYz')).toBeVisible({ timeout: 5_000 });
  } catch {
    await fillLink();
    await expect(page.getByText('https://drive.google.com/uc?export=download&id=1AbC2dEfGhIjKlMnOpQrStUvWxYz')).toBeVisible({ timeout: 30_000 });
  }
  await expect(page.getByText('“Anyone with the link” — or nobody gets in')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the full PDF report' })).toBeVisible();
  done();
});

test('qr generator draws a code for a UTM link', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/qr-generator');
  await expect(page.getByRole('heading', { name: 'Turn a link into a QR code that never changes' })).toBeVisible();
  await expect(page.getByText('This QR never changes and never tracks scans — a code that changes or counts scans needs a server, and this page has none.')).toBeVisible();
  // The code only exists once a link is pasted — assert it after
  // the fill, never on the empty page. The fill is judged on its
  // output (the drawn code), and filled once more if the first fill
  // lands before hydration.
  const fillLink = async () => {
    await page.locator('#qr-url').fill('https://example.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=spring_sale');
  };
  await fillLink();
  try {
    await expect(page.locator('img[alt^="QR code for"]')).toBeVisible({ timeout: 5_000 });
  } catch {
    await fillLink();
    await expect(page.locator('img[alt^="QR code for"]')).toBeVisible({ timeout: 30_000 });
  }
  // The print-size line shows in two places (size picker and result),
  // so the first match is enough.
  await expect(page.getByText('Prints about 8.5 cm across at 300 DPI.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the full PDF report' })).toBeVisible();
  done();
});

test('lost-conversions calculator returns the verified band', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/tools/lost-conversions-calculator');
  const fillAll = async () => {
    await page.getByLabel('Orders per month').fill('1000');
    await page.getByLabel('Average order value (USD)').fill('50');
    await page.getByLabel('Main ad platform').selectOption('meta');
  };
  // Engine-verified: 1000 orders × $50 on Meta (30% missed — the low
  // end of Meta's published 30–50% loss range) → $4,500–$7,500 recoverable / month.
  await fillAll();
  try {
    await expect(page.getByText('4,500')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText('7,500')).toBeVisible();
  } catch {
    await fillAll();
    await expect(page.getByText('4,500')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('7,500')).toBeVisible();
  }
  // The full estimate is a gated PDF: the capture form (not a free
  // download button) sits under the result.
  await expect(page.getByRole('button', { name: 'Get the full PDF estimate' })).toBeVisible();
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
  await expect(page.getByText('Client Portal')).toBeVisible();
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

test('quote form shows a name field', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/quote');
  // Read-only: the field is asserted visible and never submitted — the
  // suite runs against the live site and must never create a lead.
  await expect(page.getByLabel('Your name')).toBeVisible();
  done();
});

test('seo lens extension page shows the hero, the zip download and the pre-store chip', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/extensions/seo-lens');
  // The hero headline renders as a <p> under the Overview H2, not a
  // heading (ExtensionDetail.tsx:908-910) — so this asserts text, not a role.
  await expect(page.getByText('See what search, social and your own tracking actually see — in one click.').first()).toBeVisible();
  await expect(page.locator('a[href*="syncops-seo-lens-v1.0.1.zip"]').first()).toBeVisible();
  await expect(page.getByText('Store listing in preparation').first()).toBeVisible();
  done();
});

test('unknown address shows the 404 page', async ({ page }) => {
  const done = watchForPageErrors(page);
  await page.goto('/no-such-page-smoke');
  await expect(page.getByText("That page isn't here.")).toBeVisible();
  done();
});
