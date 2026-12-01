/**
 * SEO starter kit — the topic-first middle layer of the blog editor.
 *
 * The deterministic suite in ./seoAnalysis scores a draft against rules
 * of thumb, and the AI buttons in the editor draft from the post's own
 * text. This module is what sits between them: the owner types ONE
 * topic, and the kit is drafted from that topic + the draft + the shelf
 * + — when Google is connected and real searches match the topic — the
 * studio's own Search Console queries. Everything here is pure (no
 * fetch, no storage), so the evidence assembly, the kit parser and the
 * evidence line are harness-testable; the component does the fetching
 * and the Gemini call.
 *
 * Honesty law, same as ./opportunities: a number appears only when it
 * traces back to a fetched row, and when no real query was used the
 * evidence line SAYS SO — a kit drafted from the topic alone never
 * wears evidence's clothes.
 */

import { contentTokens } from './opportunities';
import type { GscQueryRow } from './googleData';

/* ------------------------------ shelf ------------------------------- */

/** The structural slice of an Article the kit needs — kept local so
 *  this module never imports the CMS layer. */
export interface ShelfArticle {
  id: string;
  title: string;
  focusKeyword?: string;
  category?: string;
  published: boolean;
}

/* --------------------- topic ↔ query matching ----------------------- */

/**
 * The real Search Console queries that belong to a topic: a query
 * matches when at least one of its distinct content tokens (see
 * contentTokens in ./opportunities — stopwords removed, length ≥ 3)
 * also appears in the topic's content tokens. A query sharing only
 * stopwords with the topic has no tokens left and can never match.
 * Top `limit` by impressions (then clicks, then text — stable order).
 */
export function matchQueriesToTopic(
  rows: readonly GscQueryRow[],
  topic: string,
  limit = 15,
): GscQueryRow[] {
  const topicTokens = new Set(contentTokens(topic));
  if (topicTokens.size === 0) return [];
  const matched = rows.filter((r) => {
    const queryTokens = new Set(contentTokens(r.query));
    for (const t of queryTokens) {
      if (topicTokens.has(t)) return true;
    }
    return false;
  });
  return [...matched]
    .sort(
      (a, b) =>
        b.impressions - a.impressions ||
        b.clicks - a.clicks ||
        a.query.localeCompare(b.query),
    )
    .slice(0, limit);
}

/* ---------------------------- siblings ------------------------------ */

/**
 * The shelf posts closest to this draft — the internal-link candidates
 * named in the kit prompt. Published posts only (a link to a draft is
 * a dead link on the live site), the post being edited excluded.
 *
 * Preference order: same category as the draft's selected category;
 * when the draft has no category, or nothing published shares it, fall
 * back to keyword overlap — content tokens shared between the topic /
 * draft title / draft focus keyphrase and each post's title + focus
 * keyphrase, most-shared first. Capped at 8: a shortlist, not a dump.
 */
export function pickSiblings(
  shelf: readonly ShelfArticle[],
  opts: {
    excludeId?: string | null;
    category?: string;
    topic: string;
    draftTitle?: string;
    draftFocus?: string;
  },
  limit = 8,
): ShelfArticle[] {
  const pool = shelf.filter((a) => a.published && a.id !== opts.excludeId);
  if (opts.category) {
    const sameCategory = pool.filter((a) => a.category === opts.category);
    if (sameCategory.length > 0) {
      return [...sameCategory]
        .sort((a, b) => a.title.localeCompare(b.title))
        .slice(0, limit);
    }
  }
  const reference = new Set([
    ...contentTokens(opts.topic),
    ...contentTokens(opts.draftTitle ?? ''),
    ...contentTokens(opts.draftFocus ?? ''),
  ]);
  if (reference.size === 0) return [];
  const scored: { article: ShelfArticle; score: number }[] = [];
  for (const a of pool) {
    const own = new Set([
      ...contentTokens(a.title),
      ...contentTokens(a.focusKeyword ?? ''),
    ]);
    let score = 0;
    for (const t of own) {
      if (reference.has(t)) score += 1;
    }
    if (score > 0) scored.push({ article: a, score });
  }
  return scored
    .sort(
      (x, y) =>
        y.score - x.score || x.article.title.localeCompare(y.article.title),
    )
    .slice(0, limit)
    .map((s) => s.article);
}

/* ------------------------------ the kit ----------------------------- */

export interface SeoKitLink {
  /** A slug from the real published shelf — validated on parse. */
  slug: string;
  anchor: string;
}

export interface SeoKit {
  primaryKeyword: string;
  relatedKeyphrases: string[];
  seoTitles: string[];
  metaDescription: string;
  slug: string;
  excerpt: string;
  internalLinks: SeoKitLink[];
}

/** True when every piece of the kit has been applied (or was empty). */
export function isKitEmpty(kit: SeoKit): boolean {
  return (
    !kit.primaryKeyword &&
    kit.relatedKeyphrases.length === 0 &&
    kit.seoTitles.length === 0 &&
    !kit.metaDescription &&
    !kit.slug &&
    !kit.excerpt &&
    kit.internalLinks.length === 0
  );
}

