/**
 * Client-side image compressor — pure logic.
 *
 * The page is privacy-first by design: the visitor's file is read with
 * FileReader and drawn to a canvas in their own browser, and the
 * compressed bytes come from canvas.toBlob. Nothing in this file —
 * and nothing on the page — uploads, fetches, or sends the file
 * anywhere. Every size and dimension shown comes from the real file,
 * measured in the browser; nothing is guessed or simulated.
 *
 * The actual compression (canvas + toBlob) lives in the page, because
 * it needs browser APIs. This module holds everything that can be
 * tested without a browser: size formatting, resize math, format
 * guidance, the plain-words checks, the lead label, and the PDF
 * report — same ToolReport shape as every other tool, so downloadPdf
 * / pdfBlob need no change.
 */

import type { ToolReport } from './report';

export type ImageFormat = 'jpeg' | 'webp' | 'png';

/** The output formats the page offers, in the order shown. */
export const IMAGE_FORMATS: { id: ImageFormat; label: string; note: string }[] = [
  {
    id: 'webp',
    label: 'WebP',
    note: 'Smallest file for the same quality, on every modern browser. Keeps transparency.',
  },
  {
    id: 'jpeg',
    label: 'JPEG',
    note: 'The safe default everywhere. No transparency — clear areas become solid white.',
  },
  {
    id: 'png',
    label: 'PNG',
    note: 'Lossless — every pixel kept exactly. The quality slider does nothing for PNG, and the file stays larger.',
  },
];

/** What a screen can actually show: most screens never display an
 *  image wider than this, so pixels beyond it are bytes nobody sees. */
export const IMAGE_SCREEN_WIDTH = 1920;
/** A PNG over this size is worth a look at WebP/JPEG — lossless
 *  keeps every byte, and a photo has plenty of bytes to give back. */
export const IMAGE_PNG_LARGE_BYTES = 200 * 1024;
/** Savings under this share mean the file was already web-friendly —
 *  say so, instead of inventing a win. */
export const IMAGE_SMALL_SAVING_PCT = 10;
/** The default resize cap and quality the page starts with. */
export const IMAGE_DEFAULT_MAX_WIDTH = 1920;
export const IMAGE_DEFAULT_QUALITY = 0.8;

export interface ImageInfo {
  /** The file name exactly as chosen, e.g. 'hero-photo.png'. */
  name: string;
  /** The browser's type for the file, e.g. 'image/png'. May be empty
   *  for files the browser cannot identify — the page then says so. */
  mime: string;
  width: number;
  height: number;
  /** File size in bytes, measured from the real file. */
  size: number;
  /** Frame count for GIFs, read from the file's own bytes (see
   *  countGifFrames). Undefined for other formats, or when the bytes
   *  could not be read — the tool then says nothing about animation
   *  rather than guessing. */
  frames?: number;
}

export interface CompressedImage {
  width: number;
  height: number;
  /** Compressed size in bytes, measured from the real blob. */
  size: number;
  format: ImageFormat;
  /** The quality the slider was on when compressed — 0 for PNG,
   *  where quality does not apply. */
  quality: number;
}

export interface ImageCheck {
  id: string;
  level: 'error' | 'warning' | 'ok';
  title: string;
  /** What it means, in plain words. */
  meaning: string;
  /** What to fix first — empty when there is nothing to fix. */
  fix: string;
}

/** Human size: 1,234,567 bytes reads as 1.18 MB. Never rounds a
 *  measured size to a round number — the bytes shown are the bytes. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${shown} ${units[unit]}`;
}

/** The share of bytes saved, 0–100, one decimal. Negative (the
 *  result is bigger) is reported as 0 — a bigger file is a failed
 *  compression, never a negative saving dressed up as one. */
export function percentSaved(originalBytes: number, compressedBytes: number): number {
  if (!originalBytes || originalBytes <= 0) return 0;
  const pct = ((originalBytes - compressedBytes) / originalBytes) * 100;
  return Math.max(0, Math.round(pct * 10) / 10);
}

/**
 * Fit a picture inside a max width / max height box, keeping its
 * shape. A missing cap (null) means no limit on that side. Never
 * scales up — a small picture stays small.
 */
