/**
 * Settle-gate for the post-deploy smoke suite.
 *
 * The suite runs immediately after the hosting deploy step, while CDN
 * propagation is still incomplete: the HTML can reference hashed
 * assets an edge has not received yet (or serve the previous build),
 * and journeys fail on a healthy site — 2 of 3 pushes in Dec 2026.
 * Before any test runs, poll the live version stamp until it equals
 * the commit CI just deployed (GITHUB_SHA), then wait a short extra
 * settle for asset propagation.
 *
 * Local/manual runs have no GITHUB_SHA and skip waiting entirely.
 * On timeout we proceed anyway with a loud warning — a stuck stamp
 * must never hang CI forever; the tests themselves are the verdict.
 */
const POLL_INTERVAL_MS = 5_000;
const MAX_WAIT_MS = 180_000;
const EXTRA_SETTLE_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default async function globalSetup(): Promise<void> {
  const expectedSha = process.env.GITHUB_SHA;
  if (!expectedSha) {
    console.log('[smoke settle-gate] GITHUB_SHA unset — local/manual run, skipping wait.');
    return;
  }
  const baseURL = process.env.SMOKE_BASE_URL ?? 'https://syncopsstudio.web.app';
  const deadline = Date.now() + MAX_WAIT_MS;
  let lastSeen = '(no response yet)';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseURL}/version.json?cb=${Date.now()}`, {
        headers: { 'cache-control': 'no-cache' },
      });
      if (res.ok) {
        const stamp = (await res.json()) as { sha?: string };
        lastSeen = stamp.sha ?? '(stamp without sha)';
        if (stamp.sha === expectedSha) {
          console.log(
            `[smoke settle-gate] live stamp matches ${expectedSha.slice(0, 7)}; ` +
              `settling ${EXTRA_SETTLE_MS / 1000}s for CDN asset propagation.`,
          );
          await sleep(EXTRA_SETTLE_MS);
          return;
        }
      } else {
        lastSeen = `HTTP ${res.status}`;
      }
    } catch (err) {
      lastSeen = `fetch error: ${err instanceof Error ? err.message : String(err)}`;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  console.warn(
    `[smoke settle-gate] WARNING: live stamp never matched ${expectedSha.slice(0, 7)} ` +
      `within ${MAX_WAIT_MS / 1000}s (last seen: ${lastSeen}). ` +
      'Proceeding anyway — test results may reflect a mid-propagation CDN.',
  );
}
