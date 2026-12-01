import type { Article } from '../data/articles';
import { extractHeadings, parseArticleBody } from '../components/ArticleBody';

/**
 * Deterministic SEO + readability analysis for field notes — the
 * console's Yoast-class suite. Pure functions, no network, no AI: the
 * same post always scores the same way, and every finding is phrased
 * in plain words with the number that produced it. These are guidance
 * heuristics, not ranking guarantees — the UI labels them as such.
 *
 * Buckets mirror the familiar traffic-light structure: Problems (fix
 * first), Improvements (worth doing), Good results (already right).
 */

export interface SeoFinding {
  label: string;
  detail: string;
}

export interface LinkSuggestion {
  id: string;
  title: string;
  reason: string;
  cornerstone: boolean;
}

export interface SeoAnalysis {
  problems: SeoFinding[];
  improvements: SeoFinding[];
  good: SeoFinding[];
  wordCount: number;
  flesch: number | null;
  inboundLinks: number;
  suggestions: LinkSuggestion[];
}

/* --------------------------- text utilities --------------------------- */

/** Body → plain prose: links collapse to their labels, block markers go. */
export function bodyPlainText(body: string): string {
  return (body ?? '')
    .replace(/^\[(video|cta|tool):[^\]]*\]$/gm, ' ')
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/^##\s+/gm, '')
    .replace(/^- /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitWords(text: string): string[] {
  return (text ?? '').split(/\s+/).filter(Boolean);
}

export function splitSentences(text: string): string[] {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const matches = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? [];
  return matches.map((s) => s.trim()).filter((s) => /[A-Za-z]/.test(s));
}

function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w
    .replace(/e$/, '')
    .match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

/** Flesch reading ease (the real formula): higher = easier to read. */
export function fleschReadingEase(text: string): number | null {
  const words = splitWords(text);
  const sentences = splitSentences(text);
  if (words.length === 0 || sentences.length === 0) return null;
  const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
  const score =
    206.835 -
    1.015 * (words.length / sentences.length) -
    84.6 * (syllables / words.length);
  return Math.round(score * 10) / 10;
}

/** Non-overlapping, case-insensitive occurrences of a phrase. */
export function countPhrase(text: string, phrase: string): number {
  const hay = (text ?? '').toLowerCase();
  const needle = (phrase ?? '').trim().toLowerCase();
  if (!needle) return 0;
  let count = 0;
  let idx = hay.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = hay.indexOf(needle, idx + needle.length);
  }
  return count;
}

/* ------------------------------- links -------------------------------- */

/** True when the body carries at least one internal link — a markdown
 * link to a site path, or a [cta:]/[tool:] card block. */
export function hasInternalLink(body: string): boolean {
  return (
    /\[[^\]]+\]\(\/[^)\s]+\)/.test(body ?? '') ||
    /^\[(cta|tool):[A-Za-z0-9-]+\]$/m.test(body ?? '')
  );
}

export function hasOutboundLink(body: string): boolean {
  return /\[[^\]]+\]\(https:\/\/[^)\s]+\)/.test(body ?? '');
}

function bodyLinksTo(body: string, articleId: string): boolean {
  return new RegExp(`\\]\\(/notes/${articleId}/?\\)`).test(body ?? '');
}

/** How many OTHER posts' bodies link to each post, by post id. */
export function inboundLinkCounts(allArticles: Article[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const target of allArticles) {
    let n = 0;
    for (const source of allArticles) {
      if (source.id !== target.id && bodyLinksTo(source.body, target.id)) n += 1;
    }
    counts.set(target.id, n);
  }
  return counts;
}