export function fitDimensions(
  width: number,
  height: number,
  maxWidth: number | null,
  maxHeight: number | null,
): { width: number; height: number } {
  if (!width || !height) return { width, height };
  const wCap = maxWidth && maxWidth > 0 ? maxWidth / width : Infinity;
  const hCap = maxHeight && maxHeight > 0 ? maxHeight / height : Infinity;
  const scale = Math.min(1, wCap, hCap);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function mimeForFormat(format: ImageFormat): string {
  return format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
}

export function extensionForFormat(format: ImageFormat): string {
  return format;
}

/** The download name: the original name with the output format's
 *  extension, e.g. hero-photo.png → hero-photo.webp. */
export function outputFileName(originalName: string, format: ImageFormat): string {
  const base = originalName.replace(/\.[^.]*$/, '') || 'compressed-image';
  return `${base}.${extensionForFormat(format)}`;
}

/** Count the image frames in a GIF, from the file's own bytes. A GIF
 *  is a 6-byte header, a 7-byte logical screen descriptor, an optional
 *  global colour table, then a run of blocks — image descriptors
 *  (0x2C) are the frames, extensions (0x21) are not. The walk only
 *  skips bytes, never decodes pixels, so it stays cheap on any file
 *  size. Anything malformed returns the frames counted so far (0 when
 *  the header is not a GIF at all); it never throws. */
export function countGifFrames(bytes: Uint8Array): number {
  if (bytes.length < 13) return 0;
  const header = String.fromCharCode(
    bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5],
  );
  if (header !== 'GIF87a' && header !== 'GIF89a') return 0;
  // Logical screen descriptor: width (6–7), height (8–9), packed
  // flags (10), background (11), aspect (12).
  let pos = 13;
  const packed = bytes[10];
  if (packed & 0x80) pos += 3 * (1 << ((packed & 0x07) + 1));
  let frames = 0;
  while (pos < bytes.length) {
    const b = bytes[pos];
    if (b === 0x3b) break; // Trailer — the end of the file.
    if (b === 0x2c) {
      // Image descriptor: 9 bytes after the separator, then an
      // optional local colour table, a LZW code-size byte, and
      // sub-blocks.
      frames += 1;
      if (pos + 10 > bytes.length) break;
      const iPacked = bytes[pos + 9];
      pos += 10;
      if (iPacked & 0x80) pos += 3 * (1 << ((iPacked & 0x07) + 1));
      if (pos >= bytes.length) break;
      pos += 1; // LZW minimum code size.
      pos = skipGifSubBlocks(bytes, pos);
      continue;
    }
    if (b === 0x21) {
      // Extension: introducer + label byte, then sub-blocks.
      pos += 2;
      pos = skipGifSubBlocks(bytes, pos);
      continue;
    }
    break; // Unknown block — stop rather than guess.
  }
  return frames;
}

function skipGifSubBlocks(bytes: Uint8Array, pos: number): number {
  while (pos < bytes.length) {
    const size = bytes[pos];
    if (size === 0) return pos + 1;
    pos += 1 + size;
  }
  return pos;
}

/** A short format word from the file's MIME type, for display and
 *  for the checks — 'PNG', 'JPEG', 'WebP', 'GIF', or 'image' when
 *  the browser could not tell. */
export function formatWord(mime: string): string {
  const m = mime.toLowerCase();
  if (m === 'image/png') return 'PNG';
  if (m === 'image/jpeg') return 'JPEG';
  if (m === 'image/webp') return 'WebP';
  if (m === 'image/gif') return 'GIF';
  if (m === 'image/avif') return 'AVIF';
  if (m === 'image/svg+xml') return 'SVG';
  return 'image';
}

/**
 * The checks, in the order to fix them: warnings first, then the
 * things that are already right. The savings check needs the real
 * compressed result — it is only honest after a compression has run.
 * Every check says what it means and what to fix first.
 */
export function analyseImage(
  original: ImageInfo,
  compressed: CompressedImage | null,
): ImageCheck[] {
  const warnings: ImageCheck[] = [];
  const oks: ImageCheck[] = [];

  if (original.mime === 'image/png' && original.size >= IMAGE_PNG_LARGE_BYTES) {
    warnings.push({
      id: 'png-photo',
      level: 'warning',
      title: 'A large PNG — try WebP or JPEG',
      meaning: `PNG is lossless: it keeps every pixel exactly, so this ${formatBytes(original.size)} file carries bytes a photo does not need. The same picture as WebP or JPEG is usually a fraction of the size — compress once in each format on this page and compare the real numbers.`,
      fix: 'Choose WebP or JPEG above and compress again — the page shows the exact new size.',
    });
  }

  if (original.width > IMAGE_SCREEN_WIDTH) {
    warnings.push({
      id: 'too-wide',
      level: 'warning',
      title: `Wider than screens need (${original.width}px)`,
      meaning: `Most screens show an image at most ${IMAGE_SCREEN_WIDTH}px wide — the extra ${original.width - IMAGE_SCREEN_WIDTH}px are bytes nobody ever sees.`,
      fix: `Set the max width to ${IMAGE_SCREEN_WIDTH} and compress again.`,
    });
  }

  // Animated GIFs: canvas drawImage takes only the first frame, so
  // compressing one silently throws the animation away. The warning
  // fires only when the file's own bytes say it has more than one
  // frame — a still GIF gets no warning.
  if (original.mime === 'image/gif' && (original.frames ?? 0) > 1) {
    warnings.push({
      id: 'animated-gif',
      level: 'warning',
      title: `Animated GIF — the output will be a still image (${original.frames} frames)`,
      meaning: `This GIF has ${original.frames} frames, and the compression draws only the first one — the animation does not survive. The downloaded file will be a still image, whatever format you pick.`,
      fix: 'If the movement matters, keep the original GIF as it is — this tool cannot compress an animation yet.',
    });
  }

  if (compressed) {
    const saved = percentSaved(original.size, compressed.size);
    if (saved < IMAGE_SMALL_SAVING_PCT) {
      warnings.push({
        id: 'already-small',
        level: 'warning',
        title: 'Already small — little left to save',
        meaning: `This compression saved ${saved}% (${formatBytes(original.size)} → ${formatBytes(compressed.size)}). The file was already web-friendly; squeezing it further would only cost quality.`,
        fix: 'Keep this file as it is — or check its dimensions instead of its quality.',
      });
    } else {
      oks.push({
        id: 'saved-well',
        level: 'ok',
        title: `${saved}% smaller — and still the same picture`,
        meaning: `From ${formatBytes(original.size)} to ${formatBytes(compressed.size)} at ${compressed.width}×${compressed.height}. Same image, fewer bytes on every page load.`,
        fix: '',
      });
    }
    if (compressed.format === 'png') {
      oks.push({
        id: 'png-lossless',
        level: 'ok',
        title: 'PNG output is lossless',
        meaning:
          'Every pixel is kept exactly as the original — that is why the file stays larger, and why the quality slider does nothing for PNG.',
        fix: '',
      });
    }
  }

  if (original.size < 100 * 1024 && original.width <= IMAGE_SCREEN_WIDTH && original.mime !== 'image/png') {
    oks.push({
      id: 'already-friendly',
      level: 'ok',
      title: 'Already web-friendly',
      meaning: `At ${formatBytes(original.size)} and ${original.width}×${original.height}, this file is already a sensible size for the web — there is little to gain from squeezing it.`,
      fix: '',
    });
  }

  return [...warnings, ...oks];
}

