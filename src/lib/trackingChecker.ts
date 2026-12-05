import { CONSENT_MODE_KEYS, TRACKING_SIGNATURES } from '../data/tools';

/**
 * Lite Tracking Checker engine.
 *
 * scanTracking() is pure (text in → findings out) so the golden battery
 * can prove it. The fetch helpers are the unreliable part of the real
 * world — free CORS proxies come and go — so every fetch failure maps
 * to an honest "couldn't check", never to a guessed "not found".
 */

export type SignalState = 'found' | 'partial' | 'not-found' | 'unknown';

export interface SignalFinding {
  id: string;
  label: string;
  kind: string;
  core: boolean;
  state: SignalState;
  /** Public IDs found, shown as evidence. */
  ids: string[];
  evidence: string;
  /** What fixing this looks like — used in the full report. */
  fix: string;
}

export interface ScanOutcome {
  /** True when the only source read was a JavaScript app shell whose
   *  static source cannot show runtime-injected tracking. */
  shellOnly: boolean;
  findings: SignalFinding[];
  /** Duplicate / multiple-ID warnings, worded carefully. */
  duplicates: string[];
  score: { found: number; evaluable: number; pct: number; grade: string } | null;
  sourcesRead: string[];
}

function findIds(text: string, idPattern?: string): string[] {
  if (!idPattern) return [];
  try {
    const re = new RegExp(idPattern, 'g');
    const out = new Set<string>();
    for (const m of text.matchAll(re)) if (m[1]) out.add(m[1]);
    return [...out];
  } catch {
    return [];
  }
}

function matchesAny(text: string, patterns: string[]): boolean {
  return patterns.some((p) => {
    try {
      return new RegExp(p, 'i').test(text);
    } catch {
      return false;
    }
  });
}

