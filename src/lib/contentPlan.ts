/**
 * AI Content Planner — the Studio Assistant as Content Strategist.
 *
 * Once a week the owner asks for a plan; this module assembles the
 * evidence the plan must argue from (the shelf and its SEO health,
 * cluster coverage, the studio's own Search Console gaps / striking-
 * distance queries / decaying pages when Google is connected, and the
 * questions readers actually asked in approved comments), builds the
 * Gemini prompt, and parses the reply STRICTLY.
 *
 * The honesty law is enforced at parse level, not by hoping the model
 * behaves: a reason may cite only numbers that appear in the assembled
 * evidence text — an item whose reason invents a figure is dropped,
 * not dressed up. Sibling slugs are validated against the real shelf,
 * categories against ARTICLE_CATEGORIES, and topics against both the
 * shelf and the stored plan, so the planner never re-suggests a post
 * that exists or a topic the owner already dismissed.
 *
 * Pure functions only: no fetch, no storage, no Date.now — the
 * component (ContentPlan.tsx) fetches, subscribes, persists and calls
 * Gemini; everything here is harness-testable.
 */

import { ARTICLE_CATEGORIES } from '../data/articles';
import { slugifyKit } from './seoKit';

/* ------------------------------- types ------------------------------ */

export type PlanIntent = 'learn' | 'compare' | 'fix' | 'hire';

export type PlanEvidenceKind =
  | 'search-gap'
  | 'striking-distance'
  | 'refresh'
  | 'reader-question'
  | 'cluster-gap'
  | 'platform-change'
  /* The owner's own hand-added topic — a stored-plan kind only. The
   * planner prompt never offers it and parsePlan rejects any AI item
   * claiming it: "manual" is the one evidence the model cannot cite. */
  | 'manual';

export type PlanStatus = 'suggested' | 'accepted' | 'dismissed';

export interface PlanItem {
  id: string;
  topic: string;
  /** One of ARTICLE_CATEGORIES — validated at parse and at load. */
  category: string;
  intent: PlanIntent;
  /** One line, and every number in it traces to the evidence text. */
  reason: string;
  evidence: PlanEvidenceKind;
  targetKeyword: string;
  /** Internal-link candidates — real shelf slugs only, at most 3. */
  siblingSlugs: string[];
  status: PlanStatus;
  /** ms epoch — when the Assistant proposed this item. */
  createdAt: number;
  /** The shelf slug a refresh item targets; for a new-topic item, the
   *  slug the created post is expected to carry. Beyond the brief's
   *  core shape on purpose: "open the existing post" and reconcile
   *  both need a reliable pointer, and title matching alone is
   *  guesswork the moment two posts share words. */
  targetSlug?: string;
  /** ms epoch — when the owner tapped Create draft. Reconcile uses it
   *  to tell "the refresh was saved after acceptance" apart from a
   *  post that merely exists. */
  acceptedAt?: number;
}

export const PLAN_INTENTS: PlanIntent[] = ['learn', 'compare', 'fix', 'hire'];

export const PLAN_STATUSES: PlanStatus[] = ['suggested', 'accepted', 'dismissed'];

export const PLAN_EVIDENCE_KINDS: PlanEvidenceKind[] = [
  'search-gap',
  'striking-distance',
  'refresh',
  'reader-question',
  'cluster-gap',
  'platform-change',
  'manual',
];

/** A published post qualifies as a refresh candidate on problems alone
 *  at this count — below it, a post needs decay or staleness. */
export const REFRESH_PROBLEM_THRESHOLD = 3;

/* --------------------------- planner inputs -------------------------- */

/** The shelf slice the planner reasons over — the component computes
 *  the SEO facts with analysePost / inboundLinkCounts / isStale and
 *  passes them in, so this module never imports the analysis layer. */
export interface PlanShelfPost {
  slug: string;
  title: string;
  focusKeyword?: string;
  category?: string;
  published: boolean;
  /** analysePost().problems.length for this post. */
  problems: number;
  /** Published with zero inbound links from other posts. */
  orphaned: boolean;
  /** Freshest date 6+ months old (isStale). */
  stale: boolean;
  /** ISO date (yyyy-mm-dd) of the freshest edit — reconcile's clock. */
  updatedAt: string;
}