export function parseRelatedKeyphrases(article: Article): string[] {
  return (article.relatedKeyphrases ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

/* ------------------------- linking suggestions ------------------------ */

export function suggestLinks(
  article: Article,
  allArticles: Article[],
  limit = 5,
): LinkSuggestion[] {
  const kw = (article.focusKeyword ?? '').trim().toLowerCase();
  const kwWords = kw.split(/\s+/).filter((w) => w.length > 2);
  const scored: { s: LinkSuggestion; score: number; order: number }[] = [];
  for (const other of allArticles) {
    if (other.id === article.id) continue;
    if (bodyLinksTo(article.body, other.id)) continue; // already linked
    let score = 0;
    const reasons: string[] = [];
    const sharedTags = other.tags.filter((t) => article.tags.includes(t));
    if (sharedTags.length) {
      score += 2 * sharedTags.length;
      reasons.push(`shares the tag${sharedTags.length > 1 ? 's' : ''} ${sharedTags.join(', ')}`);
    }
    if (article.category && other.category === article.category) {
      score += 2;
      reasons.push('sits in the same category');
    }
    if (other.cornerstone) {
      score += 3;
      reasons.push('is a cornerstone post');
    }
    if (kwWords.length) {
      const titleHit = kwWords.some((w) => other.title.toLowerCase().includes(w));
      const bodyHit = kwWords.some((w) => other.body.toLowerCase().includes(w));
      if (titleHit) {
        score += 2;
        reasons.push('its title overlaps your keyphrase');
      } else if (bodyHit) {
        score += 1;
        reasons.push('it mentions your keyphrase words');
      }
    }
    if (score > 0) {
      scored.push({
        s: {
          id: other.id,
          title: other.title || other.id,
          reason: reasons.join(' · '),
          cornerstone: other.cornerstone === true,
        },
        score,
        order: other.order,
      });
    }
  }
  scored.sort(
    (a, b) =>
      Number(b.s.cornerstone) - Number(a.s.cornerstone) ||
      b.score - a.score ||
      a.order - b.order,
  );
  return scored.slice(0, limit).map((x) => x.s);
}

/* ------------------------------ analysis ------------------------------ */

const TRANSITION_WORDS = [
  'however', 'therefore', 'because', 'first', 'second', 'then', 'next',
  'also', 'finally', 'indeed', 'instead', 'meanwhile', 'thus', 'as a result',
  'for example', 'for instance', 'in practice', 'in short', 'in fact',
  'above all', 'similarly', 'otherwise', 'after all', 'in the end',
];

const PASSIVE_RE =
  /\b(am|is|are|was|were|be|been|being)\s+([a-z]+ed|done|made|sent|given|shown|built|set|taken|written|known|seen|found|kept|held|paid|told|brought|chosen|driven|grown|broken|caught|left|met|put|sold|spent|taught|thought|understood)\b/i;

export function analysePost(article: Article, allArticles: Article[]): SeoAnalysis {
  const problems: SeoFinding[] = [];
  const improvements: SeoFinding[] = [];
  const good: SeoFinding[] = [];

  const plain = bodyPlainText(article.body);
  const words = splitWords(plain);
  const wordCount = words.length;
  const sentences = splitSentences(plain);
  const flesch = fleschReadingEase(plain);
  const inbound = inboundLinkCounts(allArticles).get(article.id) ?? 0;
  const suggestions = suggestLinks(article, allArticles);

  const seoTitleRendered = article.seoTitle?.trim()
    ? article.seoTitle.trim()
    : `${article.title} — SyncOps Studio`;
  const metaEffective = (article.metaDescription ?? '').trim() || article.excerpt.trim();
  const kw = (article.focusKeyword ?? '').trim();
  const kwLower = kw.toLowerCase();

  /* ------------------------------ SEO ------------------------------ */
  if (!kw) {
    problems.push({
      label: 'No focus keyphrase set',
      detail:
        'Set the one search phrase this post should be found for — most of the checks below key off it.',
    });
  } else {
    // Keyphrase in SEO title (+ near the start)
    const titleText = (article.seoTitle?.trim() || article.title).toLowerCase();
    const titleIdx = titleText.indexOf(kwLower);
    if (titleIdx === -1) {
      problems.push({
        label: 'Keyphrase missing from the SEO title',
        detail: `“${kw}” never appears in the title searchers will see.`,
      });
    } else if (titleIdx > Math.max(10, titleText.length * 0.35)) {
      improvements.push({
        label: 'Keyphrase sits late in the SEO title',
        detail: 'Titles that open with the keyphrase tend to read as more relevant.',
      });
    } else {
      good.push({ label: 'Keyphrase in the SEO title, near the start', detail: '' });
    }

    // Keyphrase in meta description
    if (!metaEffective) {
      problems.push({
        label: 'No meta description',
        detail: 'Write one — it is the text searchers read under your title.',
      });
    } else if (!metaEffective.toLowerCase().includes(kwLower)) {
      improvements.push({
        label: 'Keyphrase missing from the meta description',
        detail: 'Working the phrase into the description helps it read as the answer.',
      });
    } else {
      good.push({ label: 'Keyphrase in the meta description', detail: '' });
    }

    // Keyphrase in slug
    if (article.id.toLowerCase().includes(kwLower.replace(/\s+/g, '-'))) {
      good.push({ label: 'Keyphrase in the slug', detail: '' });
    } else {
      improvements.push({
        label: 'Keyphrase not in the slug',
        detail: `The slug is /notes/${article.id}. Only change it if the post is new — renaming breaks the old link.`,
      });
    }

    // Keyphrase in first paragraph
    const firstPara = (article.body.split(/\n\s*\n/).map((s) => s.trim()).find(Boolean) ?? '')
      .toLowerCase();
    if (firstPara.includes(kwLower)) {
      good.push({ label: 'Keyphrase in the first paragraph', detail: '' });
    } else {
      improvements.push({
        label: 'Keyphrase not in the first paragraph',
        detail: 'Readers (and search engines) decide early whether a post is on-topic.',
      });
    }

    // Keyphrase in a heading
    const headingText = extractHeadings(article.body)
      .map((h) => h.text)
      .join(' ')
      .toLowerCase();
    if (headingText.includes(kwLower)) {
      good.push({ label: 'Keyphrase in a heading', detail: '' });
    } else {
      improvements.push({
        label: 'Keyphrase in no heading',
        detail: 'One heading carrying the phrase helps structure the post around it.',
      });
    }

    // Keyphrase density
    const occurrences = countPhrase(plain, kw);
    const kwWordCount = splitWords(kw).length || 1;
    const density = wordCount > 0 ? (occurrences * kwWordCount * 100) / wordCount : 0;
    if (occurrences === 0) {
      problems.push({
        label: 'Keyphrase never appears in the body',
        detail: `“${kw}” is not written anywhere in the post itself.`,
      });
    } else if (density > 2.5) {
      problems.push({
        label: `Keyphrase density is ${density.toFixed(1)}% — that reads as stuffing`,
        detail: 'Above roughly 2.5% a phrase starts to read as forced. Let some mentions go.',
      });
    } else if (density < 0.5) {
      improvements.push({
        label: `Keyphrase density is thin (${density.toFixed(1)}%)`,
        detail: 'A few natural mentions — intro, a heading, the close — usually land it.',
      });
    } else {
      good.push({
        label: `Keyphrase density ${density.toFixed(1)}% — inside the sane band`,
        detail: '',
      });
    }

    // Related keyphrases — light check: present somewhere in the body.
    const related = parseRelatedKeyphrases(article);
    if (related.length) {
      const found = related.filter((r) => countPhrase(plain, r) > 0);
      const missing = related.filter((r) => countPhrase(plain, r) === 0);
      if (found.length) {
        good.push({
          label: `Related keyphrase${found.length > 1 ? 's' : ''} present: ${found.join(', ')}`,
          detail: '',
        });
      }
      if (missing.length) {
        improvements.push({
          label: `Related keyphrase${missing.length > 1 ? 's' : ''} absent: ${missing.join(', ')}`,
          detail: 'A passing mention is enough — these are supporting phrases, not targets.',
        });
      }
    }
  }

  // Links
  if (hasInternalLink(article.body)) {
    good.push({ label: 'Body links onward inside the site', detail: '' });
  } else {
    problems.push({
      label: 'No internal links in the body',
      detail:
        'Link to the service, tool or note this post points toward — a post with no onward link is a dead end.',
    });
  }
  if (hasOutboundLink(article.body)) {
    good.push({ label: 'Body cites an outbound source', detail: '' });
  } else {
    improvements.push({
      label: 'No outbound links',
      detail: 'Where the post leans on a platform fact, linking the source earns trust.',
    });
  }

  // Lengths
  if (wordCount >= 600) {
    good.push({ label: `${wordCount} words — full guide length`, detail: '' });
  } else if (wordCount >= 300) {
    improvements.push({
      label: `${wordCount} words — under guide length`,
      detail: 'Guidance only: guides tend to need ~600+ words to cover a topic fully.',
    });
  } else {
    problems.push({
      label: `Only ${wordCount} words`,
      detail: 'That is thin for a post meant to be found — develop the topic or merge it into a bigger note.',
    });
  }
  if (seoTitleRendered.length >= 30 && seoTitleRendered.length <= 65) {
    good.push({
      label: `SEO title is ${seoTitleRendered.length} characters — in the band`,
      detail: '',
    });
  } else {
    improvements.push({
      label: `SEO title is ${seoTitleRendered.length} characters`,
      detail: 'Roughly 30–65 characters keeps the whole title visible in results.',
    });
  }
  if (metaEffective) {
    if (metaEffective.length >= 120 && metaEffective.length <= 160) {
      good.push({
        label: `Meta description is ${metaEffective.length} characters — in the band`,
        detail: '',
      });
    } else {
      improvements.push({
        label: `Meta description is ${metaEffective.length} characters`,
        detail: 'Roughly 120–160 characters fills the snippet without being cut off.',
      });
    }
  }

  // Cover
  if (article.coverDataUrl) {
    good.push({ label: 'Cover image present', detail: '' });
  } else {
    improvements.push({
      label: 'No cover image',
      detail: 'The card falls back to a designed cover — a real cover also becomes the social image.',
    });
  }

  // Inbound links
  if (inbound > 0) {
    good.push({
      label: `Linked from ${inbound} other post${inbound > 1 ? 's' : ''}`,
      detail: '',
    });
  } else if (article.published) {
    improvements.push({
      label: 'Orphaned: no other post links here',
      detail: 'Posts nothing links to are hard for readers and crawlers to find.',
    });
  }

  /* --------------------------- readability --------------------------- */
  if (flesch !== null) {
    if (flesch >= 60) {
      good.push({
        label: `Flesch reading ease ${flesch} — easy to read`,
        detail: 'Readability guidance, not a grade.',
      });
    } else if (flesch >= 50) {
      improvements.push({
        label: `Flesch reading ease ${flesch} — fairly difficult`,
        detail: 'Guidance: shorter sentences and plainer words would lift it toward 60+.',
      });
    } else {
      problems.push({
        label: `Flesch reading ease ${flesch} — hard going`,
        detail: 'Guidance: this reads as academic. Shorten sentences; swap jargon for plain words.',
      });
    }
  }

  if (sentences.length >= 5) {
    const longOnes = sentences.filter((s) => splitWords(s).length > 20).length;
    const pct = Math.round((longOnes * 100) / sentences.length);
    if (pct <= 25) {
      good.push({ label: `Sentence length is healthy (${pct}% over 20 words)`, detail: '' });
    } else if (pct <= 40) {
      improvements.push({
        label: `${pct}% of sentences run over 20 words`,
        detail: 'Guidance: splitting the longest few makes the post noticeably easier.',
      });
    } else {
      problems.push({
        label: `${pct}% of sentences run over 20 words`,
        detail: 'Guidance: most readers stall on long sentences — split them.',
      });
    }

    const passive = sentences.filter((s) => PASSIVE_RE.test(s)).length;
    const passivePct = Math.round((passive * 100) / sentences.length);
    if (passivePct <= 10) {
      good.push({ label: `Passive voice is rare (~${passivePct}% of sentences)`, detail: '' });
    } else {
      improvements.push({
        label: `Passive voice in ~${passivePct}% of sentences (approximate check)`,
        detail: 'Guidance: active voice (“we send the event”) reads stronger than passive (“the event is sent”).',
      });
    }

    const withTransition = sentences.filter((s) => {
      const low = s.toLowerCase();
      return TRANSITION_WORDS.some((w) => low.includes(w));
    }).length;
    const transPct = Math.round((withTransition * 100) / sentences.length);
    if (transPct >= 30) {
      good.push({ label: `Transition words carry ${transPct}% of sentences`, detail: '' });
    } else {
      improvements.push({
        label: `Only ${transPct}% of sentences carry a transition word`,
        detail: 'Guidance: words like “however”, “for example” and “as a result” stitch paragraphs together (aim ~30%).',
      });
    }

    // Consecutive sentences starting with the same word
    const starts = sentences.map(
      (s) => (s.match(/[A-Za-z']+/)?.[0] ?? '').toLowerCase(),
    );
    let runWord = '';
    let runLen = 0;
    let worst: { word: string; len: number } | null = null;
    for (const w of starts) {
      if (w && w === runWord) runLen += 1;
      else {
        runWord = w;
        runLen = 1;
      }
      if (runLen >= 3 && (!worst || runLen > worst.len)) worst = { word: runWord, len: runLen };
    }
    if (worst) {
      improvements.push({
        label: `${worst.len} sentences in a row start with “${worst.word}”`,
        detail: 'Guidance: vary sentence openings to keep the rhythm alive.',
      });
    }
  }

  // Paragraph length + subheading distribution, from the block structure.
  const blocks = parseArticleBody(article.body);
  let longParas = 0;
  let wordsSinceHeading = 0;
  let maxRunWithoutHeading = 0;
  let headingsSeen = 0;
  for (const b of blocks) {
    if (b.kind === 'heading') {
      headingsSeen += 1;
      maxRunWithoutHeading = Math.max(maxRunWithoutHeading, wordsSinceHeading);
      wordsSinceHeading = 0;
    } else if (b.kind === 'paragraph') {
      const n = splitWords(bodyPlainText(b.text)).length;
      if (n > 150) longParas += 1;
      wordsSinceHeading += n;
    } else if (b.kind === 'list') {
      wordsSinceHeading += b.items.reduce(
        (sum, item) => sum + splitWords(bodyPlainText(item)).length,
        0,
      );
    }
  }
  maxRunWithoutHeading = Math.max(maxRunWithoutHeading, wordsSinceHeading);
  if (longParas > 0) {
    improvements.push({
      label: `${longParas} paragraph${longParas > 1 ? 's' : ''} over 150 words`,
      detail: 'Guidance: break long paragraphs — walls of text lose readers on phones.',
    });
  } else if (wordCount >= 300) {
    good.push({ label: 'Paragraphs stay under 150 words', detail: '' });
  }
  if (wordCount >= 600 && headingsSeen === 0) {
    improvements.push({
      label: 'No subheadings in a long post',
      detail: 'Guidance: headings every ~300 words let readers scan.',
    });
  } else if (maxRunWithoutHeading > 300) {
    improvements.push({
      label: `One stretch runs ${maxRunWithoutHeading} words without a subheading`,
      detail: 'Guidance: a heading every ~300 words keeps the post scannable.',
    });
  } else if (headingsSeen >= 2) {
    good.push({ label: 'Subheadings break the post up well', detail: '' });
  }

  return { problems, improvements, good, wordCount, flesch, inboundLinks: inbound, suggestions };
}

/** A post is stale when its freshest date is 6+ months old. */
export function isStale(article: Article, now = Date.now()): boolean {
  const freshest = article.updatedAt || article.publishedAt;
  const t = new Date(`${freshest}T00:00:00`).getTime();
  if (Number.isNaN(t)) return false;
  return now - t > 182 * 24 * 3_600_000;
}
