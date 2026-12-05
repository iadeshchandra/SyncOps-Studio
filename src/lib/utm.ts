/**
 * UTM building — pure functions so the golden battery in
 * scripts/test-tools.mjs can prove every URL the page produces.
 *
 * Accuracy rules the builder guarantees:
 *  - values are trimmed, whitespace becomes underscores, optional lowercase
 *  - values are percent-encoded; the base URL is never re-encoded
 *  - parameters are inserted before any #fragment
 *  - a base that already carries utm_* parameters gets them REPLACED,
 *    never duplicated (duplicate utm_source values corrupt GA4 reports)
 *  - non-UTM query parameters on the base are preserved untouched
 *  - a base that is not a valid http(s) URL builds no link at all —
 *    a typo'd landing page must never ship a confident-looking broken
 *    link, so the page says why in plain words instead
 */

export interface UtmParams {
  source: string;
  medium: string;
  campaign: string;
  term?: string;
  content?: string;
}

export function cleanUtmValue(value: string, lower: boolean): string {
  const v = value.trim().replace(/\s+/g, '_');
  return lower ? v.toLowerCase() : v;
}

const UTM_KEY = /^utm_(source|medium|campaign|term|content)(=|$)/i;

function stripUtmParams(url: string): string {
  const hashIdx = url.indexOf('#');
  const frag = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const main = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const qIdx = main.indexOf('?');
  if (qIdx < 0) return url;
  const path = main.slice(0, qIdx);
  const kept = main
    .slice(qIdx + 1)
    .split('&')
    .filter((p) => p !== '' && !UTM_KEY.test(p));
  return path + (kept.length > 0 ? `?${kept.join('&')}` : '') + frag;
}

export function buildUtmUrl(base: string, params: UtmParams): string {
  const normalised = normaliseUtmBase(base);
  if (!normalised) return '';
  const pairs: Array<[string, string]> = [];
  if (params.source) pairs.push(['utm_source', params.source]);
  if (params.medium) pairs.push(['utm_medium', params.medium]);
  if (params.campaign) pairs.push(['utm_campaign', params.campaign]);
  if (params.term) pairs.push(['utm_term', params.term]);
  if (params.content) pairs.push(['utm_content', params.content]);
  const b = stripUtmParams(normalised);
  if (pairs.length === 0) return b;
  const qs = pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const sep = b.includes('?') ? (b.endsWith('?') || b.endsWith('&') ? '' : '&') : '?';
  const hashIdx = b.indexOf('#');
  if (hashIdx >= 0) return `${b.slice(0, hashIdx)}${sep}${qs}${b.slice(hashIdx)}`;
  return `${b}${sep}${qs}`;
}

/** The plain-words error shown when a landing page address cannot be
 *  built into a link. One wording, used by the single panel and the
 *  bulk list alike. */
export const UTM_BASE_ERROR =
  'That landing page address doesn’t look right — it needs to start with http:// or https:// and have a real domain, like https://your-store.com/page.';

/** Normalise a pasted base into an absolute http(s) URL, or null when
 *  it cannot be one. A missing scheme is forgiven (https:// is
 *  assumed, so shop.com/page still builds); anything else — a typo’d
 *  host, a non-web scheme, a bare word — is not a link and must never
 *  ship as one. */
export function normaliseUtmBase(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** The error for a base, or null when the base is empty or builds fine. */
export function utmBaseError(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  return normaliseUtmBase(v) === null ? UTM_BASE_ERROR : null;
}

/** One bulk row: the base as pasted, the built link, and the error
 *  when the base cannot be a link. Bad lines are flagged, never
 *  dropped silently — the good ones still build. */
export interface BulkUtmRow {
  base: string;
  url: string;
  error: string | null;
}

export function buildBulkUtmRows(bases: string[], params: UtmParams): BulkUtmRow[] {
  return bases.map((b) => {
    const base = b.trim();
    const error = utmBaseError(base);
    return { base, url: error ? '' : buildUtmUrl(base, params), error };
  });
}
