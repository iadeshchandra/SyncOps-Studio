/**
 * QR code generator — pure logic.
 *
 * STATIC QR ONLY, by design: the code this tool makes never changes
 * and never counts scans — a code that changes or counts scans needs
 * a server, and this page has none. The page says so on its face.
 *
 * The matrix comes from the vendored encoder (src/lib/qrcode-vendor.ts,
 * Kazuhiko Arase's qrcode-generator, MIT) with its byte encoding
 * switched to UTF-8, so a link with non-ASCII characters encodes as
 * the UTF-8 bytes a phone expects — the encoder's default masks each
 * character to one byte and would mangle them. Version is automatic
 * (typeNumber 0): the encoder picks the smallest version the link
 * fits, and throws when even version 40 cannot hold it — that throw
 * is the "too long" answer, never a guessed code.
 */

import type { ToolReport } from './report';
import { qrFactory } from './qrcode-vendor';

export type QrErrorLevel = 'L' | 'M' | 'Q' | 'H';

export const QR_ERROR_LEVELS: QrErrorLevel[] = ['L', 'M', 'Q', 'H'];

/** Pixel sizes the PNG downloads at — the picker on the page. */
export const QR_SIZES = [512, 1000, 1500, 2000];
export const QR_DEFAULT_SIZE = 1000;
export const QR_DEFAULT_EC: QrErrorLevel = 'M';
/** Quiet-zone margin in modules — 4 is the QR standard's minimum. */
export const QR_DEFAULT_MARGIN = 4;
export const QR_MARGIN_OPTIONS = [0, 2, 4, 8];
/** Past ~200 characters the code gets dense enough that small prints
 *  stop scanning reliably — the checks say so in plain words. */
export const QR_LONG_URL_CHARS = 200;
/** A code darker than this, against its background, is hard for a
 *  phone camera to read — the WCAG non-text bar, in plain words. */
export const QR_MIN_CONTRAST = 3;

/** Plain-words meaning of each error-correction level, for the picker. */
export const QR_EC_WORDS: Record<QrErrorLevel, string> = {
  L: 'L — fixes about 7% damage; the smallest code',
  M: 'M — fixes about 15% damage; the usual pick',
  Q: 'Q — fixes about 25% damage',
  H: 'H — fixes about 30% damage; the densest code',
};

export interface QrMatrix {
  /** Modules across one side — the code is always square. */
  size: number;
  /** QR version (1–40): size is version * 4 + 17. */
  version: number;
  modules: boolean[][];
}

export interface QrCheck {
  id: string;
  level: 'error' | 'warning' | 'ok';
  title: string;
  /** What it means, in plain words. */
  meaning: string;
  /** What to fix first — empty when there is nothing to fix. */
  fix: string;
}

export interface QrInput {
  url: string;
  sizePx: number;
  ec: QrErrorLevel;
  /** Foreground colour, #rrggbb. */
  fg: string;
  /** Background colour, #rrggbb. */
  bg: string;
  /** Quiet-zone margin, in modules. */
  margin: number;
}

/** A web address, and only a web address — a QR code for a link
 *  that is not a link would scan to nowhere. */
export function isQrUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  return url.protocol === 'http:' || url.protocol === 'https:';
}

/** The host of a valid URL, or '' — the short word the lead label
 *  and the download name use, never the whole address. */
export function hostOfQrUrl(text: string): string {
  try {
    return new URL(text.trim()).hostname;
  } catch {
    return '';
  }
}

/**
 * The module matrix for a link, or null when even the largest QR
 * version cannot hold it. Version is automatic; the encoder picks
 * the smallest version the link fits.
 */
export function makeQrMatrix(text: string, ec: QrErrorLevel): QrMatrix | null {
  // UTF-8 bytes, not the encoder's one-byte-per-character default.
  qrFactory.stringToBytes = qrFactory.stringToBytesFuncs['UTF-8'];
  const qr = qrFactory(0, ec);
  qr.addData(text);
  try {
    qr.make();
  } catch {
    return null;
  }
  const size = qr.getModuleCount();
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c += 1) row.push(qr.isDark(r, c));
    modules.push(row);
  }
  return { size, version: (size - 17) / 4, modules };
}

/** The 7×7 finder pattern, as every scanner expects to see it. */
const FINDER_PATTERN = [
  [1, 1, 1, 1, 1, 1, 1],
  [1, 0, 0, 0, 0, 0, 1],
  [1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1],
  [1, 0, 1, 1, 1, 0, 1],
  [1, 0, 0, 0, 0, 0, 1],
  [1, 1, 1, 1, 1, 1, 1],
];

