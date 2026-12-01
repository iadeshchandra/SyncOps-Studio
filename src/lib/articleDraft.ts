/**
 * AI full-article drafting — the brand production formula, encoded.
 *
 * The studio's brands run on one loop: the AI drafts, a human-shape
 * (polish) pass fixes the rhythm, and the owner edits and publishes —
 * the human pass is the originality, not a trick played on a detector.
 * This module carries that loop for field notes:
 *
 *   1. buildDraftPrompt — one topic (+ the SEO kit when one exists)
 *      in, a full 900–1,300-word body out. The prompt IS the formula:
 *      the studio voice, the mechanism-first structure, the honesty
 *      law (no invented clients, numbers or results — the owner's own
 *      experience notes are the originality core, and where they are
 *      absent the draft leaves [add your example] markers instead of
 *      inventing a story), and body format v2 only.
 *   2. buildPolishPrompt — human rhythm ONLY: vary the sentences, cut
 *      the filler, change no facts. Every [cta:]/[tool:]/[video:]
 *      block and every link target must survive byte-identical, and
 *      validatePolishResult proves it before anything is applied.
 *
 * Everything here is pure (no fetch, no storage, no imports), so the
 * prompt assembly, the word counting, the short-draft rejection and
 * the block-preservation check are harness-testable. The component
 * (ArticlesTab) does the AI call via the router (lib/aiRouter).
 */

/* ------------------------------ inputs ------------------------------ */

export interface DraftLinkInput {
  /** A slug from the real published shelf — the only links allowed. */
  slug: string;
  /** The anchor text the link must be written with, exactly. */
  anchor: string;
}

export interface DraftServiceInput {
  id: string;
  name: string;
}

export interface DraftToolInput {
  slug: string;
  name: string;
}

export interface ArticleDraftInput {
  /** The kit's topic field, or the post title when no topic was typed. */
  topic: string;
  title?: string;
  category?: string;
  /** The kit's primary keyword (or the draft's focus keyphrase). */
  primaryKeyword?: string;
  /** The kit's related keyphrases (or the draft's, split). */
  relatedKeyphrases?: string[];
  /** The kit's internal-link plan — validated sibling slugs + anchors. */
  links: DraftLinkInput[];
  /** Every service line a [cta: ID] block may point at. */
  serviceLines: DraftServiceInput[];
  /** Every free tool a [tool: SLUG] block may point at. */
  tools: DraftToolInput[];
  /** The owner's own field notes — the originality core. Optional. */
  experienceNotes?: string;
  minWords?: number;
  maxWords?: number;
}

/** A returned draft shorter than this is rejected, never inserted. */
export const MIN_DRAFT_WORDS = 300;

/** The marker a draft leaves where only the owner's real example fits. */
export const EXAMPLE_MARKER = '[add your example]';

/* --------------------------- word counting -------------------------- */

/**
 * Reader-visible text of a body — the same reduction the editor's own
 * counter applies (src/lib/articles bodyPlainText): block lines drop
 * out, links keep their label, heading and list markers strip. Kept
 * local so this module stays dependency-free; the two must agree, or
 * the word counts shown here and in the editor would drift apart.
 */
