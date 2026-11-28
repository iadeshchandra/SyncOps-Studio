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
  const raw = base.trim();
  if (!raw) return '';
  const pairs: Array<[string, string]> = [];
  if (params.source) pairs.push(['utm_source', params.source]);
  if (params.medium) pairs.push(['utm_medium', params.medium]);
  if (params.campaign) pairs.push(['utm_campaign', params.campaign]);
  if (params.term) pairs.push(['utm_term', params.term]);
  if (params.content) pairs.push(['utm_content', params.content]);
  const b = stripUtmParams(raw);
  if (pairs.length === 0) return b;
  const qs = pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const sep = b.includes('?') ? (b.endsWith('?') || b.endsWith('&') ? '' : '&') : '?';
  const hashIdx = b.indexOf('#');
  if (hashIdx >= 0) return `${b.slice(0, hashIdx)}${sep}${qs}${b.slice(hashIdx)}`;
  return `${b}${sep}${qs}`;
}