/** The lead's `domain` label: format · original → compressed · % saved
 *  (before a compression runs: format · original size · not compressed
 *  yet). Follows the pixel-auditor-scan pattern — the brief quotes it
 *  back verbatim. */
export function imageLeadLabel(
  original: ImageInfo,
  compressed: CompressedImage | null,
): string {
  const format = formatWord(original.mime);
  if (!compressed) return `${format} · ${formatBytes(original.size)} · not compressed yet`;
  const saved = percentSaved(original.size, compressed.size);
  return `${format} · ${formatBytes(original.size)} → ${formatBytes(compressed.size)} · ${saved}% saved`;
}

/** The gated-PDF report for this tool — same ToolReport shape as every
 *  other tool, so downloadPdf / pdfBlob need no change. The page-weight
 *  note is a plain statement of what one image costs a page, not a
 *  claim about the visitor's site — this tool never sees their site. */
export function buildImageReport(
  original: ImageInfo,
  compressed: CompressedImage | null,
  checks: ImageCheck[],
  maxWidth: number | null,
  maxHeight: number | null,
  quality: number,
): ToolReport {
  const sourceFormat = formatWord(original.mime);
  const saved = compressed ? percentSaved(original.size, compressed.size) : 0;
  return {
    tool: 'image-compressor',
    title: 'Image Compressor Report',
    subtitle: `For ${original.name} — ${formatBytes(original.size)} compressed in your browser`,
    sections: [
      {
        heading: 'Before and after',
        table: {
          head: ['Measure', 'Before', 'After'],
          rows: [
            ['File size', formatBytes(original.size), compressed ? formatBytes(compressed.size) : 'Not compressed yet'],
            ['Dimensions', `${original.width}×${original.height}`, compressed ? `${compressed.width}×${compressed.height}` : 'Not compressed yet'],
            ['Format', sourceFormat, compressed ? formatWord(mimeForFormat(compressed.format)) : 'Not compressed yet'],
            ['Saved', '—', compressed ? `${saved}%` : 'Not compressed yet'],
          ],
        },
      },
      {
        heading: 'Settings used',
        lines: [
          `Max width: ${maxWidth ? `${maxWidth}px` : 'no limit'} · Max height: ${maxHeight ? `${maxHeight}px` : 'no limit'} · Quality: ${compressed && compressed.format === 'png' ? 'does not apply (PNG is lossless)' : `${Math.round(quality * 100)}%`}`,
          'The quality slider applies to JPEG and WebP only — PNG is lossless, so it ignores quality and keeps every pixel.',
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
        heading: 'What one image costs a page',
        lines: [
          'Images are usually the heaviest thing on a page: every kilobyte of image is a kilobyte every visitor downloads before the page feels fast, and the largest image is often what holds back the Largest Contentful Paint — the loading speed Google measures.',
          'This report covers one image only. A page’s real image weight is the sum of every image on it, plus the tags that load alongside them.',
        ],
      },
      {
        heading: 'How this was checked',
        lines: [
          'The file was read and compressed in your browser only — nothing was sent anywhere, and no server ever saw it. Dimensions and sizes are the ones the browser measured from the real file.',
          'Quality applies to JPEG and WebP only. PNG is lossless: the slider does nothing for it, and the file stays larger.',
        ],
      },
    ],
    scopeNote:
      'This report covers a single image, compressed in your browser. It cannot see your page, how many images it carries, or what they weigh together — and it cannot prove a faster page, only a smaller file. The Deep Test measures the live page for real: every image, every tag, and what actually holds the load back.',
    ctaLine:
      'Want the live page measured for real? SyncOps Studio Deep Test — syncopsstudio.web.app/services/deep-test',
  };
}
