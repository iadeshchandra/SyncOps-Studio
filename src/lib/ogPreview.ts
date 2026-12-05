/**
 * Open Graph / meta-tag preview generator — pure logic.
 *
 * The page is form-based by design: the visitor types the tags, and
 * everything here works from those typed values only. Nothing in this
 * file fetches a URL, crawls a page, or claims to have seen the live
 * site — the preview shows what the tags WOULD look like when shared,
 * and the checks say what to fix first, in plain words.
 *
 * The image size is read client-side by the page (a `new Image()` probe
 * returning naturalWidth/naturalHeight) and passed in as OgImageState —
 * this module never guesses a size it was not given.
 */

import type { ToolReport } from './report';

export type TwitterCard = 'summary' | 'summary_large_image';

export interface OgInputs {
  /** The page address, as typed (may be empty). */
  url: string;
  title: string;
  description: string;
  imageUrl: string;
  twitterCard: TwitterCard;
}

/** What the page's client-side image probe found. 'none' = no image
 *  URL entered; 'loading' = the probe is still running (the dimension
 *  check is simply skipped until it settles); 'error'/'timeout' = the
 *  address did not return a picture. */
export type OgImageState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'loaded'; width: number; height: number }
  | { status: 'error' }
  | { status: 'timeout' };

export interface OgCheck {
  id: string;
  level: 'error' | 'warning' | 'ok';
  title: string;
  /** What it means, in plain words. */
  meaning: string;
  /** What to fix first — empty when there is nothing to fix. */
  fix: string;
}

/** What Google shows before it cuts a title off (~60 characters) and a
 *  description (~155–160 characters). The limits are the widely
 *  documented display widths, stated on the page as approximate. */
export const OG_TITLE_LIMIT = 60;
export const OG_DESC_LIMIT = 160;
/** The image size every platform prefers (Open Graph's own
 *  recommendation): 1200×630, a 1.91:1 shape. */
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;
export const OG_IMAGE_RATIO = OG_IMAGE_WIDTH / OG_IMAGE_HEIGHT;
/** A description under this many characters says too little for a
 *  search snippet to work with. */
export const OG_DESC_SHORT = 50;

export function truncateTitle(title: string): { display: string; truncated: boolean } {
  const t = title.trim();
  if (t.length <= OG_TITLE_LIMIT) return { display: t, truncated: false };
  return { display: `${t.slice(0, OG_TITLE_LIMIT).trimEnd()}…`, truncated: true };
}

export function truncateDescription(desc: string): { display: string; truncated: boolean } {
  const d = desc.trim();
  if (d.length <= OG_DESC_LIMIT) return { display: d, truncated: false };
  return { display: `${d.slice(0, OG_DESC_LIMIT).trimEnd()}…`, truncated: true };
}

/** The host of a typed URL, or null when it is empty or not a real
 *  address. Never throws on visitor input. */