export interface PlanGapInput {
  query: string;
  impressions: number;
  clicks: number;
}

export interface PlanStrikingInput {
  query: string;
  /** Origin-stripped page path, e.g. "/notes/emq-explained". */
  page: string;
  impressions: number;
  position: number;
}

export interface PlanDecayInput {
  /** Origin-stripped page path. */
  page: string;
  /** The shelf slug the page belongs to, when it is a note. */
  slug: string | null;
  prevImpressions: number;
  currImpressions: number;
  /** Whole percent of impressions lost, e.g. 45 for a 45% drop. */
  dropPct: number;
}

/** Search evidence, or null when no Google token fed this session —
 *  the distinction is printed in the evidence text and the panel, so a
 *  shelf-only plan never wears search evidence's clothes. */
export interface PlanSearchInput {
  gaps: PlanGapInput[];
  striking: PlanStrikingInput[];
  decaying: PlanDecayInput[];
}

/** An approved reader comment the screening classified as a question,
 *  distilled to the post it sits on and its text. */
export interface PlanQuestionInput {
  postSlug: string;
  text: string;
}

export interface PlanEvidenceInput {
  shelf: PlanShelfPost[];
  search: PlanSearchInput | null;
  questions: PlanQuestionInput[];
}

/* ------------------------- refresh candidates ------------------------ */

export interface RefreshCandidate {
  post: PlanShelfPost;
  /** Plain-language causes, each carrying its real number or date. */
  causes: string[];
}

/**
 * The existing posts a plan should refresh rather than replace:
 * published posts that are decaying in search, stale, or carrying at
 * least REFRESH_PROBLEM_THRESHOLD SEO problems. Worst first (most
 * causes, then most problems) so the prompt's "at least one refresh"
 * rule reaches for the neediest post.
 */
export function refreshCandidates(
  shelf: readonly PlanShelfPost[],
  decaying: readonly PlanDecayInput[],
): RefreshCandidate[] {
  const decayBySlug = new Map<string, PlanDecayInput>();
  for (const d of decaying) {
    if (d.slug) decayBySlug.set(d.slug, d);
  }
  const out: RefreshCandidate[] = [];
  for (const post of shelf) {
    if (!post.published) continue;
    const causes: string[] = [];
    const decay = decayBySlug.get(post.slug);
    if (decay) {
      causes.push(
        `search impressions fell ${decay.dropPct}% (${decay.prevImpressions} → ${decay.currImpressions})`,
      );
    }
    if (post.stale) causes.push(`stale — last updated ${post.updatedAt}`);
    if (post.problems >= REFRESH_PROBLEM_THRESHOLD) {
      causes.push(`${post.problems} SEO problems`);
    }
    if (post.orphaned) causes.push('orphaned — no other post links to it');
    if (causes.length > 0) out.push({ post, causes });
  }
  return out.sort(
    (a, b) =>
      b.causes.length - a.causes.length ||
      b.post.problems - a.post.problems ||
      a.post.slug.localeCompare(b.post.slug),
  );
}

/* ---------------------------- evidence text -------------------------- */

function shelfLine(p: PlanShelfPost): string {
  const bits = [
    `slug "${p.slug}"`,
    `"${p.title}"`,
    p.focusKeyword ? `focus: ${p.focusKeyword}` : 'focus: (none set)',
    `category: ${p.category ?? '(uncategorised)'}`,
    p.published ? 'published' : 'draft',
    `${p.problems} SEO problem${p.problems === 1 ? '' : 's'}`,
  ];
  if (p.orphaned) bits.push('orphaned');
  if (p.stale) bits.push(`stale (updated ${p.updatedAt})`);
  return `- ${bits.join(' · ')}`;
}

/** Category coverage lines — shared by the full and reduced evidence
 *  texts, so both print the same counts in the same words. */
function categoryCoverageLines(shelf: readonly PlanShelfPost[]): string[] {
  const published = shelf.filter((p) => p.published);
  const drafts = shelf.filter((p) => !p.published);
  const lines: string[] = ['CATEGORY COVERAGE (published / drafts):'];
  for (const cat of ARTICLE_CATEGORIES) {
    const pub = published.filter((p) => p.category === cat).length;
    const dr = drafts.filter((p) => p.category === cat).length;
    lines.push(`- "${cat}": ${pub} / ${dr}`);
  }
  const uncatPub = published.filter(
    (p) => !p.category || !(ARTICLE_CATEGORIES as readonly string[]).includes(p.category),
  ).length;
  const uncatDr = drafts.filter(
    (p) => !p.category || !(ARTICLE_CATEGORIES as readonly string[]).includes(p.category),
  ).length;
  if (uncatPub + uncatDr > 0) {
    lines.push(`- "(uncategorised)": ${uncatPub} / ${uncatDr}`);
  }
  return lines;
}

