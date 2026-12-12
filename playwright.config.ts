import { defineConfig } from '@playwright/test';

/**
 * Post-deploy smoke suite — runs in CI against the LIVE site after each
 * deploy (see .github/workflows/firebase-deploy.yml). It never signs in
 * and never writes data: it proves the pages render, the tools compute
 * their known answers, and the doors (hire modal, login, console gate)
 * open. Base URL can be overridden with SMOKE_BASE_URL.
 */
export default defineConfig({
  testDir: './tests',
  // Wait for the live version stamp to match the deployed commit
  // before testing (CDN propagation settle-gate; see the file).
  globalSetup: './tests/global-setup.ts',
  // Cold-CI hardening (2026-12-12): journeys intermittently timed
  // out twice on a cold runner even with the settle-gate — first
  // paint + lazy chunks + Firestore-backed sections can exceed a
  // 15s expect. 30s expects, 2 retries, and a 120s test budget
  // (clickPastHydration alone budgets 6s + 30s, and a journey with
  // two slow expects must not die on the test clock first).
  timeout: 120_000,
  expect: { timeout: 30_000 },
  retries: 2,
  workers: 1,
  // In CI also emit GitHub annotations: failing test names land on
  // the run's checks, readable without repo-admin log access
  // (2026-12-12 — intermittent cold-CI failures were undiagnosable
  // from outside because job logs need admin rights).
  reporter: process.env.CI ? [['github'], ['line']] : 'line',
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? 'https://syncopsstudio.web.app',
    viewport: { width: 1280, height: 900 },
  },
});
