/**
 * Robots.txt + sitemap generator — pure logic.
 *
 * LIST MODE ONLY, by design: the visitor pastes a URL list and this
 * module works from those pasted lines only. Nothing in this file
 * fetches a URL, crawls a site, or claims to have seen a live page —
 * whether a URL returns 200, is indexed, or is the canonical version
 * is something only a real crawl can say, and the page says so. The
 * one thing this module DOES check live is the list against the
 * robots rules built on the same page: a URL the rules block is
 * flagged in plain words, with the rule that blocks it.
 *
 * The sitemap carries loc entries only — no lastmod dates are ever
 * invented, because this tool has never seen the pages and does not
 * know when they changed.
 */

import type { ToolReport } from './report';

/** The sitemap protocol allows 50,000 URLs and 50 MB uncompressed
 *  per file — this first version caps the list at 1,000 and says so
 *  on the page, instead of pretending to handle a whole site. */
export const SITEMAP_MAX_URLS = 1000;
export const SITEMAP_PROTOCOL_LIMIT_URLS = 50000;
export const SITEMAP_PROTOCOL_LIMIT_MB = 50;

export interface RobotsRule {
  /** Stable id for the page's rule rows (crypto.randomUUID slice). */
  id: string;
  /** The crawler the rule is for — '*' for all crawlers, or a named
   *  one such as Googlebot. */
  userAgent: string;
  type: 'allow' | 'disallow';
  /** The path pattern, e.g. '/private/' or '/old-*.html'. Empty on a
   *  Disallow means "allow everything" — the robots standard. */
  path: string;
}

export interface UrlListResult {
  /** The valid URLs, canonicalised through new URL (host lower-cased,
   *  default ports and fragments dropped) and deduplicated. */
  valid: string[];
  /** Lines that are not absolute http(s) addresses, exactly as pasted. */
  invalid: string[];
  /** How many pasted lines were exact duplicates of an earlier line. */
  duplicates: number;
  /** Non-empty lines pasted, before any filtering. */
  totalLines: number;
}

export interface RobotsCheck {
  id: string;
  level: 'error' | 'warning' | 'ok';
  title: string;
  /** What it means, in plain words. */
  meaning: string;
  /** What to fix first — empty when there is nothing to fix. */
  fix: string;
}

export interface BlockedUrl {
  url: string;
  /** The rule that blocks it — the longest matching one, with Allow
   *  winning a tie. */
  rule: RobotsRule;
}

/** The host of a URL, lower-cased by the URL parser, or null when
 *  the string is not an absolute address. Never throws on input. */
export function hostOfUrl(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  try {
    return new URL(v).hostname;
  } catch {
    return null;
  }
}

/**
 * Split a pasted list into valid absolute http(s) URLs, invalid
 * lines, and a duplicate count. Blank lines are ignored, not counted
 * as invalid — an empty line is not a mistake, it is spacing.
 */
export function parseUrlList(text: string): UrlListResult {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const line of lines) {
    let u: URL | null = null;
    try {
      u = new URL(line);
    } catch {
      u = null;
    }
    if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) {
      invalid.push(line);
      continue;
    }
    const canonical = u.href;
    if (seen.has(canonical)) {
      duplicates += 1;
      continue;
    }
    seen.add(canonical);
    valid.push(canonical);
  }
  return { valid, invalid, duplicates, totalLines: lines.length };
}

/** The host the sitemap belongs to: the first valid URL's host, or
 *  null when the list has no valid URL yet. */