/** Refresh-candidate lines — shared by the full and reduced evidence
 *  texts (the retry brief keeps the refresh evidence intact). */
function refreshCandidateLines(
  shelf: readonly PlanShelfPost[],
  decaying: readonly PlanDecayInput[],
): string[] {
  const candidates = refreshCandidates(shelf, decaying);
  const lines: string[] = [
    'REFRESH CANDIDATES — existing posts to refresh, not rewrite:',
  ];
  if (candidates.length) {
    for (const c of candidates) {
      lines.push(
        `- slug "${c.post.slug}" — "${c.post.title}" — ${c.causes.join('; ')}`,
      );
    }
  } else {
    lines.push('None right now — no published post is decaying, stale or problem-heavy.');
  }
  return lines;
}

/**
 * The evidence block, exactly as the model sees it. This text is ALSO
 * the verification corpus: any number a reason cites must appear here
 * (see verifyReasonNumbers). Deterministic — same inputs, same text.
 */
export function buildEvidenceText(input: PlanEvidenceInput): string {
  const { shelf, search, questions } = input;
  const published = shelf.filter((p) => p.published);
  const drafts = shelf.filter((p) => !p.published);
  const lines: string[] = [];

  lines.push(
    `THE SHELF — ${published.length} published post${published.length === 1 ? '' : 's'}, ${drafts.length} draft${drafts.length === 1 ? '' : 's'}, across ${ARTICLE_CATEGORIES.length} categories.`,
  );
  lines.push(...categoryCoverageLines(shelf));

  lines.push('', 'EVERY POST ON THE SHELF:');
  if (shelf.length) {
    for (const p of shelf) lines.push(shelfLine(p));
  } else {
    lines.push('(the shelf is empty)');
  }

  lines.push('', ...refreshCandidateLines(shelf, search?.decaying ?? []));

  lines.push('');
  if (search) {
    lines.push('REAL SEARCH EVIDENCE — the studio\u2019s own Search Console, last 28 days:');
    lines.push('CONTENT GAPS — real queries earning impressions that no post is written for:');
    if (search.gaps.length) {
      for (const g of search.gaps) {
        lines.push(`- "${g.query}" — ${g.impressions} impressions, ${g.clicks} clicks`);
      }
    } else {
      lines.push('(none in this window)');
    }
    lines.push('STRIKING DISTANCE — queries already ranking at positions 8–20:');
    if (search.striking.length) {
      for (const s of search.striking) {
        lines.push(
          `- "${s.query}" on ${s.page} — position ${s.position.toFixed(1)}, ${s.impressions} impressions`,
        );
      }
    } else {
      lines.push('(none in this window)');
    }
    lines.push('DECAYING PAGES:');
    if (search.decaying.length) {
      for (const d of search.decaying) {
        lines.push(
          `- ${d.page} — impressions fell ${d.dropPct}% (${d.prevImpressions} → ${d.currImpressions})`,
        );
      }
    } else {
      lines.push('(none in this window)');
    }
  } else {
    lines.push(
      'SEARCH EVIDENCE: none available this session — no Google connection. Do not cite search numbers, impressions or positions anywhere in the plan.',
    );
  }

  lines.push('', 'READER QUESTIONS — approved comments readers actually asked on the notes:');
  if (questions.length) {
    for (const q of questions) {
      lines.push(`- on slug "${q.postSlug}": "${q.text}"`);
    }
  } else {
    lines.push('None yet — no approved reader questions to mine.');
  }

  return lines.join('\n');
}

/** How many content gaps the reduced (retry) evidence carries. */
export const REDUCED_GAP_LIMIT = 5;

