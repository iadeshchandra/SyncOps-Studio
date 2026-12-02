/**
 * Launch Checker — the Studio Assistant as the shelf's launch
 * engineer.
 *
 * A published note is not launched when its body goes live; it is
 * launched when the whole chain around it holds: a cover, a meta
 * description, a way in (another note links to it), a way onward
 * (it links out, or carries a call-to-action card), and a place in
 * the sitemap. This module walks that chain for every note and
 * names the exact step that is missing — the class of slip that
 * left a note orphaned twice before this checker existed.
 *
 * Everything here is deterministic and read from the shelf itself,
 * plus one input the panel supplies: the set of note slugs the
 * live /sitemap.xml actually lists (the sitemap is a static file,
 * fetched from the same origin when the owner runs the checks).
 * When that fetch fails the sitemap step reports "could not check"
 * — never a pass, never a fail; the checker does not guess.
 *
 * Indexing is deliberately out of scope: whether Google has been
 * asked to crawl a note lives in Search Console, on the other side
 * of a door this code cannot see through. The panel prints that
 * standing line rather than faking a check.
 *
 * No AI anywhere in this role, and nothing is fixed automatically —
 * the flags name the step; the owner takes it.
 *
 * Pure functions only — harness-testable.
 */

import type { Article } from '../data/articles';
import { buildNoteGraph } from './linkGarden';

export type LaunchCheckStatus = 'pass' | 'flag' | 'unknown';

export interface LaunchCheckLine {
  /** published | cover | meta | inbound | outbound | sitemap */
  key: string;
  status: LaunchCheckStatus;
  /** The verdict in plain words — evidence included where there is any. */
  label: string;
}

export type LaunchNoteStatus = 'complete' | 'flagged' | 'unverified' | 'draft';

export interface LaunchNoteResult {
  slug: string;
  title: string;
  status: LaunchNoteStatus;
  /** Every step's verdict, in chain order. */
  lines: LaunchCheckLine[];
  /** The flag lines only — the missing steps, ready to print. */
  flags: LaunchCheckLine[];
}

export interface LaunchCheckSummary {
  /** Published notes checked. */
  published: number;
  /** Published notes with every step passed. */
  complete: number;
  /** Published notes with at least one missing step. */
  flagged: number;
  /** Published notes with no missing step but at least one step
   *  that could not be checked (the sitemap fetch failed). */
  unverified: number;
  /** Drafts — not launched, listed separately. */
  drafts: number;
}

export interface LaunchCheckReport {
  /** Flagged first (most flags first), then unverified, then
   *  complete, then drafts — slug order inside a band. */
  results: LaunchNoteResult[];
  summary: LaunchCheckSummary;
}

/** A [cta: …] card block anywhere in the body — the note offers the
 *  reader a way onward even with no note-to-note link. Same shape
 *  the draft/polish layer preserves. */
const CTA_BLOCK_RE = /\[cta:\s*[A-Za-z0-9-]+\s*\]/;

/**
 * The note slugs a sitemap document lists, read from its <loc>
 * entries: every URL under /notes/ contributes its slug. Pure text
 * work — the panel fetches the document, this reads it.
 */
export function sitemapNoteSlugs(xml: string): Set<string> {
  const out = new Set<string>();
  const re = /\/notes\/([A-Za-z0-9-]+)\/?\s*<\/loc>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml ?? '')) !== null) out.add(m[1]);
  return out;
}

/**
 * Walk the launch chain for the whole shelf.
 *
 * `sitemapSlugs` is the set the panel read from the live sitemap,
 * or null when the sitemap could not be fetched — the sitemap step
 * then reports "could not check" for every note and no note can be
 * called launch-complete on an unchecked chain.
 */
export function checkLaunch(
  articles: readonly Article[],
  sitemapSlugs: ReadonlySet<string> | null,
): LaunchCheckReport {
  const all = [...articles];
  const graph = buildNoteGraph(all);
  const results: LaunchNoteResult[] = [];

  for (const article of all) {
    const title = article.title || article.id;

    if (!article.published) {
      results.push({
        slug: article.id,
        title,
        status: 'draft',
        lines: [
          {
            key: 'published',
            status: 'flag',
            label: 'Not launched — still a draft',
          },
        ],
        flags: [
          {
            key: 'published',
            status: 'flag',
            label: 'Not launched — still a draft',
          },
        ],
      });
      continue;
    }

    const node = graph.get(article.id);
    const linksIn = node?.linksIn.length ?? 0;
    const linksOut = node?.linksOut.length ?? 0;
    const hasCta = CTA_BLOCK_RE.test(article.body ?? '');

    const lines: LaunchCheckLine[] = [
      { key: 'published', status: 'pass', label: 'Published' },
      article.coverDataUrl?.trim()
        ? { key: 'cover', status: 'pass', label: 'Cover image present' }
        : {
            key: 'cover',
            status: 'flag',
            label: 'No cover image — upload one in the editor’s cover panel',
          },
      article.metaDescription?.trim()
        ? {
            key: 'meta',
            status: 'pass',
            label: 'Meta description present',
          }
        : {
            key: 'meta',
            status: 'flag',
            label: 'No meta description — add one in the editor’s SEO panel',
          },
      linksIn > 0
        ? {
            key: 'inbound',
            status: 'pass',
            label: `Linked from ${linksIn} other note${linksIn === 1 ? '' : 's'}`,
          }
        : {
            key: 'inbound',
            status: 'flag',
            label:
              'No other note links here — it is orphaned; add a link from a sibling note',
          },
      linksOut > 0 || hasCta
        ? {
            key: 'outbound',
            status: 'pass',
            label:
              linksOut > 0
                ? `Links onward to ${linksOut} other note${linksOut === 1 ? '' : 's'}`
                : 'Carries a call-to-action card — a working way onward',
          }
        : {
            key: 'outbound',
            status: 'flag',
            label:
              'A dead end — no link to another note and no [cta:] card; give the reader a way onward',
          },
      sitemapSlugs === null
        ? {
            key: 'sitemap',
            status: 'unknown',
            label: 'Sitemap: could not check — sitemap unreadable',
          }
        : sitemapSlugs.has(article.id)
          ? {
              key: 'sitemap',
              status: 'pass',
              label: 'Listed in the sitemap',
            }
          : {
              key: 'sitemap',
              status: 'flag',
              label:
                'Not in the sitemap — a console-born post joins it on the next code push',
            },
    ];

    const flags = lines.filter((l) => l.status === 'flag');
    const hasUnknown = lines.some((l) => l.status === 'unknown');
    results.push({
      slug: article.id,
      title,
      status: flags.length > 0 ? 'flagged' : hasUnknown ? 'unverified' : 'complete',
      lines,
      flags,
    });
  }

  const band = (s: LaunchNoteStatus) =>
    s === 'flagged' ? 0 : s === 'unverified' ? 1 : s === 'complete' ? 2 : 3;
  results.sort(
    (a, b) =>
      band(a.status) - band(b.status) ||
      b.flags.length - a.flags.length ||
      a.slug.localeCompare(b.slug),
  );

  const publishedResults = results.filter((r) => r.status !== 'draft');
  return {
    results,
    summary: {
      published: publishedResults.length,
      complete: publishedResults.filter((r) => r.status === 'complete').length,
      flagged: publishedResults.filter((r) => r.status === 'flagged').length,
      unverified: publishedResults.filter((r) => r.status === 'unverified')
        .length,
      drafts: results.length - publishedResults.length,
    },
  };
}
