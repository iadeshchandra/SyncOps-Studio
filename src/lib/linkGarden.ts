/**
 * Link Gardener — the Studio Assistant as the shelf's librarian.
 *
 * Internal links are how readers (and crawlers) move between the
 * Field Notes; a post nothing links to is hard to find, and a post
 * that links nowhere is a dead end. This module builds the note→note
 * link graph from the bodies themselves and suggests the missing
 * links — with the evidence printed on every suggestion: the shared
 * content tokens, the category, the link counts. No relevance claim
 * is made without the tokens that back it.
 *
 * The graph parsing is the analytics layer's own rule (seoAnalysis
 * bodyLinksTo: a markdown link whose target is /notes/<slug>), so
 * the gardener and the dashboard can never disagree about what a
 * link is. Only published notes are nodes — a draft's links help no
 * reader yet.
 *
 * Nothing is inserted anywhere by this module or its panel: a
 * suggestion offers a drafted sentence (AI, advisory) and a jump
 * into the editor. The owner pastes, or doesn't.
 *
 * Pure functions only — harness-testable.
 */

import type { Article } from '../data/articles';
import { contentTokens } from './opportunities';
import { parseRelatedKeyphrases } from './seoAnalysis';

/** The gardener never shows more than this many suggestions — a
 *  shortlist the owner can actually work through. */
export const GARDEN_SUGGESTION_LIMIT = 10;

/** A pair needs at least this many shared content tokens before the
 *  gardener calls them related (rule b). */
export const GARDEN_PAIR_MIN_SHARED = 2;

/** A note linking to fewer than this many other notes is a near
 *  dead end (rule c). */
export const GARDEN_MIN_OUTBOUND = 2;

/* ------------------------------- graph ------------------------------- */

/** Every /notes/<slug> target a body links to — the same shape the
 *  analytics inbound counter recognises (seoAnalysis bodyLinksTo). */
export function noteLinkTargets(body: string): string[] {
  const out: string[] = [];
  const re = /\]\(\/notes\/([A-Za-z0-9-]+)\/?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body ?? '')) !== null) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

export interface NoteGraphNode {
  slug: string;
  /** Slugs this note links to (published shelf slugs only). */
  linksOut: string[];
  /** Slugs of published notes that link to this note. */
  linksIn: string[];
}

/** The published shelf as a link graph. */
export function buildNoteGraph(
  articles: readonly Article[],
): Map<string, NoteGraphNode> {
  const published = articles.filter((a) => a.published);
  const slugs = new Set(published.map((a) => a.id));
  const graph = new Map<string, NoteGraphNode>();
  for (const a of published) {
    graph.set(a.id, { slug: a.id, linksOut: [], linksIn: [] });
  }
  for (const a of published) {
    const node = graph.get(a.id);
    if (!node) continue;
    for (const target of noteLinkTargets(a.body)) {
      if (target === a.id || !slugs.has(target)) continue;
      node.linksOut.push(target);
      graph.get(target)?.linksIn.push(a.id);
    }
  }
  return graph;
}

/* ------------------------------ relevance ---------------------------- */

/** The content tokens a note argues from: title + focus keyphrase +
 *  related keyphrases, tokenised by the opportunities layer's rule
 *  (lowercase, ≥3 chars, stopwords removed). */
export function noteTokens(article: Article): Set<string> {
  const set = new Set<string>();
  for (const t of contentTokens(article.title)) set.add(t);
  if (article.focusKeyword) {
    for (const t of contentTokens(article.focusKeyword)) set.add(t);
  }
  for (const phrase of parseRelatedKeyphrases(article)) {
    for (const t of contentTokens(phrase)) set.add(t);
  }
  return set;
}

function sharedTokens(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter((t) => b.has(t)).sort();
}

/* ----------------------------- suggestions --------------------------- */

export type GardenSuggestionKind = 'orphan-inbound' | 'unlinked-pair' | 'thin-outbound';

export interface GardenSuggestion {
  fromSlug: string;
  toSlug: string;
  kind: GardenSuggestionKind;
  /** The evidence, in plain words — shared tokens and counts named. */
  reason: string;
  /** The distinct content tokens both notes share (may be empty when
   *  the only evidence is a shared category — the reason says so). */
  sharedTokens: string[];
}

interface Scored {
  suggestion: GardenSuggestion;
  /** Sort aid: orphans first, then pairs, then thin-outbound; inside
   *  a kind, more shared tokens first. */
  rank: number;
}