export function plainTextOf(body: string): string {
  return (body ?? '')
    .replace(/^\[(video|cta|tool):[^\]]*\]$/gm, ' ')
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/^##\s+/gm, '')
    .replace(/^- /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Word count of a body — reader-visible words only. */
export function countDraftWords(text: string): number {
  const plain = plainTextOf(text);
  return plain ? plain.split(/\s+/).filter(Boolean).length : 0;
}

/* ------------------------- the drafting prompt ---------------------- */

const VOICE_RULES = [
  'VOICE — write like the studio\u2019s field notes:',
  '- A warm expert practitioner explaining a mechanism to a smart store owner. Plain words, contractions, varied sentence length — short sentences land points, longer ones explain.',
  '- Mechanism first: always explain WHY something happens before what to do about it.',
  '- Honest about limits: say what a fix does not do, and where the honest answer is "this depends".',
  '- Address the reader directly, but sparingly — a few "you" moments per section, not every sentence.',
  '- NEVER use AI filler: "in today\u2019s digital landscape", "in the ever-evolving world", "delve", "furthermore", "moreover", "it\u2019s important to note", "it\u2019s worth noting", "when it comes to", "at the end of the day", "unlock", "leverage" as a verb, "robust", "seamless", "game-changer", "supercharge". No hype, no superlatives you cannot prove.',
  '- NEVER invent: no client names, no case stories, no statistics, no percentages, no prices, no results. If a claim needs a number you were not given, explain the mechanism without one.',
].join('\n');

const STRUCTURE_RULES = [
  'STRUCTURE — in this order:',
  '1. Opening: answer the search intent directly in the first ~100 words — the reader should know the short answer before the first heading.',
  '2. The mechanism: why this happens, in plain terms, before any advice.',
  '3. The way through: where the topic is a fix, give the steps as a "- " list, each item starting "Step N — ". Where it is not a fix, develop the explanation in headed sections.',
  '4. A section, headed in your own words, about the mistakes that make it worse — the traps a reader can still avoid.',
  '5. Closing: hand the reader the decision — what they can honestly do themselves, and the point at which hiring it done is the cheaper option. The very last line of the article is the service-card block (see FORMAT).',
].join('\n');

/**
 * Assemble the full drafting prompt. The kit feeds it when one exists
 * (primary keyword, related keyphrases, the internal-link plan); the
 * owner's experience notes, when given, are marked as the only field
 * material the draft may use — when absent, the prompt orders markers
 * instead of invented stories.
 */
export function buildDraftPrompt(input: ArticleDraftInput): string {
  const minWords = input.minWords ?? 900;
  const maxWords = input.maxWords ?? 1300;
  const primary = (input.primaryKeyword ?? '').trim();
  const related = (input.relatedKeyphrases ?? [])
    .map((s) => s.trim())
    .filter(Boolean);
  const notes = (input.experienceNotes ?? '').trim();

  const parts: string[] = [
    `Write the full draft of ONE blog post (a "field note") for SyncOps Studio, a done-for-you server-side tracking and measurement service studio. Target length: ${minWords}\u2013${maxWords} words.`,
    '',
    `TOPIC — what this post must answer: ${input.topic}`,
    `Post title so far: ${input.title?.trim() || '(not set — write to the topic)'}`,
    `Category: ${input.category?.trim() || '(none)'}`,
    '',
    VOICE_RULES,
    '',
    STRUCTURE_RULES,
  ];

  if (primary) {
    parts.push(
      '',
      'KEYPHRASES:',
      `- Primary keyphrase: "${primary}". Weave it naturally into the first 100 words, into one ## heading, and into the closing section. Use it roughly 4\u20138 times across the whole article — the studio\u2019s own checker flags keyphrase density above 2.5% as stuffing, so stay well under that and never repeat it in consecutive sentences.`,
    );
    if (related.length) {
      parts.push(
        `- Supporting keyphrases — use where they fit naturally, never forced: ${related.join(', ')}.`,
      );
    }
  }

  parts.push(
    '',
    'FORMAT — the studio\u2019s body format, nothing else:',
    '- Plain text only. No HTML, no bold, no italics, no tables, no code fences, no preamble like "Here is the article" — return ONLY the article body.',
    '- A line starting "## " is a section heading. Use 3\u20135 headings.',
    '- Consecutive lines starting "- " form a bullet list.',
    '- A blank line separates every block.',
  );
  if (input.links.length) {
    parts.push(
      '- Internal links: ONLY the ones listed here, each written exactly as shown and woven into a sentence where it genuinely helps the reader. No other links, and no external links at all:',
      ...input.links.map((l) => `  [${l.anchor}](/notes/${l.slug})`),
    );
  } else {
    parts.push(
      '- Internal links: none are available for this post — include no links at all, and no external links.',
    );
  }
  if (input.serviceLines.length) {
    parts.push(
      '- Service card: the article\u2019s last line is exactly one block line, [cta: ID], using the id of the ONE service line below that genuinely matches this topic:',
      ...input.serviceLines.map((s) => `  [cta: ${s.id}] — ${s.name}`),
    );
  }
  if (input.tools.length) {
    parts.push(
      '- Tool card: where a free tool genuinely helps the reader, you may add ONE block line [tool: SLUG] on its own line, using a slug from this list only:',
      ...input.tools.map((t) => `  [tool: ${t.slug}] — ${t.name}`),
    );
  }

  parts.push('');
  if (notes) {
    parts.push(
      'OWNER\u2019S EXPERIENCE NOTES — the originality core of this post. Weave these real field details in as first-person studio experience ("in one audit we ran\u2026", "the mistake we see most often is\u2026"). Use ONLY what is written here — do not embellish it, add numbers to it, or extend the story beyond these notes. These notes are the owner\u2019s FIRST-PARTY facts: reproduce their figures, percentages and specifics EXACTLY as written — the no-invention rule forbids ADDING numbers, never removing or softening the owner\u2019s own. Keep the owner\u2019s numerals as numerals exactly as given \u2014 write 73%, not seventy-three percent:',
      notes,
    );
  } else {
    parts.push(
      `OWNER\u2019S EXPERIENCE NOTES: none provided. Do NOT invent field stories, client situations or results. Where a real example would strengthen the article — at most 2\u20133 places — put the marker ${EXAMPLE_MARKER} in the sentence where the owner\u2019s real example belongs, and keep the surrounding explanation mechanism-true.`,
    );
  }

  return parts.join('\n');
}

/* -------------------------- the polish prompt ----------------------- */

/**
 * The human-shape pass. Rhythm ONLY — the hard rule is that facts,
 * claims, numbers, names and links do not move, and every block line
 * survives byte-identical. validatePolishResult enforces that rule
 * on whatever comes back; this prompt states it.
 */
export function buildPolishPrompt(body: string): string {
  return [
    'Polish ONE blog post body for SyncOps Studio. This is a human-rhythm pass ONLY — the facts are already right; your job is how it reads.',
    '',
    'DO:',
    '- Vary the sentence length: break up runs of same-length sentences, split any sentence past ~30 words where a break keeps the meaning, let a short sentence land a point now and then.',
    '- Cut filler and repetition: "it\u2019s important to note", "in today\u2019s digital landscape", furthermore/moreover chains, throat-clearing openings, the same point made twice.',
    '- Sharpen headings where the wording is vague — only when the meaning stays exactly the same.',
    '- Keep the warm, plain, practitioner voice: contractions are fine, hype is not.',
    '',
    'HARD RULES — breaking one fails the pass:',
    '- Change no facts. Add no claims, numbers, statistics, names, dates, prices or results.',
    '- Add no links, and remove none. Every link keeps its exact text and its exact target.',
    '- Keep every [cta: \u2026], [tool: \u2026] and [video: \u2026] block line byte-identical, in the same place in the flow.',
    '- Keep the same sections, in the same order, saying the same things — this is a polish, not a rewrite, and not a summary: the length stays close to the original.',
    '- Keep the body format: "## " headings, "- " list lines, blank lines between blocks. Plain text only — no bold, italics, HTML, tables or code fences.',
    '',
    'Return ONLY the polished body, nothing else — no preamble, no notes about what you changed.',
    '',
    'THE BODY:',
    body,
  ].join('\n');
}

/* --------------------------- result handling ------------------------ */

/**
 * Clean a model reply into a body: trim, and strip ONE wrapping code
 * fence (models add it despite instructions). Nothing else is touched
 * — the words are the model's until the owner edits them.
 */
export function cleanDraftOutput(text: string): string {
  let out = (text ?? '').trim();
  const fence = out.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
  if (fence) out = fence[1].trim();
  return out;
}

/**
 * Short-draft rejection: a draft (or a polish) under MIN_DRAFT_WORDS
 * is a failed generation, not a short article — it is never inserted.
 */
export function validateDraftBody(text: string): { ok: boolean; words: number } {
  const words = countDraftWords(text);
  return { ok: words >= MIN_DRAFT_WORDS, words };
}

/* --------------------- block-preservation check --------------------- */

const VIDEO_TOKEN_RE = /^\[video:\s*([A-Za-z0-9_-]{11})\s*\]$/;
const CTA_TOKEN_RE = /^\[cta:\s*([A-Za-z0-9-]+)\s*\]$/;
const TOOL_TOKEN_RE = /^\[tool:\s*([A-Za-z0-9-]+)\s*\]$/;
const LINK_TOKEN_RE = /\[([^\]]+)\]\(([^)\s]+)\)/g;