export function siteHostFromList(valid: string[]): string | null {
  if (valid.length === 0) return null;
  return hostOfUrl(valid[0]);
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Does a robots path pattern match a URL path (path + query, as
 * robots matching reads it)? Google-style: '*' matches any run of
 * characters, a trailing '$' anchors the end, anything else is a
 * plain prefix match. An empty pattern matches nothing — a bare
 * 'Disallow:' allows everything, it does not block it.
 */
export function ruleMatchesPath(rulePath: string, urlPath: string): boolean {
  if (!rulePath) return false;
  let pattern = rulePath;
  let anchored = false;
  if (pattern.endsWith('$')) {
    anchored = true;
    pattern = pattern.slice(0, -1);
  }
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`).test(urlPath);
}

/**
 * The rule that decides one URL: among the rules whose pattern
 * matches, the longest pattern wins (the robots standard); on a
 * tie, Allow beats Disallow. Returns null when no rule matches —
 * an unmatched URL is allowed.
 */
export function decidingRule(url: string, rules: RobotsRule[]): RobotsRule | null {
  let path = '';
  try {
    const u = new URL(url);
    path = `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    const p = rule.path.trim();
    if (!ruleMatchesPath(p, path)) continue;
    if (!best) {
      best = rule;
      continue;
    }
    const bestLen = best.path.trim().length;
    if (p.length > bestLen || (p.length === bestLen && rule.type === 'allow' && best.type === 'disallow')) {
      best = rule;
    }
  }
  return best;
}

/** Every URL the rules block, with the rule that blocks it. */
export function blockedUrls(urls: string[], rules: RobotsRule[]): BlockedUrl[] {
  const blocked: BlockedUrl[] = [];
  for (const url of urls) {
    const rule = decidingRule(url, rules);
    if (rule && rule.type === 'disallow') blocked.push({ url, rule });
  }
  return blocked;
}

/**
 * The robots.txt text: rules grouped by user-agent in the order the
 * agent first appears, rules inside a group in the order written,
 * then the Sitemap line when a sitemap address was given. An empty
 * Disallow path is written as a bare 'Disallow:' — that is the
 * standard's "allow everything" for that agent, and it is written
 * exactly as the visitor left it.
 */
export function buildRobotsTxt(rules: RobotsRule[], sitemapUrl: string): string {
  const lines: string[] = [];
  const agents: string[] = [];
  for (const rule of rules) {
    const agent = rule.userAgent.trim() || '*';
    if (!agents.includes(agent)) agents.push(agent);
  }
  for (const agent of agents) {
    lines.push(`User-agent: ${agent}`);
    for (const rule of rules) {
      if ((rule.userAgent.trim() || '*') !== agent) continue;
      lines.push(`${rule.type === 'allow' ? 'Allow' : 'Disallow'}: ${rule.path.trim()}`);
    }
    lines.push('');
  }
  const sitemap = sitemapUrl.trim();
  if (sitemap) lines.push(`Sitemap: ${sitemap}`);
  return lines.join('\n').trimEnd();
}

/** The sitemap.xml text: loc entries only, in the order pasted.
 *  No lastmod — this tool has never seen the pages and does not
 *  know when they changed, so it invents no dates. */
export function buildSitemapXml(urls: string[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const url of urls) lines.push(`  <url><loc>${escapeXml(url)}</loc></url>`);
  lines.push('</urlset>');
  return lines.join('\n');
}

/**
 * The checks, in the order to fix them: errors first, then
 * warnings, then the things that are already right. Every check
 * says what it means and what to fix first. The cross-check —
 * blocked URLs — is an error, because a blocked URL in a sitemap
 * is a page the search engine is told to list and told not to
 * read, in the same breath.
 */