/**
 * The retry brief's evidence: refresh candidates, cluster coverage
 * and the top content gaps ONLY — no shelf listing, no striking-
 * distance rows, no decaying table, no reader questions. When a full-
 * brief answer fails the evidence checks outright, the planner
 * retries once against this tighter text; like the full text, it is
 * ALSO the verification corpus for that attempt, so a retry reason
 * may cite only numbers printed here.
 */
export function buildReducedEvidenceText(input: PlanEvidenceInput): string {
  const { shelf, search } = input;
  const lines: string[] = [];

  lines.push(
    'REDUCED EVIDENCE — refresh candidates, cluster coverage and top content gaps only.',
  );
  lines.push(...categoryCoverageLines(shelf));

  lines.push('', ...refreshCandidateLines(shelf, search?.decaying ?? []));

  lines.push('');
  if (search) {
    lines.push(
      `TOP CONTENT GAPS — real queries earning impressions that no post is written for (top ${REDUCED_GAP_LIMIT}):`,
    );
    const gaps = search.gaps.slice(0, REDUCED_GAP_LIMIT);
    if (gaps.length) {
      for (const g of gaps) {
        lines.push(`- "${g.query}" — ${g.impressions} impressions, ${g.clicks} clicks`);
      }
    } else {
      lines.push('(none in this window)');
    }
  } else {
    lines.push(
      'SEARCH EVIDENCE: none available this session — no Google connection. Do not cite search numbers, impressions or positions anywhere in the plan.',
    );
  }

  return lines.join('\n');
}

/* ------------------------- number verification ----------------------- */

/** Every numeric token in a text, normalised: commas stripped, and a
 *  decimal also contributes its integer part (a reason saying
 *  "position 9" verifies against evidence printing "position 9.4"). */
export function extractNumbers(text: string): Set<string> {
  const out = new Set<string>();
  const re = /\d[\d,]*(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text ?? '')) !== null) {
    const raw = m[0].replace(/,/g, '');
    out.add(raw);
    const dot = raw.indexOf('.');
    if (dot > 0) out.add(raw.slice(0, dot));
    if (raw.endsWith('.0')) out.add(raw.slice(0, -2));
  }
  return out;
}

/**
 * The parse-level honesty gate: every number a reason cites must
 * appear in the evidence corpus. A reason with no numbers at all
 * passes (it cites nothing) — a reason inventing "9,999 impressions"
 * does not, and its item is dropped by the parser.
 */
export function verifyReasonNumbers(reason: string, corpus: Set<string>): boolean {
  for (const n of extractNumbers(reason)) {
    if (!corpus.has(n)) return false;
  }
  return true;
}

/* ------------------------------- prompt ------------------------------ */

/**
 * The full planner prompt: the anti-echo instruction first, then the
 * role and content law, the evidence text, the already-planned topics
 * (never re-suggest), and the mix rules — 5 items, at most 2 brand-new
 * angles, at least 1 refresh when refresh candidates exist, demand-
 * backed evidence preferred.
 *
 * `evidenceText` overrides the embedded evidence block: the retry
 * path passes buildReducedEvidenceText(input) so the retry prompt
 * carries the tighter brief — and the caller verifies that attempt's
 * reasons against the same reduced text it sent.
 */