export function hostOf(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  try {
    return new URL(u).hostname;
  } catch {
    return null;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The copy-paste tags, generated from the inputs and HTML-escaped.
 * A tag is left out entirely when its value is empty — an empty
 * og:title is worse than a missing one, because it overrides the
 * page's real title with nothing. og:type and twitter:card are always
 * present: the card type is chosen on the form, never left blank.
 */
export function buildMetaTags(inputs: OgInputs): string {
  const lines: string[] = [];
  const prop = (property: string, value: string) => {
    const v = value.trim();
    if (v) lines.push(`<meta property="${property}" content="${escapeHtml(v)}" />`);
  };
  const name = (n: string, value: string) => {
    const v = value.trim();
    if (v) lines.push(`<meta name="${n}" content="${escapeHtml(v)}" />`);
  };
  prop('og:title', inputs.title);
  prop('og:description', inputs.description);
  prop('og:image', inputs.imageUrl);
  prop('og:url', inputs.url);
  lines.push('<meta property="og:type" content="website" />');
  lines.push(`<meta name="twitter:card" content="${inputs.twitterCard}" />`);
  name('twitter:title', inputs.title);
  name('twitter:description', inputs.description);
  name('twitter:image', inputs.imageUrl);
  return lines.join('\n');
}

/**
 * The checks, in the order to fix them: errors first, then warnings,
 * then the things that are already right. Every check says what it
 * means and what to fix first — a fact without the plain-words
 * meaning is not a check this studio ships.
 */
export function analyseOg(inputs: OgInputs, image: OgImageState): OgCheck[] {
  const title = inputs.title.trim();
  const desc = inputs.description.trim();
  const url = inputs.url.trim();
  const errors: OgCheck[] = [];
  const warnings: OgCheck[] = [];
  const oks: OgCheck[] = [];

  if (!title) {
    errors.push({
      id: 'no-title',
      level: 'error',
      title: 'No title entered',
      meaning:
        'Search and every share card would show the page address instead of a headline — nothing tells a person what the page is.',
      fix: 'Write a title under 60 characters, with the most important words first.',
    });
  } else if (title.length > OG_TITLE_LIMIT) {
    warnings.push({
      id: 'title-truncates',
      level: 'warning',
      title: 'Title truncates in search',
      meaning: `Google shows about the first 60 characters, then cuts the rest behind … — your title is ${title.length} characters, so roughly ${title.length - OG_TITLE_LIMIT} are hidden.`,
      fix: 'Shorten it to under 60 characters and move the important words to the front.',
    });
  } else {
    oks.push({
      id: 'title-fits',
      level: 'ok',
      title: 'Title fits in search',
      meaning: `At ${title.length} characters it shows in full in Google — nothing is cut off.`,
      fix: '',
    });
  }

  if (!desc) {
    errors.push({
      id: 'no-description',
      level: 'error',
      title: 'No description entered',
      meaning:
        'Search shows a snippet Google picks from the page instead — usually the first text it finds, which is rarely the sentence you would choose.',
      fix: 'Write one or two sentences, under 160 characters, saying what the visitor gets.',
    });
  } else if (desc.length > OG_DESC_LIMIT) {
    warnings.push({
      id: 'description-long',
      level: 'warning',
      title: 'Description truncates in search',
      meaning: `Google shows about the first 160 characters — your description is ${desc.length}, so roughly ${desc.length - OG_DESC_LIMIT} are hidden behind ….`,
      fix: 'Shorten it to under 160 characters, keeping the offer and the reason to click at the front.',
    });
  } else if (desc.length < OG_DESC_SHORT) {
    warnings.push({
      id: 'description-short',
      level: 'warning',
      title: 'Description is very short',
      meaning: `At ${desc.length} characters it says little about the page — Google often replaces a thin description with text from the page.`,
      fix: 'Say what the page offers and who it is for, in one full sentence.',
    });
  } else {
    oks.push({
      id: 'description-fits',
      level: 'ok',
      title: 'Description fits in search',
      meaning: `At ${desc.length} characters it shows in full in Google — nothing is cut off.`,
      fix: '',
    });
  }

  if (image.status === 'none') {
    errors.push({
      id: 'no-image',
      level: 'error',
      title: 'No OG image',
      meaning:
        'Shares show a plain link with no picture — the card that gets the least attention on every platform.',
      fix: 'Add an image URL — a 1200×630 picture, the size every platform prefers.',
    });
  } else if (image.status === 'error' || image.status === 'timeout') {
    errors.push({
      id: 'image-error',
      level: 'error',
      title: 'Image could not be loaded — check the URL',
      meaning:
        'The image address did not return a picture, so no platform can show it — the card falls back to a plain link.',
      fix: 'Open the image URL in a browser: if it does not show a picture there, the address is wrong or the file is not public.',
    });
  } else if (image.status === 'loaded') {
    const { width, height } = image;
    if (width < OG_IMAGE_WIDTH || height < OG_IMAGE_HEIGHT) {
      warnings.push({
        id: 'image-small',
        level: 'warning',
        title: 'Image is smaller than 1200×630',
        meaning: `At ${width}×${height} it is below the size platforms prefer — a small image is stretched, or shown small, on large shares.`,
        fix: 'Export the image at 1200×630 or larger.',
      });
    }
    const ratio = width / height;
    if (Math.abs(ratio - OG_IMAGE_RATIO) > 0.12) {
      warnings.push({
        id: 'image-ratio',
        level: 'warning',
        title: 'Image is not the 1.91:1 shape',
        meaning: `At ${width}×${height} the shape is ${ratio.toFixed(2)}:1, not the wide 1.91:1 platforms expect — the edges get cropped on large cards.`,
        fix: 'Crop or re-export the image at 1200×630.',
      });
    }
    if (width >= OG_IMAGE_WIDTH && height >= OG_IMAGE_HEIGHT && Math.abs(ratio - OG_IMAGE_RATIO) <= 0.12) {
      oks.push({
        id: 'image-size-ok',
        level: 'ok',
        title: 'Image size is right',
        meaning: `At ${width}×${height} it is at least 1200×630 in the wide 1.91:1 shape every platform prefers.`,
        fix: '',
      });
    }
    if (inputs.twitterCard === 'summary' && ratio > 1.2) {
      warnings.push({
        id: 'card-mismatch',
        level: 'warning',
        title: 'Summary card crops your wide image',
        meaning:
          'The summary card shows a small square thumbnail — your wide image is cropped to a square and most of it is never seen.',
        fix: 'Switch the card type to Summary large image.',
      });
    } else {
      oks.push({
        id: 'card-matches',
        level: 'ok',
        title: 'Card type matches the image',
        meaning:
          inputs.twitterCard === 'summary_large_image'
            ? 'The large-image card shows your wide picture in full.'
            : 'The summary card suits this squarer picture.',
        fix: '',
      });
    }
  }
  // While the image is still loading, the dimension and card checks
  // are simply skipped — a check must never guess a size it has not
  // seen. The page says the size is being checked.
  if (image.status === 'none' && inputs.twitterCard === 'summary_large_image') {
    warnings.push({
      id: 'card-no-image',
      level: 'warning',
      title: 'Large-image card, but no image',
      meaning:
        'The card asks for a large picture and there is none — shares show a plain card until an image is added.',
      fix: 'Add an OG image, or switch the card type to Summary.',
    });
  }

  if (!url) {
    warnings.push({
      id: 'no-url',
      level: 'warning',
      title: 'No page URL entered',
      meaning:
        'og:url is left out of the tags — shares may attach to a different page than the one you meant.',
      fix: 'Enter the page’s full address, starting https://.',
    });
  } else if (!/^https?:\/\//i.test(url)) {
    warnings.push({
      id: 'url-invalid',
      level: 'warning',
      title: 'Page URL is not a full address',
      meaning:
        'The address does not start with https:// — platforms may not recognise it as a page address.',
      fix: 'Enter the full address, starting https://.',
    });
  } else {
    oks.push({
      id: 'url-ok',
      level: 'ok',
      title: 'Page URL is set',
      meaning: 'og:url points at the page, so shares attach to the right address.',
      fix: '',
    });
  }

  return [...errors, ...warnings, ...oks];
}

/** Short plain-words phrases for the lead label, one per finding. */
const CHECK_PHRASES: Record<string, string> = {
  'no-title': 'no title',
  'title-truncates': 'title truncates in search',
  'no-description': 'no description',
  'description-long': 'description truncates',
  'description-short': 'description very short',
  'no-image': 'no OG image',
  'image-error': 'image would not load',
  'image-small': 'image smaller than 1200×630',
  'image-ratio': 'image not 1.91:1',
  'card-mismatch': 'card type crops the image',
  'card-no-image': 'large-image card with no image',
  'no-url': 'no page URL',
  'url-invalid': 'page URL is not a full address',
};

/** The lead's `domain` label: host · the top findings in plain words
 *  (errors and warnings only, at most three). Follows the
 *  pixel-auditor-scan pattern — the brief quotes it back verbatim. */
export function ogLeadLabel(inputs: OgInputs, checks: OgCheck[]): string {
  const host = hostOf(inputs.url) ?? 'no URL given';
  const findings = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => CHECK_PHRASES[c.id] ?? c.title.toLowerCase())
    .slice(0, 3);
  return findings.length > 0 ? `${host} · ${findings.join(' · ')}` : `${host} · tags look complete`;
}

/** The gated-PDF report for this tool — same ToolReport shape as every
 *  other tool, so downloadPdf / pdfBlob need no change. The tags ride
 *  as lines: the PDF engine wraps them, and the visitor copies the
 *  exact block from the page. */
export function buildOgReport(inputs: OgInputs, checks: OgCheck[], image: OgImageState): ToolReport {
  const host = hostOf(inputs.url) ?? 'the page entered';
  const imageLine =
    image.status === 'loaded'
      ? `${image.width}×${image.height} — ${image.width >= OG_IMAGE_WIDTH && image.height >= OG_IMAGE_HEIGHT ? 'at least 1200×630' : 'smaller than the recommended 1200×630'}`
      : image.status === 'none'
        ? 'No image URL entered'
        : image.status === 'loading'
          ? 'Size was still being checked when this report was made'
          : 'The image address did not return a picture';
  return {
    tool: 'og-preview-generator',
    title: 'Open Graph & Meta Tag Preview',
    subtitle: `For ${host} — what your tags would look like when shared`,
    sections: [
      {
        heading: 'Your tags',
        table: {
          head: ['Tag', 'Value'],
          rows: [
            ['Page URL', inputs.url.trim() || 'Not entered'],
            ['Title', inputs.title.trim() || 'Not entered'],
            ['Description', inputs.description.trim() || 'Not entered'],
            ['Image URL', inputs.imageUrl.trim() || 'Not entered'],
            ['Image size', imageLine],
            ['Twitter card', inputs.twitterCard === 'summary_large_image' ? 'Summary large image' : 'Summary'],
          ],
        },
      },
      {
        heading: 'What the checks found',
        lines: checks.map((c) => {
          const mark = c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good';
          return `${mark} — ${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`;
        }),
      },
      {
        heading: 'The tags to paste',
        lines: buildMetaTags(inputs).split('\n'),
      },
      {
        heading: 'How this was checked',
        lines: [
          'This preview is built from the tags typed into the form — the page does not crawl or fetch the URL, so it cannot confirm the tags actually on the live page. The image size is the one the browser measured from the image address itself.',
          'Google truncates titles at about 60 characters and descriptions at about 155–160; the image recommendation of 1200×630 (1.91:1) is Open Graph’s own.',
        ],
      },
    ],
    scopeNote:
      'This preview shows what your tags would look like — not what is actually on your live page. It cannot see schema, pixels, consent, or whether the tags on the page match the ones typed here. The Deep Test checks the live page for real: tags, schema and social pixels, verified in each platform’s own test tools.',
    ctaLine:
      'Want the live page checked for real? SyncOps Studio Deep Test — syncopsstudio.web.app/services/deep-test',
  };
}
