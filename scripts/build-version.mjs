#!/usr/bin/env node
/**
 * Deploy stamp (Batch 3, 2026-11-29 deep audit) — writes
 * dist/version.json so any deploy can be verified live with a
 * cache-busting read of https://syncopsstudio.web.app/version.json,
 * the same discipline the Sanatani app uses. The SHA comes from the
 * CI environment (GITHUB_SHA); local builds stamp "local".
 */
import { writeFileSync } from 'node:fs';

const sha = process.env.GITHUB_SHA ?? '';
const stamp = {
  sha: sha || 'local',
  short: sha ? sha.slice(0, 7) : 'local',
  builtAt: new Date().toISOString(),
};
writeFileSync(new URL('../dist/version.json', import.meta.url), `${JSON.stringify(stamp, null, 2)}\n`);
console.log(`version.json: ${stamp.short} @ ${stamp.builtAt}`);