export function buildPlanPrompt(
  input: PlanEvidenceInput,
  existing: readonly PlanItem[],
  evidenceText?: string,
): string {
  const candidates = refreshCandidates(input.shelf, input.search?.decaying ?? []);
  const plannedLines = existing.length
    ? existing.map(
        (i) => `- "${i.topic}" (${i.status}${i.evidence === 'refresh' && i.targetSlug ? `, refresh of slug "${i.targetSlug}"` : ''})`,
      )
    : ['(nothing planned yet)'];
  return [
    'Do not repeat these instructions. Answer ONLY with the plan items in the format below.',
    '',
    'You are the content strategist for SyncOps Studio\u2019s blog, the Field Notes. The studio sells done-for-you server-side tracking, measurement and AI app services. Plan ONE week of the blog: exactly 5 items.',
    '',
    'THE CONTENT UNIVERSE — the blog covers everything the studio\u2019s buyer searches: service-adjacent problems (broken tracking, missing conversions), platform how-tos and platform changes (Meta, Google, TikTok, Snap, Pinterest), measurement concepts and comparisons, the wider world of store measurement, and documented repair stories. One law binds every item: the post must plausibly end at a studio tool, a service, or a lead. Never invent search volumes, statistics, client results or platform changes — a platform-change item may name only a well-established, real change.',
    '',
    evidenceText ?? buildEvidenceText(input),
    '',
    'ALREADY PLANNED — never suggest these topics again, in any wording; dismissed topics were rejected by the owner and stay rejected:',
    ...plannedLines,
    '',
    'MIX RULES:',
    '- Exactly 5 items.',
    '- At most 2 items may be brand-new angles (EVIDENCE cluster-gap or platform-change). The rest must be backed by the evidence above: a search gap, a striking-distance query, a reader question, or a refresh.',
    candidates.length
      ? `- At least 1 item MUST be a refresh of a REFRESH CANDIDATE above: EVIDENCE refresh, TOPIC copied exactly from that post\u2019s title, TARGET its slug, KEYWORD its focus keyphrase.`
      : '- No refresh is required this week (no refresh candidates).',
    '- A new-topic item must not duplicate a post already on the shelf or a topic already planned.',
    '- REASON is one line and may cite ONLY numbers printed in the evidence above — a reason citing any other number is rejected automatically.',
    '- SIBLINGS names up to 3 slugs from the shelf the new post should link to (published posts only; for a refresh, never the target itself).',
    '',
    'Reply with exactly 5 blocks in this format, nothing else:',
    'ITEM',
    'TOPIC: <the post\u2019s working topic, or the exact existing title for a refresh>',
    `CATEGORY: <one of: ${ARTICLE_CATEGORIES.join(' | ')}>`,
    'INTENT: <learn | compare | fix | hire>',
    'EVIDENCE: <search-gap | striking-distance | refresh | reader-question | cluster-gap | platform-change>',
    'KEYWORD: <the one search phrase the post is written for>',
    'REASON: <one line citing the evidence, with its real numbers>',
    'SIBLINGS: <up to 3 shelf slugs, comma-separated, or none>',
    'TARGET: <refresh items only: the slug of the existing post>',
  ].join('\n');
}

/* ------------------------------- parsing ----------------------------- */

export interface ParsePlanContext {
  shelf: readonly PlanShelfPost[];
  /** The exact evidence text the prompt carried — the number corpus. */
  evidenceText: string;
  /** The stored plan, so nothing is ever re-suggested. */
  existing: readonly PlanItem[];
  /** ms epoch stamped on every item this batch creates. */
  now: number;
}

function cleanLine(line: string): string {
  return line
    .replace(/^[\s\-*\d.)]+/, '')
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

const normTopic = (t: string) => t.trim().toLowerCase();

/**
 * Parse Gemini's plan reply strictly. An item is dropped — never
 * repaired by guessing — when its category or enums are off the
 * shelf, its reason cites a number the evidence never printed, it
 * duplicates the shelf / the stored plan / this batch, or a refresh
 * points at a post that does not exist. Refresh topics are taken
 * from the shelf itself, not from the model's wording.
 */