export function analyseRobotsSitemap(
  list: UrlListResult,
  rules: RobotsRule[],
  siteHost: string | null,
  capped: number,
): RobotsCheck[] {
  const errors: RobotsCheck[] = [];
  const warnings: RobotsCheck[] = [];
  const oks: RobotsCheck[] = [];

  const used = list.valid.slice(0, SITEMAP_MAX_URLS);
  const blocked = blockedUrls(used, rules);

  if (list.totalLines === 0) {
    errors.push({
      id: 'empty-list',
      level: 'error',
      title: 'No URLs pasted yet',
      meaning:
        'The sitemap is empty — paste your page addresses, one per line, and the file builds itself.',
      fix: 'Paste the list of pages you want search engines to find.',
    });
  } else if (list.valid.length === 0) {
    errors.push({
      id: 'all-invalid',
      level: 'error',
      title: 'No usable addresses in the list',
      meaning: `None of the ${list.totalLines} line${list.totalLines === 1 ? '' : 's'} pasted is a full address — a sitemap needs addresses starting with https:// (or http://), not page names or relative paths.`,
      fix: 'Rewrite each line as the page’s full address, starting https://.',
    });
  }

  if (list.invalid.length > 0 && list.valid.length > 0) {
    warnings.push({
      id: 'invalid-lines',
      level: 'warning',
      title: `${list.invalid.length} line${list.invalid.length === 1 ? '' : 's'} skipped — not a full address`,
      meaning: `These lines are not absolute http(s) addresses, so they are left out of the sitemap: ${list.invalid.slice(0, 3).join(', ')}${list.invalid.length > 3 ? `, and ${list.invalid.length - 3} more` : ''}.`,
      fix: 'Rewrite each as the page’s full address, starting https://.',
    });
  }

  if (list.duplicates > 0) {
    warnings.push({
      id: 'duplicates',
      level: 'warning',
      title: `${list.duplicates} duplicate${list.duplicates === 1 ? '' : 's'} removed`,
      meaning:
        'The same address appeared more than once — a sitemap lists each page once, so the repeats are left out of the file.',
      fix: 'Nothing to fix — the file already lists each address once.',
    });
  }

  if (capped > 0) {
    warnings.push({
      id: 'over-cap',
      level: 'warning',
      title: `List capped at ${SITEMAP_MAX_URLS.toLocaleString()} URLs`,
      meaning: `You pasted ${list.valid.length.toLocaleString()} usable addresses; this first version builds a sitemap from the first ${SITEMAP_MAX_URLS.toLocaleString()}, and the other ${capped.toLocaleString()} are not in the file. The sitemap protocol itself allows ${SITEMAP_PROTOCOL_LIMIT_URLS.toLocaleString()} URLs per file.`,
      fix: `Split the list into files of ${SITEMAP_MAX_URLS.toLocaleString()} and build one sitemap per file.`,
    });
  }

  const httpCount = used.filter((u) => u.startsWith('http://')).length;
  if (httpCount > 0) {
    warnings.push({
      id: 'mixed-http',
      level: 'warning',
      title: `${httpCount} address${httpCount === 1 ? ' is' : 'es are'} http, not https`,
      meaning:
        'Search engines prefer the secure address — an http address in the sitemap can send them to a redirect instead of the page.',
      fix: 'Use the https address for every page, if your site serves one.',
    });
  }

  if (siteHost) {
    const otherHost = used.filter((u) => hostOfUrl(u) !== siteHost);
    if (otherHost.length > 0) {
      warnings.push({
        id: 'other-host',
        level: 'warning',
        title: `${otherHost.length} address${otherHost.length === 1 ? ' is' : 'es are'} on another host`,
        meaning: `A sitemap belongs to one host — ${siteHost}. These ${otherHost.length} address${otherHost.length === 1 ? ' is' : 'es are'} on a different host (${hostOfUrl(otherHost[0])}${otherHost.length > 1 ? ', and others' : ''}), so search engines will ignore ${otherHost.length === 1 ? 'it' : 'them'} in this file.`,
        fix: `Keep this file to ${siteHost} pages only, and build a separate sitemap for the other host.`,
      });
    }
  }

  if (blocked.length > 0) {
    errors.push({
      id: 'blocked-by-robots',
      level: 'error',
      title: `robots.txt blocks ${blocked.length} page${blocked.length === 1 ? '' : 's'} in this sitemap`,
      meaning: `Your sitemap lists ${blocked.length === 1 ? 'a page' : `${blocked.length} pages`} your own robots rules tell search engines not to read — a search engine ignores a blocked page in a sitemap, so ${blocked.length === 1 ? 'it' : 'they'} will never be listed from this file.`,
      fix: 'Remove the page from the sitemap, or open it in robots.txt — one of the two, not both.',
    });
  }

  if (list.valid.length > 0 && blocked.length === 0) {
    oks.push({
      id: 'nothing-blocked',
      level: 'ok',
      title: 'Nothing in the sitemap is blocked',
      meaning: `All ${used.length} address${used.length === 1 ? '' : 'es'} in this file pass your robots rules — no page here is told to stay out.`,
      fix: '',
    });
  }

  return [...errors, ...warnings, ...oks];
}

/** The lead's `domain` label: host · N URLs · M blocked-by-robots
 *  (or 'none blocked'). Follows the pixel-auditor-scan pattern —
 *  the brief quotes it back verbatim. */