export function scanTracking(
  html: string | null,
  container: string | null,
  sourcesRead: string[] = [],
): ScanOutcome {
  const sources = [html, container].filter((s): s is string => typeof s === 'string' && s.length > 0);
  const combined = sources.join('\n');
  const hasAny = sources.length > 0;

  const findings: SignalFinding[] = TRACKING_SIGNATURES.map((sig) => {
    if (!hasAny) {
      return { id: sig.id, label: sig.label, kind: sig.kind, core: sig.core, state: 'unknown', ids: [], evidence: 'Nothing could be read, so this was not checked.', fix: sig.fixNote };
    }
    // The container file itself is proof of GTM.
    const found = sig.id === 'gtm' && container ? true : matchesAny(combined, sig.patterns);
    const ids = findIds(combined, sig.idPattern);
    return {
      id: sig.id,
      label: sig.label,
      kind: sig.kind,
      core: sig.core,
      state: found ? 'found' : 'not-found',
      ids,
      evidence: !found
        ? sig.missingNote
        : ids.length === 0 && sig.idPattern
          ? `${sig.foundNote} Matched by script signature — no public ID was visible in the code read.`
          : sig.foundNote,
      fix: sig.fixNote,
    };
  });

  // Consent Mode v2 — all four keys, or it is not v2. Two or three
  // keys is a v1 snippet with v2 keys starting to appear, and calling
  // that "found" would certify a v1 setup as v2. Partial names the
  // missing keys, so the visitor knows exactly what is left.
  const keysFound = CONSENT_MODE_KEYS.filter((k) => combined.includes(k));
  const keysMissing = CONSENT_MODE_KEYS.filter((k) => !combined.includes(k));
  findings.push({
    id: 'consent-mode',
    label: 'Consent Mode v2 signals',
    kind: 'consent',
    core: false,
    state: !hasAny ? 'unknown' : keysFound.length === 4 ? 'found' : keysFound.length >= 2 ? 'partial' : 'not-found',
    ids: keysFound as unknown as string[],
    fix: 'Send all four Consent Mode v2 defaults before the tags load, update them on the visitor’s choice, and verify both states — that ordering is what a full audit checks live.',
    evidence: !hasAny
      ? 'Nothing could be read, so this was not checked.'
      : keysFound.length === 4
        ? `All four Consent Mode v2 keys present in public code: ${keysFound.join(', ')}. This shows signals are configured — not that they are correct before and after consent.`
        : keysFound.length >= 2
          ? `Consent Mode v2 is only partly configured — present: ${keysFound.join(', ')}. Missing: ${keysMissing.join(', ')}. Without all four keys, this is not a v2 setup.`
          : keysFound.length === 1
            ? `Only ${keysFound[0]} appears in the public code read — missing: ${keysMissing.join(', ')}.`
            : 'None of the four Consent Mode v2 keys (ad_storage, analytics_storage, ad_user_data, ad_personalization) appear in the public code read.',
  });

  // Server-side *signals* — signs only, never proof of CAPI.
  const serverSignals: string[] = [];
  if (html) {
    const hosts = new Set<string>();
    for (const m of html.matchAll(/https:\/\/([a-z0-9.-]+)\/gtm\.js/gi)) {
      if (!m[1].includes('googletagmanager.com')) hosts.add(m[1]);
    }
    hosts.forEach((h) => serverSignals.push(`GTM loads from a first-party domain (${h}) — the classic server-side GTM pattern.`));
  }
  if (container && /event_id/i.test(container)) {
    serverSignals.push('An event_id appears in the published container — the deduplication key server-side CAPI needs.');
  }
  if (/stape/i.test(combined)) {
    serverSignals.push('A Stape loader signature appears in the code — a common server-side GTM host.');
  }
  findings.push({
    id: 'server-signals',
    label: 'Server-side tracking signals',
    kind: 'server-signal',
    core: false,
    state: !hasAny ? 'unknown' : serverSignals.length > 0 ? 'found' : 'not-found',
    ids: [],
    fix: 'Server-side GTM on a first-party subdomain, with the web and server containers sharing event_id so browser and server events deduplicate instead of double-counting.',
    evidence: !hasAny
      ? 'Nothing could be read, so this was not checked.'
      : serverSignals.length > 0
        ? serverSignals.join(' ')
        : 'No server-side signs in the public code read. Server events travel server-to-server and are invisible from outside — absence here proves nothing either way.',
  });

  // Duplicates — judged only where static text can honestly judge:
  // the same ID initialised twice in the page source, or several
  // distinct IDs for one platform across the sources read.
  const duplicates: string[] = [];
  for (const sig of TRACKING_SIGNATURES) {
    if (!sig.idPattern) continue;
    const distinct = findIds(combined, sig.idPattern);
    if (distinct.length > 1) {
      duplicates.push(`${sig.label}: ${distinct.length} different IDs found (${distinct.join(', ')}). Sometimes deliberate (two properties), often an old install never removed.`);
    }
    if (html) {
      const inHtml = findIds(html, sig.idPattern);
      for (const id of inHtml) {
        const occurrences = html.split(id).length - 1;
        const initTwice = sig.id === 'meta' && (html.match(/fbq\(\s*['"]init['"]/g) ?? []).length > 1;
        if (initTwice) {
          duplicates.push(`Meta Pixel: fbq('init') is called more than once in the page source — a classic double-install (theme code plus an app).`);
          break;
        }
        if ((sig.id === 'ga4' || sig.id === 'google-ads') && occurrences > 2) {
          duplicates.push(`${sig.label}: the ID ${id} appears ${occurrences} times in the page source — check for a duplicated install.`);
        }
      }
    }
  }

  // The score grades the stack found — not the platforms the store
  // does not use. A correct GA4+Meta-only stack used to score 40/100
  // because three platforms it never ran counted as failures; that
  // punished a good setup for being small. Now the score counts only
  // the checks that apply: the core platforms actually found, plus
  // Consent Mode v2 (found = full credit, partial = half, missing =
  // none). Server-side signals stay out — signs only, never proof.
  // With no platform found there is no stack to grade, so there is no
  // score at all: consent keys alone must never certify a store with
  // no tracking.
  const platformsFound = findings.filter((f) => f.core && f.kind === 'platform' && f.state === 'found');
  const consent = findings.find((f) => f.id === 'consent-mode');
  const consentCredit = consent?.state === 'found' ? 1 : consent?.state === 'partial' ? 0.5 : 0;
  const consentApplies = consent !== undefined && consent.state !== 'unknown';
  const evaluable = platformsFound.length + (consentApplies ? 1 : 0);
  const foundCount = platformsFound.length + consentCredit;
  const score =
    platformsFound.length === 0
      ? null
      : {
          found: foundCount,
          evaluable,
          pct: Math.round((foundCount / evaluable) * 100),
          grade:
            (foundCount / evaluable) * 100 >= 90
              ? 'A'
              : (foundCount / evaluable) * 100 >= 75
                ? 'B'
                : (foundCount / evaluable) * 100 >= 60
                  ? 'C'
                  : (foundCount / evaluable) * 100 >= 40
                    ? 'D'
                    : 'F',
        };

  const shellOnly =
    Boolean(html) && !container && findings.every((f) => f.state !== 'found');

  return { findings, duplicates, score, sourcesRead, shellOnly };
}

/* ---------------- fetching (browser-side, best effort) ---------------- */

export function normaliseSiteUrl(raw: string): { url: string; host: string } | null {
  let v = raw.trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (!u.hostname.includes('.')) return null;
    return { url: u.toString(), host: u.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}

export function extractGtmIds(text: string): string[] {
  return [...new Set([...text.matchAll(/GTM-[A-Z0-9]{4,}/g)].map((m) => m[0]))];
}

async function fetchText(url: string, timeoutMs = 12000): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit' });
    clearTimeout(t);
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

const looksLikePage = (text: string) =>
  text.length > 200 && (text.includes('<') || /GTM-[A-Z0-9]{4,}/.test(text) || text.includes('googletagmanager'));

/** Homepage HTML via direct fetch, then the free proxy chain. Each
 *  hop gets its own timeout; if the whole chain fails, the first relay
 *  is retried once before the honest couldn't-read result — the free
 *  relays are intermittently slow, and one transient failure used to
 *  end the scan even when the same relay answered seconds later. */
export async function fetchHomepage(url: string): Promise<{ text: string; via: string } | null> {
  const attempts: Array<{ via: string; href: string; timeoutMs: number }> = [
    { via: 'directly from the site', href: url, timeoutMs: 10000 },
    { via: 'a public relay (allOrigins)', href: `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`, timeoutMs: 15000 },
    { via: 'a public relay (codetabs)', href: `https://api.codetabs.com/v1/proxy?quest=${url}`, timeoutMs: 15000 },
    { via: 'a public reader (Jina)', href: `https://r.jina.ai/${url}`, timeoutMs: 15000 },
  ];
  for (const a of attempts) {
    const text = await fetchText(a.href, a.timeoutMs);
    if (text && looksLikePage(text)) return { text, via: a.via };
  }
  const firstRelay = attempts[1];
  const retry = await fetchText(firstRelay.href, firstRelay.timeoutMs);
  if (retry && looksLikePage(retry)) return { text: retry, via: firstRelay.via };
  return null;
}

/** The published container file — public by design and CORS-readable. */
export async function fetchContainer(gtmId: string): Promise<string | null> {
  const direct = await fetchText(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`, 15000);
  if (direct && direct.length > 200) return direct;
  const relay = await fetchText(
    `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://www.googletagmanager.com/gtm.js?id=${gtmId}`)}`,
    15000,
  );
  return relay && relay.length > 200 ? relay : null;
}