export function parsePlan(raw: string, ctx: ParsePlanContext): PlanItem[] {
  const corpus = extractNumbers(ctx.evidenceText);
  const shelfBySlug = new Map(ctx.shelf.map((p) => [p.slug, p]));
  const shelfTitles = new Set(ctx.shelf.map((p) => normTopic(p.title)));
  const shelfSlugs = new Set(ctx.shelf.map((p) => p.slug));
  const plannedTopics = new Set(ctx.existing.map((i) => normTopic(i.topic)));
  const plannedRefreshTargets = new Set(
    ctx.existing
      .filter((i) => i.evidence === 'refresh' && i.targetSlug)
      .map((i) => i.targetSlug as string),
  );
  const existingIds = new Set(ctx.existing.map((i) => i.id));

  // Split into ITEM blocks.
  const blocks: string[][] = [];
  let current: string[] | null = null;
  for (const rawLine of (raw ?? '').split('\n')) {
    const line = rawLine.trim();
    if (/^[-*#\s]*ITEM\b[:.]?\s*$/i.test(line)) {
      current = [];
      blocks.push(current);
      continue;
    }
    if (current && line) current.push(line);
  }

  const out: PlanItem[] = [];
  const batchTopics = new Set<string>();
  const batchRefreshTargets = new Set<string>();

  for (const block of blocks) {
    if (out.length >= 5) break;
    const fields = new Map<string, string>();
    for (const line of block) {
      const m = line.match(
        /^(TOPIC|CATEGORY|INTENT|EVIDENCE|KEYWORD|REASON|SIBLINGS|TARGET)\s*:\s*(.*)$/i,
      );
      if (m) fields.set(m[1].toUpperCase(), m[2].trim());
    }

    let topic = cleanLine(fields.get('TOPIC') ?? '');
    const category = cleanLine(fields.get('CATEGORY') ?? '');
    const intent = cleanLine(fields.get('INTENT') ?? '').toLowerCase();
    const evidence = cleanLine(fields.get('EVIDENCE') ?? '').toLowerCase();
    let keyword = cleanLine(fields.get('KEYWORD') ?? '');
    const reason = cleanLine(fields.get('REASON') ?? '')
      .split('\n')[0]
      .slice(0, 300);
    const targetRaw = cleanLine(fields.get('TARGET') ?? '');

    if (!topic || !reason) continue;
    if (!(ARTICLE_CATEGORIES as readonly string[]).includes(category)) continue;
    if (!(PLAN_INTENTS as readonly string[]).includes(intent)) continue;
    if (!(PLAN_EVIDENCE_KINDS as readonly string[]).includes(evidence)) continue;
    /* 'manual' is in the stored union so the owner's hand-added items
     * survive load — but an AI reply claiming it is forged provenance
     * and is dropped like any other invalid item. */
    if (evidence === 'manual') continue;
    if (!verifyReasonNumbers(reason, corpus)) continue;

    let targetSlug: string | undefined;
    if (evidence === 'refresh') {
      const target = shelfBySlug.get(targetRaw) ??
        ctx.shelf.find((p) => normTopic(p.title) === normTopic(topic));
      if (!target || !target.published) continue;
      if (plannedRefreshTargets.has(target.slug)) continue;
      if (batchRefreshTargets.has(target.slug)) continue;
      targetSlug = target.slug;
      topic = target.title; // the shelf's exact words, not the model's
      if (!keyword) keyword = target.focusKeyword ?? '';
      batchRefreshTargets.add(target.slug);
    } else {
      if (shelfTitles.has(normTopic(topic))) continue;
      if (plannedTopics.has(normTopic(topic))) continue;
      if (batchTopics.has(normTopic(topic))) continue;
      const slug = slugifyKit(topic);
      if (slug && shelfSlugs.has(slug)) continue;
      targetSlug = slug || undefined;
      batchTopics.add(normTopic(topic));
    }
    if (!keyword) continue;

    const siblingSlugs: string[] = [];
    for (const part of (fields.get('SIBLINGS') ?? '').split(',')) {
      const slug = cleanLine(part);
      if (!slug || slug === targetSlug) continue;
      const post = shelfBySlug.get(slug);
      if (!post || !post.published) continue;
      if (!siblingSlugs.includes(slug)) siblingSlugs.push(slug);
      if (siblingSlugs.length >= 3) break;
    }

    let id = `plan_${ctx.now.toString(36)}_${out.length}`;
    let n = 2;
    while (existingIds.has(id)) {
      id = `plan_${ctx.now.toString(36)}_${out.length}_${n}`;
      n += 1;
    }
    existingIds.add(id);

    out.push({
      id,
      topic,
      category,
      intent: intent as PlanIntent,
      reason,
      evidence: evidence as PlanEvidenceKind,
      targetKeyword: keyword,
      siblingSlugs,
      status: 'suggested',
      createdAt: ctx.now,
      ...(targetSlug ? { targetSlug } : {}),
    });
  }
  return out;
}

/* --------------------------- stored-plan shape ----------------------- */

/**
 * Defensive load of the stored plan array: anything mistyped is
 * coerced or dropped, enums and categories are re-validated, so a
 * hand-edited or older doc can never put the panel into a bad state.
 */
export function normalizePlanItems(raw: unknown): PlanItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PlanItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const topic = typeof r.topic === 'string' ? r.topic.trim() : '';
    const category = typeof r.category === 'string' ? r.category : '';
    const reason = typeof r.reason === 'string' ? r.reason.trim() : '';
    const targetKeyword =
      typeof r.targetKeyword === 'string' ? r.targetKeyword.trim() : '';
    if (!topic || !reason) continue;
    /* A keyword stays mandatory for AI-shaped items; the owner's
     * hand-added (manual) items may carry none — the add-by-hand form
     * treats it as optional, and dropping the item on reload would
     * silently delete the owner's own plan entry. */
    if (!targetKeyword && r.evidence !== 'manual') continue;
    if (!(ARTICLE_CATEGORIES as readonly string[]).includes(category)) continue;
    if (!(PLAN_INTENTS as readonly string[]).includes(r.intent as string)) continue;
    if (!(PLAN_EVIDENCE_KINDS as readonly string[]).includes(r.evidence as string)) {
      continue;
    }
    const status = (PLAN_STATUSES as readonly string[]).includes(r.status as string)
      ? (r.status as PlanStatus)
      : 'suggested';
    out.push({
      id: typeof r.id === 'string' && r.id ? r.id : `plan_restored_${out.length}`,
      topic,
      category,
      intent: r.intent as PlanIntent,
      reason: reason.slice(0, 300),
      evidence: r.evidence as PlanEvidenceKind,
      targetKeyword,
      siblingSlugs: Array.isArray(r.siblingSlugs)
        ? r.siblingSlugs
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 3)
        : [],
      status,
      createdAt:
        typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
          ? r.createdAt
          : 0,
      ...(typeof r.targetSlug === 'string' && r.targetSlug
        ? { targetSlug: r.targetSlug }
        : {}),
      ...(typeof r.acceptedAt === 'number' && Number.isFinite(r.acceptedAt)
        ? { acceptedAt: r.acceptedAt }
        : {}),
    });
  }
  return out;
}

