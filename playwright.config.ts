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
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 1,
  workers: 1,
  reporter: 'line',
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? 'https://syncopsstudio.web.app',
    viewport: { width: 1280, height: 900 },
  },
});