/** The same kebab rule the editor's slugify applies. */
export function slugifyKit(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Strip the decoration models add despite instructions: leading
 *  bullets / numbering and surrounding quotes. */
function cleanLine(line: string): string {
  return line
    .replace(/^[\s\-*\d.)]+/, '')
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

type KitSection =
  | 'primary'
  | 'related'
  | 'titles'
  | 'meta'
  | 'slug'
  | 'excerpt'
  | 'links';

const SECTION_HEADS: Record<string, KitSection> = {
  PRIMARY: 'primary',
  RELATED: 'related',
  TITLE: 'titles',
  TITLES: 'titles',
  META: 'meta',
  SLUG: 'slug',
  EXCERPT: 'excerpt',
  LINK: 'links',
  LINKS: 'links',
};

/**
 * Parse Gemini's structured kit reply. Strict by design — the same law
 * as the evidence parser in the editor: anything that doesn't fit the
 * shape is dropped, never repaired by guessing. Internal-link slugs
 * are validated against the real published shelf (`validLinkSlugs`);
 * an invented slug is dropped, however good its anchor text sounds.
 * The slug is normalised to kebab and capped at 60 characters.
 *
 * Returns null when the reply carries none of the kit's core (no
 * primary keyword, no titles, no meta) — the caller then shows the
 * raw output instead of a half-invented kit.
 */
export function parseSeoKit(
  raw: string,
  validLinkSlugs: ReadonlySet<string>,
): SeoKit | null {
  const sections: Record<KitSection, string[]> = {
    primary: [],
    related: [],
    titles: [],
    meta: [],
    slug: [],
    excerpt: [],
    links: [],
  };
  let current: KitSection | null = null;
  for (const rawLine of (raw ?? '').split('\n')) {
    const line = rawLine.trim();
    const head = line.match(
      /^(PRIMARY|RELATED|TITLES?|META|SLUG|EXCERPT|LINKS?)\s*:\s*(.*)$/i,
    );
    if (head) {
      current = SECTION_HEADS[head[1].toUpperCase()] ?? null;
      if (current && head[2].trim()) sections[current].push(head[2].trim());
      continue;
    }
    if (current && line) sections[current].push(line);
  }

  const firstClean = (lines: string[]): string =>
    lines.map(cleanLine).find((l) => l.length > 0) ?? '';

  const primaryKeyword = firstClean(sections.primary);
  const relatedKeyphrases = sections.related
    .join(' ')
    .split(',')
    .map((s) => cleanLine(s))
    .filter(Boolean)
    .slice(0, 6);
  const seoTitles = sections.titles
    .map(cleanLine)
    .filter((l) => l.length > 3)
    .slice(0, 3);
  const metaDescription = firstClean(sections.meta);

  let slug = slugifyKit(firstClean(sections.slug));
  if (slug.length > 60) slug = slug.slice(0, 60).replace(/-+$/, '');

  const excerpt = firstClean(sections.excerpt);

  const seenSlugs = new Set<string>();
  const internalLinks: SeoKitLink[] = [];
  for (const line of sections.links) {
    const cleaned = cleanLine(line);
    const bar = cleaned.indexOf('|');
    if (bar < 0) continue;
    const rawSlug = cleaned
      .slice(0, bar)
      .trim()
      .replace(/^["“]|["”]$/g, '');
    const anchor = cleaned.slice(bar + 1).trim();
    const slug = validLinkSlugs.has(rawSlug)
      ? rawSlug
      : validLinkSlugs.has(slugifyKit(rawSlug))
        ? slugifyKit(rawSlug)
        : null;
    if (!slug || !anchor || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);
    internalLinks.push({ slug, anchor });
    if (internalLinks.length >= 4) break;
  }

  if (!primaryKeyword && seoTitles.length === 0 && !metaDescription) {
    return null;
  }
  return {
    primaryKeyword,
    relatedKeyphrases,
    seoTitles,
    metaDescription,
    slug,
    excerpt,
    internalLinks,
  };
}

/* --------------------------- evidence line -------------------------- */

/** The honest line carried when NO real query fed the kit — verbatim,
 *  it is part of the product's honesty contract. */
export const NO_QUERIES_NOTE =
  'No Search Console queries matched this topic yet — connect Google in Analytics, or publish and let real queries accumulate.';

export interface EvidenceComposition {
  line: string;
  /** A qualification under the line, or null when real queries were used. */
  note: string | null;
}

/**
 * Compose the kit card's evidence header.
 *
 *   - Real queries used (queryCount > 0): the line names them, no note.
 *   - No token, or a token with zero topic matches (queryCount null or
 *     0): the base line plus NO_QUERIES_NOTE — the kit must not imply
 *     search evidence it never had.
 *   - The Search Console fetch failed (queriesFailed): the base line
 *     plus a note saying so — a degraded kit, openly labelled, never a
 *     blocked one.
 */
export function composeEvidence(input: {
  shelfCount: number;
  queryCount: number | null;
  queriesFailed?: boolean;
}): EvidenceComposition {
  const base = `Drafted from: your topic · the draft text · ${input.shelfCount} published note${input.shelfCount === 1 ? '' : 's'} on the shelf`;
  if (input.queriesFailed) {
    return {
      line: base,
      note: 'Search Console could not be reached just now, so this kit was drafted without real queries.',
    };
  }
  if (input.queryCount !== null && input.queryCount > 0) {
    return {
      line: `${base} · ${input.queryCount} real quer${input.queryCount === 1 ? 'y' : 'ies'} from your Search Console (last 28 days)`,
      note: null,
    };
  }
  return { line: base, note: NO_QUERIES_NOTE };
}