/** The three finder patterns — top-left, top-right, bottom-left —
 *  all present and shaped right. A matrix without them is not a QR
 *  code a phone would ever read. */
export function hasFinderPatterns(matrix: QrMatrix): boolean {
  const { size, modules } = matrix;
  if (size < 21) return false;
  const at = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        if ((modules[r0 + r][c0 + c] ? 1 : 0) !== FINDER_PATTERN[r][c]) return false;
      }
    }
    return true;
  };
  return at(0, 0) && at(0, size - 7) && at(size - 7, 0);
}

/** How wide a code prints, in centimetres, at a print resolution. */
export function printSizeCm(px: number, dpi = 300): number {
  return (px / dpi) * 2.54;
}

/** The print-size line the page shows beside the size picker. */
export function printSizeLabel(px: number): string {
  return `about ${printSizeCm(px).toFixed(1)} cm across at 300 DPI`;
}

/** '#rrggbb' or '#rgb' to channels — null when it is not a colour. */
export function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) {
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
    };
  }
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function luminanceChannel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Relative luminance, WCAG's 0–1 scale. */
export function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  return (
    0.2126 * luminanceChannel(rgb.r) +
    0.7152 * luminanceChannel(rgb.g) +
    0.0722 * luminanceChannel(rgb.b)
  );
}

/** WCAG contrast ratio between two colours — 21 for black on white,
 *  1 for a colour against itself. Null when either is not a colour. */