/**
 * The tokens a polish pass must preserve, in document order: every
 * [video:]/[cta:]/[tool:] block (normalised to `[kind: id]`, the same
 * normalisation both sides get) and every markdown link's TARGET.
 * Link labels are prose and may be polished; targets may not move.
 */
export function extractPreservedTokens(body: string): string[] {
  const tokens: string[] = [];
  for (const rawLine of (body ?? '').split('\n')) {
    const line = rawLine.trim();
    const video = line.match(VIDEO_TOKEN_RE);
    if (video) {
      tokens.push(`[video: ${video[1]}]`);
      continue;
    }
    const cta = line.match(CTA_TOKEN_RE);
    if (cta) {
      tokens.push(`[cta: ${cta[1]}]`);
      continue;
    }
    const tool = line.match(TOOL_TOKEN_RE);
    if (tool) {
      tokens.push(`[tool: ${tool[1]}]`);
      continue;
    }
    LINK_TOKEN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LINK_TOKEN_RE.exec(line)) !== null) {
      tokens.push(m[2]);
    }
  }
  return tokens;
}

/** Strict, order-sensitive equality of two preserved-token lists. */
export function preservedTokensEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

export interface PolishCheck {
  ok: boolean;
  /** Plain-language reason when not ok — shown verbatim in the editor. */
  reason: string;
  words: number;
}

/**
 * Gate a polish result before it may replace the body: the preserved
 * tokens must be identical, and the result must not come back short
 * or gutted (a polish shapes rhythm; it does not summarise).
 */
export function validatePolishResult(before: string, after: string): PolishCheck {
  const words = countDraftWords(after);
  if (
    !preservedTokensEqual(
      extractPreservedTokens(before),
      extractPreservedTokens(after),
    )
  ) {
    return {
      ok: false,
      reason:
        'The polish pass changed a service card, tool card, video or link target \u2014 nothing was applied. Run it again.',
      words,
    };
  }
  if (words < MIN_DRAFT_WORDS) {
    return {
      ok: false,
      reason: `The polish came back too short (${words} words) \u2014 nothing was applied. Run it again.`,
      words,
    };
  }
  const beforeWords = countDraftWords(before);
  if (beforeWords > 0 && words < beforeWords * 0.6) {
    return {
      ok: false,
      reason:
        'The polish cut the article down instead of shaping it \u2014 nothing was applied. Run it again.',
      words,
    };
  }
  return { ok: true, reason: '', words };
}