export function robotsLeadLabel(
  siteHost: string | null,
  urlCount: number,
  blockedCount: number,
): string {
  const host = siteHost ?? 'no URLs given';
  const blocked = blockedCount === 0 ? 'none blocked' : `${blockedCount} blocked by robots`;
  return `${host} · ${urlCount} URL${urlCount === 1 ? '' : 's'} · ${blocked}`;
}

/** The gated-PDF report for this tool — same ToolReport shape as
 *  every other tool, so downloadPdf / pdfBlob need no change. The
 *  sitemap rides as its first 50 loc lines plus an honest count of
 *  the rest — a 1,000-line PDF helps nobody, and the full file
 *  downloads free from the page. */
export function buildRobotsReport(
  list: UrlListResult,
  rules: RobotsRule[],
  siteHost: string | null,
  checks: RobotsCheck[],
  robotsTxt: string,
  sitemapXml: string,
): ToolReport {
  const used = list.valid.slice(0, SITEMAP_MAX_URLS);
  const blocked = blockedUrls(used, rules);
  const host = siteHost ?? 'the pasted list';
  const sitemapLines = sitemapXml.split('\n');
  const shownSitemap = sitemapLines.slice(0, 52);
  if (sitemapLines.length > 52) {
    shownSitemap.push(`…and ${sitemapLines.length - 52} more lines — the full file downloads free from the page.`);
  }
  return {
    tool: 'robots-sitemap-generator',
    title: 'Robots.txt & Sitemap Report',
    subtitle: `For ${host} — ${used.length} URL${used.length === 1 ? '' : 's'} checked against your robots rules`,
    sections: [
      {
        heading: 'Your files at a glance',
        table: {
          head: ['Measure', 'Count'],
          rows: [
            ['Robots rules', String(rules.length)],
            ['URLs pasted', String(list.totalLines)],
            ['Usable addresses', String(list.valid.length)],
            ['In the sitemap', String(used.length)],
            ['Lines skipped', String(list.invalid.length)],
            ['Duplicates removed', String(list.duplicates)],
            ['Blocked by robots', String(blocked.length)],
          ],
        },
      },
      {
        heading: 'The robots.txt file',
        lines: robotsTxt ? robotsTxt.split('\n') : ['No rules yet — add one above and the file builds itself.'],
      },
      {
        heading: 'The sitemap',
        lines: used.length > 0 ? shownSitemap : ['No usable addresses pasted yet — the sitemap is empty.'],
      },
      {
        heading: 'What the checks found',
        lines: checks.map((c) => {
          const mark = c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good';
          return `${mark} — ${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`;
        }),
      },
      {
        heading: 'What was blocked, and by which rule',
        lines:
          blocked.length > 0
            ? blocked.map(
                (b) =>
                  `${b.url} — blocked by ${b.rule.type === 'disallow' ? 'Disallow' : 'Allow'}: ${b.rule.path} (User-agent: ${b.rule.userAgent})`,
              )
            : ['Nothing in the sitemap is blocked by your robots rules.'],
      },
      {
        heading: 'How this was checked',
        lines: [
          'This file was built from the addresses you pasted — the page never crawled your site, so it cannot confirm any address returns 200, is indexed, or is the canonical version of the page. A real crawl checks each address live.',
          `The sitemap lists addresses only — no lastmod dates, because this tool has never seen the pages and does not know when they changed. The protocol allows ${SITEMAP_PROTOCOL_LIMIT_URLS.toLocaleString()} URLs and ${SITEMAP_PROTOCOL_LIMIT_MB} MB per file; this first version caps a list at ${SITEMAP_MAX_URLS.toLocaleString()}.`,
          'A sitemap belongs to one host — addresses on another host are flagged, not silently kept.',
        ],
      },
    ],
    scopeNote:
      'This report checks a pasted list against the robots rules on the same page — it never crawled your site, so it cannot confirm any address returns 200, is indexed, or is the canonical version. The Deep Test crawls the live site for real: every address checked live, plus the tags, schema and social pixels the list cannot see.',
    ctaLine:
      'Want the live site crawled for real? SyncOps Studio Deep Test — syncopsstudio.web.app/services/deep-test',
  };
}