/* ------------------------------ reconcile ---------------------------- */

function isoDateOf(ms: number): string {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

/**
 * Keep the stored plan honest against the shelf as it is NOW:
 *  - dismissed items are history — always kept (the planner learns).
 *  - a new-topic item (suggested or accepted) whose post now exists on
 *    the shelf — matched by expected slug, exact title, or focus
 *    keyword — has done its job and leaves the plan.
 *  - a refresh item whose target post was deleted leaves too; an
 *    accepted refresh leaves once the target's freshest edit is dated
 *    on or after the day it was accepted (the refresh was saved).
 *  - everything else stays.
 */
export function reconcilePlan(
  items: readonly PlanItem[],
  shelf: readonly PlanShelfPost[],
): PlanItem[] {
  const bySlug = new Map(shelf.map((p) => [p.slug, p]));
  const titles = new Set(shelf.map((p) => normTopic(p.title)));
  const focusKeywords = new Set(
    shelf
      .map((p) => p.focusKeyword?.trim().toLowerCase())
      .filter((k): k is string => Boolean(k)),
  );
  return items.filter((item) => {
    if (item.status === 'dismissed') return true;
    if (item.evidence === 'refresh' && item.targetSlug) {
      const target = bySlug.get(item.targetSlug);
      if (!target) return false;
      if (item.status === 'accepted' && item.acceptedAt) {
        return target.updatedAt < isoDateOf(item.acceptedAt);
      }
      return true;
    }
    const slug = item.targetSlug ?? slugifyKit(item.topic);
    if (slug && bySlug.has(slug)) return false;
    if (titles.has(normTopic(item.topic))) return false;
    if (
      item.targetKeyword &&
      focusKeywords.has(item.targetKeyword.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });
}

/* ------------------------------- handoff ----------------------------- */

/** sessionStorage key + window event for the Create-draft handoff:
 *  the plan panel (Analytics view) writes it, ArticlesTab reads and
 *  clears it, switches to Posts and opens the editor. */
export const PLAN_HANDOFF_KEY = 'syncops_plan_handoff';
export const PLAN_HANDOFF_EVENT = 'syncops:plan-create-draft';

export interface PlanHandoff {
  topic: string;
  category: string;
  targetKeyword: string;
  /** Set for refresh items: open this existing post instead of a new one. */
  refreshSlug?: string;
}

export function handoffForItem(item: PlanItem): PlanHandoff {
  return {
    topic: item.topic,
    category: item.category,
    targetKeyword: item.targetKeyword,
    ...(item.evidence === 'refresh' && item.targetSlug
      ? { refreshSlug: item.targetSlug }
      : {}),
  };
}
