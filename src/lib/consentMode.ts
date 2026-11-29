/**
 * Consent Mode v2 checker + generator engine — pure, unit-tested by
 * scripts/test-tools.mjs.
 *
 * The checker reads a PASTED consent snippet (the gtag consent calls a
 * banner or a tag-manager template emits). It can only judge what is in
 * the paste — the page says so, in those words. No code is executed:
 * object literals are repaired into JSON and parsed, never evaluated.
 */
import { CONSENT_OPTIONAL_KEYS, CONSENT_V2_KEYS, EEA_REGION_CODES } from '../data/tools';

export type ConsentSeverity = 'error' | 'warning' | 'note';

export interface ConsentFinding {
  severity: ConsentSeverity;
  title: string;
  detail: string;
  fix?: string;
}

export interface ConsentCall {
  kind: 'default' | 'update';
  values: Record<string, string>;
  regions: string[];
  waitForUpdate?: number;
  /** Character offset in the source — used for the ordering check. */
  index: number;
}

export interface ConsentAnalysis {
  calls: ConsentCall[];
  findings: ConsentFinding[];
  errors: number;
  warnings: number;
  notes: number;
  verdict: 'problems' | 'warnings' | 'clean' | 'none';
}

/** Extract the balanced `{...}` literal starting at or after `from`. */
function extractObject(src: string, from: number): { text: string; end: number } | null {
  const start = src.indexOf('{', from);
  if (start < 0) return null;
  let depth = 0;
  let quote = '';
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === quote && src[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) return { text: src.slice(start, i + 1), end: i + 1 };
    }
  }
  return null;
}

