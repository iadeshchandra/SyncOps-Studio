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

/**
 * The garble guard — shared by the kit parser and the editor's older
 * "Suggest SEO titles" button. A live sighting (2026-12-02) applied
 * the string "i-o-n-s- -D-o-n-'-t- -M-a-t" as an SEO title: a response
 * corrupted into alternating character-hyphen pairs, accepted because
 * the old parsing took any line. A plausible title has real words in
 * it: at least 3 words, at least 15 characters, hyphens as seasoning
 * (≤ 30% of the characters), and never the alternating char-hyphen
 * pattern itself.
 */
export function isPlausibleTitle(title: string): boolean {
  const t = title.trim();
  if (t.length < 15) return false;
  if (t.split(/\s+/).filter(Boolean).length < 3) return false;
  const hyphens = (t.match(/-/g) ?? []).length;
  if (hyphens / t.length > 0.3) return false;
  if (/^(.\-)+./.test(t)) return false;
  return true;
}

/** Trim to at most `max` characters at the last word boundary that
 *  fits — an over-long field is shortened, never dropped whole. */
function trimAtWordBoundary(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
  return base.replace(/[\s,;:.!?\-–—]+$/, '').trim();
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

/** A parsed kit plus the plain-words record of every repair and
 *  absence the salvage made — the card shows them, so nothing the
 *  parser touched is ever silent. */
export interface ParsedSeoKit {
  kit: SeoKit;
  notes: string[];
}

/**
 * Parse Gemini's structured kit reply — SALVAGE parsing, since the
 * live defect of 2026-12-02: a reply cut off mid-stream (the kit call
 * ran on the 700-token short-draft budget) lost its titles and meta
 * silently, because strict parsing dropped whatever didn't fit. Now
 * every complete field that arrived is kept: however many title lines
 * survived (≥ 1 is a valid kit), over-long titles and meta are trimmed
 * at a word boundary instead of dropped, and garbled title lines are
 * rejected by isPlausibleTitle. Each repair or absence is recorded in
 * `notes` in plain words for the card to show. Internal-link slugs
 * are still validated against the real published shelf
 * (`validLinkSlugs`); an invented slug is dropped, however good its
 * anchor text sounds. The slug is normalised to kebab and capped at
 * 60 characters.
 *
 * Returns null only when the reply carries no parseable primary
 * keyword at all — the caller then shows the raw output instead of a
 * half-invented kit. A kit with a primary keyword but no titles and
 * no meta is still a kit; its notes say what is missing.
 */
export function parseSeoKit(
  raw: string,
  validLinkSlugs: ReadonlySet<string>,
): ParsedSeoKit | null {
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

  const notes: string[] = [];

  /* Titles — keep every complete line that arrived. Garbled lines are
   * rejected by the guard; over-long ones are trimmed at a word
   * boundary. Both repairs are counted for the notes. */
  const seoTitles: string[] = [];
  let trimmedTitles = 0;
  let garbledTitles = 0;
  for (const line of sections.titles) {
    const cleaned = cleanLine(line);
    if (!cleaned) continue;
    if (!isPlausibleTitle(cleaned)) {
      garbledTitles += 1;
      continue;
    }
    if (cleaned.length > 60) {
      trimmedTitles += 1;
      seoTitles.push(trimAtWordBoundary(cleaned, 60));
    } else {
      seoTitles.push(cleaned);
    }
    if (seoTitles.length >= 3) break;
  }
  if (trimmedTitles > 0) {
    notes.push(
      `${trimmedTitles} title${trimmedTitles === 1 ? ' was' : 's were'} trimmed to fit 60 characters.`,
    );
  }
  if (garbledTitles > 0) {
    notes.push(
      `${garbledTitles} title${garbledTitles === 1 ? '' : 's'} came back garbled and ${garbledTitles === 1 ? 'was' : 'were'} dropped.`,
    );
  }
  if (seoTitles.length === 0) {
    notes.push(
      'No usable SEO titles arrived — use the “Suggest SEO titles” button below or write one yourself.',
    );
  } else if (seoTitles.length < 3) {
    notes.push(
      `Only ${seoTitles.length} of the 3 SEO titles arrived — the answer may have been cut off.`,
    );
  }

  /* Meta — trimmed at a word boundary when over-long; absent stays
   * absent, and the absence is named on the card, never silent. */
  let metaDescription = firstClean(sections.meta);
  if (metaDescription.length > 160) {
    metaDescription = trimAtWordBoundary(metaDescription, 160);
    notes.push('The meta description was trimmed to fit 160 characters.');
  }
  if (!metaDescription) {
    notes.push(
      'No meta description arrived — draft one with the button below or write it yourself.',
    );
  }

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

  if (!primaryKeyword) {
    return null;
  }
  return {
    kit: {
      primaryKeyword,
      relatedKeyphrases,
      seoTitles,
      metaDescription,
      slug,
      excerpt,
      internalLinks,
    },
    notes,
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