export function gardenSuggestions(
  articles: readonly Article[],
  limit: number = GARDEN_SUGGESTION_LIMIT,
): GardenSuggestion[] {
  const published = articles.filter((a) => a.published);
  const graph = buildNoteGraph(published);
  const tokens = new Map(published.map((a) => [a.id, noteTokens(a)]));
  const scored: Scored[] = [];
  const seenPairs = new Set<string>();
  const pairKey = (from: string, to: string) => `${from}→${to}`;

  const bestSibling = (
    self: Article,
    exclude: (candidate: Article) => boolean,
  ): { article: Article; shared: string[] } | null => {
    let best: { article: Article; shared: string[] } | null = null;
    for (const other of published) {
      if (other.id === self.id || exclude(other)) continue;
      const shared = sharedTokens(tokens.get(self.id)!, tokens.get(other.id)!);
      const sameCategory =
        !!self.category && other.category === self.category;
      if (shared.length === 0 && !sameCategory) continue;
      if (
        !best ||
        shared.length > best.shared.length ||
        (shared.length === best.shared.length &&
          other.id.localeCompare(best.article.id) < 0)
      ) {
        best = { article: other, shared };
      }
    }
    return best;
  };

  /* (a) Orphans: a published note with no inbound links gets a
   * suggested inbound from its most relevant sibling. */
  for (const note of published) {
    const node = graph.get(note.id);
    if (!node || node.linksIn.length > 0) continue;
    const best = bestSibling(note, () => false);
    if (!best) continue;
    const from = best.article;
    if (seenPairs.has(pairKey(from.id, note.id))) continue;
    seenPairs.add(pairKey(from.id, note.id));
    const sameCategory = !!note.category && from.category === note.category;
    scored.push({
      rank: 0,
      suggestion: {
        fromSlug: from.id,
        toSlug: note.id,
        kind: 'orphan-inbound',
        sharedTokens: best.shared,
        reason:
          `No other post links to /notes/${note.id} — it is orphaned. ` +
          (best.shared.length
            ? `“${from.title || from.id}” is its closest sibling: shared tokens ${best.shared.join(', ')}${sameCategory ? `, same category (${note.category})` : ''}.`
            : `“${from.title || from.id}” sits in the same category (${note.category}) — no shared content tokens, so the category is the whole evidence.`),
      },
    });
  }

  /* (b) Unlinked pairs: same category, ≥ GARDEN_PAIR_MIN_SHARED
   * shared tokens, no link either way. The link is suggested from
   * the note with fewer outbound note-links (it needs the path out
   * more), ties broken by slug for stability. */
  for (let i = 0; i < published.length; i += 1) {
    for (let j = i + 1; j < published.length; j += 1) {
      const a = published[i];
      const b = published[j];
      if (!a.category || a.category !== b.category) continue;
      const shared = sharedTokens(tokens.get(a.id)!, tokens.get(b.id)!);
      if (shared.length < GARDEN_PAIR_MIN_SHARED) continue;
      const na = graph.get(a.id);
      const nb = graph.get(b.id);
      if (!na || !nb) continue;
      if (na.linksOut.includes(b.id) || nb.linksOut.includes(a.id)) continue;
      const from = na.linksOut.length <= nb.linksOut.length ? a : b;
      const to = from === a ? b : a;
      if (seenPairs.has(pairKey(from.id, to.id))) continue;
      seenPairs.add(pairKey(from.id, to.id));
      scored.push({
        rank: 1,
        suggestion: {
          fromSlug: from.id,
          toSlug: to.id,
          kind: 'unlinked-pair',
          sharedTokens: shared,
          reason:
            `Same category (${a.category}) and ${shared.length} shared tokens (${shared.join(', ')}), ` +
            `yet neither post links to the other. Suggested from “${from.title || from.id}” — it links out to ${graph.get(from.id)?.linksOut.length ?? 0} note(s), the fewer of the two.`,
        },
      });
    }
  }

  /* (c) Thin outbound: a note linking to fewer than
   * GARDEN_MIN_OUTBOUND other notes gets a suggested outbound to
   * its most relevant sibling it does not already link to. */
  for (const note of published) {
    const node = graph.get(note.id);
    if (!node || node.linksOut.length >= GARDEN_MIN_OUTBOUND) continue;
    const already = new Set(node.linksOut);
    const best = bestSibling(note, (c) => already.has(c.id));
    if (!best) continue;
    const to = best.article;
    if (seenPairs.has(pairKey(note.id, to.id))) continue;
    seenPairs.add(pairKey(note.id, to.id));
    scored.push({
      rank: 2,
      suggestion: {
        fromSlug: note.id,
        toSlug: to.id,
        kind: 'thin-outbound',
        sharedTokens: best.shared,
        reason:
          `“${note.title || note.id}” links out to only ${node.linksOut.length} other note(s) — a near dead end. ` +
          (best.shared.length
            ? `Its most relevant unlinked sibling is “${to.title || to.id}”: shared tokens ${best.shared.join(', ')}.`
            : `Its closest unlinked sibling by category is “${to.title || to.id}” (${note.category}) — no shared content tokens.`),
      },
    });
  }

  return scored
    .sort(
      (x, y) =>
        x.rank - y.rank ||
        y.suggestion.sharedTokens.length - x.suggestion.sharedTokens.length ||
        x.suggestion.fromSlug.localeCompare(y.suggestion.fromSlug) ||
        x.suggestion.toSlug.localeCompare(y.suggestion.toSlug),
    )
    .slice(0, limit)
    .map((s) => s.suggestion);
}

/* ------------------------------ AI sentence -------------------------- */

/**
 * The sentence-drafting prompt: ONE natural sentence the owner can
 * paste into the FROM post, carrying a markdown link to the TO post.
 * Advisory only — the panel shows it with a Copy button; nothing is
 * inserted into any note.
 */
export function buildLinkSentencePrompt(
  from: Pick<Article, 'id' | 'title'>,
  to: Pick<Article, 'id' | 'title'>,
): string {
  return [
    'Do not repeat these instructions. Reply with exactly one sentence and nothing else.',
    '',
    `A blog post titled "${from.title}" (/notes/${from.id}) should link to a sibling post titled "${to.title}" (/notes/${to.id}). Write ONE natural sentence the owner can paste into the first post where it fits the flow — a genuine cross-reference a reader would thank, not an advertisement. The sentence must contain exactly one markdown link to the second post, in the form [anchor text](/notes/${to.id}), with anchor text drawn from the second post's topic. No invented facts, statistics or claims about either post beyond what their titles state.`,
  ].join('\n');
}