/** Repair a JS object literal into JSON and parse it. Never evaluates. */
function parseLiteral(text: string): Record<string, unknown> | null {
  try {
    const repaired = text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*)'/g, '"$1"')
      .replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(repaired) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

const KNOWN_KEYS = [...CONSENT_V2_KEYS, ...CONSENT_OPTIONAL_KEYS].map((k) => k.key);

function toCall(kind: 'default' | 'update', obj: Record<string, unknown>, index: number): ConsentCall {
  const values: Record<string, string> = {};
  for (const key of KNOWN_KEYS) {
    const v = obj[key];
    if (typeof v === 'string') values[key] = v.toLowerCase();
  }
  const regions = Array.isArray(obj.region)
    ? obj.region.filter((r): r is string => typeof r === 'string').map((r) => r.toUpperCase())
    : [];
  const wait = typeof obj.wait_for_update === 'number' ? obj.wait_for_update : undefined;
  return { kind, values, regions, waitForUpdate: wait, index };
}

const TAG_MARKERS = ["gtag('config'", 'gtag("config"', "gtag('js'", 'gtag("js"', 'googletagmanager.com/gtm.js', 'gtm.start'];

export function analyseConsent(source: string): ConsentAnalysis {
  const findings: ConsentFinding[] = [];
  const calls: ConsentCall[] = [];
  const callRe = /consent['"]?\s*,\s*['"](default|update)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = callRe.exec(source)) !== null) {
    const obj = extractObject(source, m.index + m[0].length);
    if (!obj) continue;
    const parsed = parseLiteral(obj.text);
    if (parsed) calls.push(toCall(m[1] as 'default' | 'update', parsed, m.index));
  }

  const defaults = calls.filter((c) => c.kind === 'default');
  const updates = calls.filter((c) => c.kind === 'update');

  if (calls.length === 0) {
    findings.push({
      severity: 'error',
      title: 'No Consent Mode code found in this paste',
      detail:
        'Nothing in the pasted code calls gtag(\'consent\', …). If Consent Mode is set by your banner platform or a GTM template instead, paste that snippet — this checker can only judge what it can read.',
    });
    return finish(calls, findings, 'none');
  }

  if (defaults.length === 0) {
    findings.push({
      severity: 'error',
      title: 'No consent default — only an update',
      detail:
        'An update without a default leaves every tag to guess the visitor\'s state until the banner is answered. Google requires the default to be set first, before any tag fires.',
      fix: 'Add a gtag(\'consent\', \'default\', …) call that runs before your GTM container or gtag config — the generator tab builds one.',
    });
    return finish(calls, findings, 'problems');
  }

  const first = defaults[0];

  // The four v2 keys must be in the default.
  for (const spec of CONSENT_V2_KEYS) {
    if (!(spec.key in first.values)) {
      findings.push({
        severity: 'error',
        title: `Missing ${spec.key} in the default`,
        detail: `${spec.label}: ${spec.why} Consent Mode v2 requires all four signals in the default.`,
        fix: `Add ${spec.key}: 'denied' (or your chosen state) to the default object.`,
      });
    }
  }

  // Optional keys are fine — say so, so nobody "fixes" them away.
  const optionalPresent = CONSENT_OPTIONAL_KEYS.filter((k) => k.key in first.values);
  if (optionalPresent.length > 0) {
    findings.push({
      severity: 'note',
      title: `Optional keys present: ${optionalPresent.map((k) => k.key).join(', ')}`,
      detail: 'These older storage keys are legal and harmless — v2 neither requires nor forbids them.',
    });
  }

  // Granted-by-default posture.
  const v2Keys = CONSENT_V2_KEYS.map((k) => k.key);
  const grantedKeys = v2Keys.filter((k) => first.values[k] === 'granted');
  if (grantedKeys.length > 0 && first.regions.length === 0) {
    findings.push({
      severity: 'warning',
      title: `Granted by default, worldwide: ${grantedKeys.join(', ')}`,
      detail:
        'Outside the EEA that can be a legitimate choice. For EEA/UK visitors the default must start denied until the visitor chooses — an unscoped granted default is the single most common v2 failure.',
      fix: 'Scope the granted default to non-EEA regions, or start denied and let the banner send an update.',
    });
  } else if (grantedKeys.length > 0) {
    findings.push({
      severity: 'note',
      title: 'Region-scoped default',
      detail: `The granted default is scoped to ${first.regions.length} region(s) — the standard pattern when EEA visitors start denied and everyone else starts granted.`,
    });
  }

  // Ordering: the default must precede the tags.
  const markerIdx = TAG_MARKERS.map((t) => source.indexOf(t)).filter((i) => i >= 0);
  if (markerIdx.length > 0) {
    if (Math.min(...markerIdx) < first.index) {
      findings.push({
        severity: 'error',
        title: 'The default is set after the tags load',
        detail:
          'In this paste, a config/js call or the GTM loader appears before the consent default. Tags that fire before the default use Google\'s built-in assumptions, not your settings.',
        fix: 'Move the consent default above the GTM snippet and any gtag(\'config\', …) call — first thing in the head is safest.',
      });
    } else {
      findings.push({
        severity: 'note',
        title: 'Order is correct',
        detail: 'The consent default appears before the tag calls in this paste — the order Google requires.',
      });
    }
  }

  // wait_for_update.
  if (first.waitForUpdate === undefined) {
    findings.push({
      severity: 'note',
      title: 'No wait_for_update in the default',
      detail:
        'Without it, tags do not pause briefly for the banner\'s update to arrive, so a returning visitor\'s stored choice can be missed on the first hits. 500 ms is the common setting.',
    });
  }

  // The update path.
  if (updates.length === 0) {
    findings.push({
      severity: 'warning',
      title: 'No consent update in this paste',
      detail:
        'When a visitor answers the banner, something must send gtag(\'consent\', \'update\', …) with their choices. If your banner sends it from its own code, that is fine — it is simply not in this paste, so this checker cannot verify it.',
      fix: 'Make sure the banner\'s accept/reject actions call the update — the generator tab includes ready-made functions.',
    });
  }

  // Conflicting defaults — judged within the same region scope, so the
  // canonical EEA-denied + rest-granted pattern is not flagged.
  if (defaults.length > 1) {
    const sig = (d: ConsentCall) => (d.regions.length ? [...d.regions].sort().join(',') : 'ALL');
    const conflicts: string[] = [];
    for (const key of v2Keys) {
      const byScope = new Map<string, Set<string>>();
      for (const d of defaults) {
        if (!d.values[key]) continue;
        const s = sig(d);
        if (!byScope.has(s)) byScope.set(s, new Set());
        byScope.get(s)?.add(d.values[key]);
      }
      for (const states of byScope.values()) if (states.size > 1) conflicts.push(key);
    }
    if (conflicts.length > 0) {
      findings.push({
        severity: 'warning',
        title: `Conflicting defaults for: ${conflicts.join(', ')}`,
        detail:
          'More than one default sets these keys to different states. The later call wins for its regions — make sure that is deliberate (the EEA-denied + rest-granted pattern is fine when the regions differ).',
      });
    } else {
      findings.push({
        severity: 'note',
        title: `${defaults.length} default calls`,
        detail: 'Multiple defaults are normal when they are region-scoped (for example: denied for the EEA, granted elsewhere). No conflicts found between them.',
      });
    }
  }

  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warning').length;
  return finish(calls, findings, errors > 0 ? 'problems' : warnings > 0 ? 'warnings' : 'clean');
}

function finish(calls: ConsentCall[], findings: ConsentFinding[], verdict: ConsentAnalysis['verdict']): ConsentAnalysis {
  return {
    calls,
    findings,
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    notes: findings.filter((f) => f.severity === 'note').length,
    verdict,
  };
}

/* ------------------------------------------------------------------ */
/* Generator                                                           */
/* ------------------------------------------------------------------ */

export interface ConsentGenOptions {
  /** 'eea' = denied for EEA+UK, granted elsewhere. 'denied' = denied everywhere. */
  posture: 'eea' | 'denied';
  waitForUpdate: number;
}

export interface ConsentSnippets {
  defaultSnippet: string;
  updateSnippet: string;
}

const DENIED_ALL = `{
    ad_storage: 'denied',
    analytics_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: WAIT
  }`;

export function generateConsentSnippets(opts: ConsentGenOptions): ConsentSnippets {
  const wait = Math.max(0, Math.min(5000, Math.round(opts.waitForUpdate) || 0));
  const denied = DENIED_ALL.replace('WAIT', String(wait));
  let defaultBody: string;
  if (opts.posture === 'eea') {
    const regions = EEA_REGION_CODES.map((c) => `'${c}'`).join(', ');
    defaultBody = `  // EEA + UK visitors: everything denied until they choose.
  gtag('consent', 'default', {
    ad_storage: 'denied',
    analytics_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: ${wait},
    region: [${regions}]
  });

  // Everywhere else: granted by default (the banner can still send an update).
  gtag('consent', 'default', {
    ad_storage: 'granted',
    analytics_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'granted',
    wait_for_update: ${wait}
  });`;
  } else {
    defaultBody = `  // All visitors: everything denied until they choose.
  gtag('consent', 'default', ${denied});`;
  }

  const defaultSnippet = `<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }

  // Consent Mode v2 defaults — this block must run BEFORE the
  // Google Tag Manager snippet and before any gtag config call.
${defaultBody}
</script>`;

  const updateSnippet = `// Call these from your cookie banner's buttons (or its callback).
function grantConsent() {
  gtag('consent', 'update', {
    ad_storage: 'granted',
    analytics_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'granted'
  });
}

function denyConsent() {
  gtag('consent', 'update', {
    ad_storage: 'denied',
    analytics_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });
}`;

  return { defaultSnippet, updateSnippet };
}