export function contrastRatio(fg: string, bg: string): number | null {
  const f = parseHexColor(fg);
  const b = parseHexColor(bg);
  if (!f || !b) return null;
  const l1 = relativeLuminance(f);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The checks, in the order to fix them: errors first, then the
 * things that are already right. Every check says what it means
 * and what to fix first.
 */
export function analyseQr(input: QrInput, matrix: QrMatrix | null): QrCheck[] {
  const errors: QrCheck[] = [];
  const warnings: QrCheck[] = [];
  const oks: QrCheck[] = [];
  const url = input.url.trim();

  if (!url) {
    errors.push({
      id: 'empty-url',
      level: 'error',
      title: 'No link pasted yet',
      meaning: 'There is nothing to turn into a code — paste the web address the code should open.',
      fix: 'Paste the full address, starting with https:// — a UTM link from the UTM Builder works as it is.',
    });
    return errors;
  }

  if (!isQrUrl(url)) {
    errors.push({
      id: 'invalid-url',
      level: 'error',
      title: 'That is not a web address',
      meaning: 'A QR code for a link that is not a link would scan to nowhere — so this page makes nothing from it, rather than a code that fails in someone’s hand.',
      fix: 'Paste the full address, starting with https:// — not a bare word, and not a link from another app.',
    });
    return errors;
  }

  if (!matrix) {
    errors.push({
      id: 'too-long',
      level: 'error',
      title: 'Too long for any QR code',
      meaning: 'Even the largest QR version cannot hold this link — a code that long does not exist, so there is nothing to download.',
      fix: 'Shorten the link first (fewer UTM parameters, or a shorter page address), then try again.',
    });
    return errors;
  }

  if (url.length > QR_LONG_URL_CHARS) {
    warnings.push({
      id: 'long-url',
      level: 'warning',
      title: `A long link — ${url.length} characters`,
      meaning: `At ${url.length} characters the code packs ${matrix.size}×${matrix.size} modules into the same square, so each square is smaller and harder for a phone to read — especially printed small. A UTM link is often long; the QR keeps every parameter, but the code pays for it in density.`,
      fix: 'Test it at the size it will be printed, or shorten the link first — and print it bigger rather than smaller.',
    });
  }

  const ratio = contrastRatio(input.fg, input.bg);
  if (ratio !== null && ratio < QR_MIN_CONTRAST) {
    warnings.push({
      id: 'low-contrast',
      level: 'warning',
      title: `Low contrast — ${ratio.toFixed(1)}:1 between code and background`,
      meaning: 'A phone camera reads a QR code by the difference between dark and light. At this contrast many cameras will struggle, and some will not read the code at all — a code that is hard to read is worse than no code.',
      fix: 'Pick a darker code on a lighter background — dark on white scans best. Light codes on dark backgrounds fail on most phones.',
    });
  }

  if (input.ec === 'L') {
    warnings.push({
      id: 'low-ec',
      level: 'warning',
      title: 'Low error correction — L',
      meaning: 'L fixes only about 7% damage. A smudge, a crease, or a coffee ring on a printed code can kill it — and a code that fails in print fails in front of a customer.',
      fix: 'Use M or higher for anything printed — M is the usual pick, and it costs almost nothing in size.',
    });
  }

  if (input.margin < 4) {
    warnings.push({
      id: 'no-quiet-zone',
      level: 'warning',
      title: `Almost no quiet zone — ${input.margin} module${input.margin === 1 ? '' : 's'}`,
      meaning: 'Scanners need a clear border around the code to find where it starts. Below 4 modules — the QR standard’s minimum — many phones will not lock onto the code at all.',
      fix: 'Keep the quiet zone at 4 modules. It costs a little space and saves the scan.',
    });
  }

  oks.push({
    id: 'ready',
    level: 'ok',
    title: `Ready — version ${matrix.version}, ${matrix.size}×${matrix.size} modules`,
    meaning: `The code opens ${hostOfQrUrl(url) || 'your link'} and prints ${printSizeLabel(input.sizePx)}. It is a static code: it never changes, and it never counts scans.`,
    fix: '',
  });

  oks.push({
    id: 'static-untracked',
    level: 'ok',
    title: 'Static and untracked — nothing to expire',
    meaning: 'This code points straight at your link, with no redirect in between and no server counting anything. It works as long as the link does — there is nothing to renew, and nobody to pay.',
    fix: '',
  });

  return [...errors, ...warnings, ...oks];
}

/** The lead's `domain` label: host · size · error-correction level. */
export function qrLeadLabel(url: string, sizePx: number, ec: QrErrorLevel): string {
  const host = hostOfQrUrl(url);
  return `${host || 'no address yet'} · ${sizePx} px · EC ${ec}`;
}

/** The gated-PDF report for this tool — same ToolReport shape as
 *  every other tool, so downloadPdf / pdfBlob need no change. The
 *  QR image rides in the report's optional image slot, drawn from
 *  the same canvas the page shows. */
export function buildQrReport(
  input: QrInput,
  matrix: QrMatrix | null,
  checks: QrCheck[],
  qrDataUrl: string | null,
): ToolReport {
  const host = hostOfQrUrl(input.url);
  return {
    tool: 'qr-generator',
    title: 'QR Code Report',
    subtitle: `For ${host || 'your link'} — a static QR code, ${input.sizePx} px, error correction ${input.ec}`,
    image:
      qrDataUrl !== null
        ? { dataUrl: qrDataUrl, widthMm: 55, heightMm: 55 }
        : undefined,
    sections: [
      {
        heading: 'Your QR code',
        table: {
          head: ['Setting', 'Value'],
          rows: [
            ['Link', input.url.trim()],
            ['Size', `${input.sizePx} px — prints ${printSizeLabel(input.sizePx)}`],
            ['Error correction', `${input.ec} — ${QR_EC_WORDS[input.ec]}`],
            ['Quiet zone', `${input.margin} modules${input.margin >= 4 ? ' — the standard minimum' : ' — below the standard minimum'}`],
            ['Colours', `${input.fg} on ${input.bg}`],
            [
              'Code',
              matrix
                ? `Version ${matrix.version} · ${matrix.size}×${matrix.size} modules`
                : 'Too long for any QR code',
            ],
          ],
        },
      },
      {
        heading: 'Print guidance',
        lines: [
          `Print it at ${input.sizePx} px and it comes out ${printSizeLabel(input.sizePx)} — print it bigger rather than smaller when in doubt.`,
          'Point your phone camera at it — it should open the link. If it doesn’t open at arm’s length, print it bigger.',
          'Print it dark on light, on matt paper when you can — gloss and glare are what kill a printed code.',
        ],
      },
      {
        heading: 'What the checks found',
        lines: checks.map((c) => {
          const mark = c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good';
          return `${mark} — ${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`;
        }),
      },
      {
        heading: 'How this was checked',
        lines: [
          'This code was built entirely in your browser from the link you pasted — no server, no redirect, no counting. It never changes, and it never tracks scans: a code that changes or counts scans needs a server, and this page has none.',
          'The checks above are the page’s own reading of the link, the colours and the settings — only pointing a phone camera at the printed code proves it scans.',
          'A UTM link keeps every parameter inside the code — the QR is only the carrier. Whether GA4 actually records the visit is a different question, and it is the one the Deep Test answers.',
        ],
      },
    ],
    scopeNote:
      'This report makes a static QR code — it never changes and never tracks scans. It cannot confirm the code scans at the printed size, on the paper you print it on, or in the light where it will hang. Only pointing a phone camera at the print proves that.',
    ctaLine:
      'This QR points to a UTM-tagged landing page — is GA4 actually recording it? SyncOps Studio Deep Test — syncopsstudio.web.app/services/deep-test',
  };
}
