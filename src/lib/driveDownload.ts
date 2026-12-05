/**
 * Google Drive direct-download generator — pure logic.
 *
 * PURE STRING TRANSFORM, by design: nothing in this file fetches a
 * URL, opens Google Drive, or claims to have seen a live file.
 * Whether the file exists, is shared with "Anyone with the link",
 * or will actually download is something only opening the link can
 * say, and the page says so. Every output below is built by
 * rewriting the text the visitor pasted — a share link in, a direct
 * link out — with the file's sharing key (`resourcekey`) and, for
 * Sheets, the tab (`gid`) carried over when the pasted link has one.
 *
 * The transforms follow Google's current link pattern (Labnol's
 * direct-links guide, read 2026-12-05): a Drive file share link
 * becomes `drive.google.com/uc?export=download&id=…`, Docs/Sheets/
 * Slides become their `/export` form. Google has changed this
 * pattern before without notice, so the templates live in one place
 * here — one string each — if the pattern ever moves again.
 */

import type { ToolReport } from './report';

/** Bulk cap: the strongest incumbent (U2L) caps bulk at 200 links —
 *  this first version matches it and says so on the page. */
export const DRIVE_BULK_MAX = 200;
/** Rows the gated PDF carries before it says how many more there are. */
export const DRIVE_REPORT_MAX_ROWS = 50;

export type DriveLinkKind = 'file' | 'doc' | 'sheet' | 'slide' | 'folder' | 'unknown';

export type DocFormat = 'pdf' | 'docx' | 'txt' | 'md';
export type SheetFormat = 'xlsx' | 'csv' | 'pdf';
export type SlideFormat = 'pdf' | 'pptx';

export const DOC_FORMATS: DocFormat[] = ['pdf', 'docx', 'txt', 'md'];
export const SHEET_FORMATS: SheetFormat[] = ['xlsx', 'csv', 'pdf'];
export const SLIDE_FORMATS: SlideFormat[] = ['pdf', 'pptx'];

export interface DriveFormats {
  doc: DocFormat;
  sheet: SheetFormat;
  slide: SlideFormat;
}

export interface DriveParsed {
  kind: DriveLinkKind;
  /** The file ID, or null when the pasted text carries none. */
  fileId: string | null;
  /** The sharing key, when the pasted link carries one — without it a
   *  shared file can refuse the download to people who never opened it. */
  resourcekey: string | null;
  /** The Sheets tab, digits only, when the pasted link carries one. */
  gid: string | null;
  /** The pasted line, trimmed — the raw material, never rewritten. */
  raw: string;
}

export interface DriveExportLink {
  format: string;
  label: string;
  url: string;
}

export interface DriveOutput {
  parsed: DriveParsed;
  /** The link to show big: the direct download for a file, the chosen
   *  export for a Doc/Sheet/Slide — or the pasted link itself when it
   *  already is a direct/export link. Null when nothing could be made. */
  primaryUrl: string | null;
  /** What the primary link is, in plain words. */
  primaryLabel: string;
  /** Every export format for a Doc/Sheet/Slide (the chosen one first). */
  exportUrls: DriveExportLink[];
  /** The thumbnail/preview image link, for files only. */
  thumbnailUrl: string | null;
  /** The pasted link already was a direct-download or export link —
   *  shown as-is, never double-transformed. */
  alreadyDirect: boolean;
  /** Plain-words reason when nothing could be made — never a guessed link. */
  error: string | null;
}

export interface DriveCheck {
  id: string;
  level: 'error' | 'warning' | 'ok';
  title: string;
  /** What it means, in plain words. */
  meaning: string;
  /** What to fix first — empty when there is nothing to fix. */
  fix: string;
}

/** A file ID is base64url characters; share links carry 25–44 of
 *  them. A bare pasted ID must be that shape — anything else is not
 *  an ID, it is text, and guessing a link from it would be a lie. */
const ID_RE = /^[A-Za-z0-9_-]{25,44}$/;
/** An ID pulled out of a /d/ path segment — the position is
 *  authoritative, so any non-empty base64url run counts. */
const PATH_ID_RE = /^[A-Za-z0-9_-]+$/;

/** The word for a kind, as the visitor sees it. */
export function kindWord(kind: DriveLinkKind): string {
  if (kind === 'file') return 'Drive file';
  if (kind === 'doc') return 'Google Doc';
  if (kind === 'sheet') return 'Google Sheet';
  if (kind === 'slide') return 'Google Slides';
  if (kind === 'folder') return 'Drive folder';
  return 'Not a Drive link';
}

/** First 8 characters of a file ID plus an ellipsis — the most of an
 *  ID this tool ever prints in a lead label or a brief. The full ID
 *  only ever appears inside the generated links themselves. */
export function shortFileId(fileId: string): string {
  return `${fileId.slice(0, 8)}…`;
}

/**
 * Read one pasted line: what kind of Drive thing it is, its file ID,
 * and the resourcekey / gid to carry over. A line that is not a Drive
 * link, or carries no ID, comes back kind 'unknown' with a null ID —
 * the caller flags it, never invents a link for it.
 */
export function parseDriveLink(rawLine: string): DriveParsed {
  const raw = rawLine.trim();
  const none: DriveParsed = { kind: 'unknown', fileId: null, resourcekey: null, gid: null, raw };
  if (!raw) return none;

  // A bare file ID, pasted on its own — a Drive file, nothing else
  // can be told from it.
  if (ID_RE.test(raw)) {
    return { kind: 'file', fileId: raw, resourcekey: null, gid: null, raw };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return none;
  }
  const host = url.hostname;
  if (host !== 'drive.google.com' && host !== 'docs.google.com' && host !== 'drive.usercontent.google.com') {
    return none;
  }

  const resourcekey = url.searchParams.get('resourcekey');
  const gidRaw = url.searchParams.get('gid');
  const gid = gidRaw !== null && /^\d+$/.test(gidRaw) ? gidRaw : null;

  const parts = url.pathname.split('/').filter((p) => p.length > 0);
  // /drive/folders/<id> — a folder, flagged, never transformed.
  if (parts[0] === 'drive' && parts[1] === 'folders' && parts[2] && PATH_ID_RE.test(parts[2])) {
    return { kind: 'folder', fileId: parts[2], resourcekey, gid, raw };
  }
  // /file/d/<id>, /document/d/<id>, /spreadsheets/d/<id>,
  // /presentation/d/<id> — the share-link shape for each kind.
  const dAt = parts.indexOf('d');
  if (dAt >= 0 && parts[dAt + 1] && PATH_ID_RE.test(parts[dAt + 1])) {
    const fileId = parts[dAt + 1];
    if (parts[0] === 'file') return { kind: 'file', fileId, resourcekey, gid, raw };
    if (parts[0] === 'document') return { kind: 'doc', fileId, resourcekey, gid, raw };
    if (parts[0] === 'spreadsheets') return { kind: 'sheet', fileId, resourcekey, gid, raw };
    if (parts[0] === 'presentation') return { kind: 'slide', fileId, resourcekey, gid, raw };
  }
  // Older shapes that still carry the ID in the query:
  // drive.google.com/open?id=<id>, /uc?id=<id>, /thumbnail?id=<id>,
  // drive.usercontent.google.com/download?id=<id>.
  const qid = url.searchParams.get('id');
  if (qid && PATH_ID_RE.test(qid)) {
    return { kind: 'file', fileId: qid, resourcekey, gid, raw };
  }
  return none;
}

/** Append query parameters to a URL that may or may not already
 *  carry a query string. */
function withParams(base: string, params: [string, string][]): string {
  if (params.length === 0) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

/** The sharing key, as query parameters to carry onto a generated
 *  link — empty when the pasted link had none. */
function keyParams(parsed: DriveParsed): [string, string][] {
  return parsed.resourcekey ? [['resourcekey', parsed.resourcekey]] : [];
}

/** Is the pasted link already a direct-download or export link? An
 *  /export address for a Doc/Sheet/Slide, a /uc download address, or
 *  Google's own download host — all shown as-is, never transformed
 *  a second time. */
export function isAlreadyDirect(parsed: DriveParsed): boolean {
  const raw = parsed.raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hostname === 'drive.usercontent.google.com' && url.pathname.startsWith('/download')) return true;
  if (url.hostname === 'drive.google.com' && url.pathname === '/uc') return true;
  const parts = url.pathname.split('/').filter((p) => p.length > 0);
  return parts.includes('export');
}

function docExportUrl(fileId: string, format: DocFormat, parsed: DriveParsed): string {
  return withParams(`https://docs.google.com/document/d/${fileId}/export?format=${format}`, keyParams(parsed));
}

function sheetExportUrl(fileId: string, format: SheetFormat, parsed: DriveParsed): string {
  const params: [string, string][] = [];
  if (parsed.gid) params.push(['gid', parsed.gid]);
  params.push(...keyParams(parsed));
  return withParams(`https://docs.google.com/spreadsheets/d/${fileId}/export?format=${format}`, params);
}

function slideExportUrl(fileId: string, format: SlideFormat, parsed: DriveParsed): string {
  return withParams(`https://docs.google.com/presentation/d/${fileId}/export/${format}`, keyParams(parsed));
}

/**
 * The generated links for one parsed line. A folder or a line with
 * no ID gets an error and no link — never a guessed one. The chosen
 * export format rides as the primary link for Docs/Sheets/Slides;
 * every format is listed, so the visitor picks from real links.
 */
export function buildDriveOutput(parsed: DriveParsed, formats: DriveFormats): DriveOutput {
  const alreadyDirect = isAlreadyDirect(parsed);
  if (parsed.kind === 'folder') {
    return {
      parsed,
      primaryUrl: null,
      primaryLabel: '',
      exportUrls: [],
      thumbnailUrl: null,
      alreadyDirect: false,
      error: 'Folders don’t work with direct links — a shared folder can’t be downloaded with one link. Open the folder, pick the file inside, and paste that file’s share link instead.',
    };
  }
  if (parsed.kind === 'unknown' || !parsed.fileId) {
    return {
      parsed,
      primaryUrl: null,
      primaryLabel: '',
      exportUrls: [],
      thumbnailUrl: null,
      alreadyDirect: false,
      error: 'No file ID found in this line — it isn’t a Google Drive share link, so there is nothing to rewrite. Paste the full share link from Drive (Share → Copy link), or the file ID on its own.',
    };
  }

  const fileId = parsed.fileId;
  if (parsed.kind === 'file') {
    const direct = withParams(
      `https://drive.google.com/uc?export=download&id=${fileId}`,
      keyParams(parsed),
    );
    return {
      parsed,
      primaryUrl: alreadyDirect ? parsed.raw : direct,
      primaryLabel: alreadyDirect
        ? 'Already a direct download link — shown as you pasted it'
        : 'Direct download link',
      exportUrls: [],
      thumbnailUrl: `https://drive.google.com/thumbnail?id=${fileId}&sz=w1000`,
      alreadyDirect,
      error: null,
    };
  }

  // Docs / Sheets / Slides: every export format, the chosen one first.
  const formatsForKind: string[] =
    parsed.kind === 'doc' ? DOC_FORMATS : parsed.kind === 'sheet' ? SHEET_FORMATS : SLIDE_FORMATS;
  const chosen = parsed.kind === 'doc' ? formats.doc : parsed.kind === 'sheet' ? formats.sheet : formats.slide;
  const ordered = [chosen, ...formatsForKind.filter((f) => f !== chosen)];
  const exportUrls: DriveExportLink[] = ordered.map((format) => ({
    format,
    label: `${format.toUpperCase()} export`,
    url:
      parsed.kind === 'doc'
        ? docExportUrl(fileId, format as DocFormat, parsed)
        : parsed.kind === 'sheet'
          ? sheetExportUrl(fileId, format as SheetFormat, parsed)
          : slideExportUrl(fileId, format as SlideFormat, parsed),
  }));
  const kindName = parsed.kind === 'doc' ? 'document' : parsed.kind === 'sheet' ? 'spreadsheet' : 'presentation';
  return {
    parsed,
    primaryUrl: alreadyDirect ? parsed.raw : exportUrls[0].url,
    primaryLabel: alreadyDirect
      ? `Already an export link — shown as you pasted it`
      : `${chosen.toUpperCase()} export for this ${kindName}`,
    exportUrls,
    thumbnailUrl: null,
    alreadyDirect,
    error: null,
  };
}

/**
 * Split pasted text into lines and build the output for each — the
 * first DRIVE_BULK_MAX lines only. Blank lines are ignored, not
 * counted as mistakes — an empty line is spacing, not a link.
 */
export function parseDriveLines(text: string, formats: DriveFormats): { outputs: DriveOutput[]; capped: number } {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const capped = Math.max(0, lines.length - DRIVE_BULK_MAX);
  const outputs = lines.slice(0, DRIVE_BULK_MAX).map((line) => buildDriveOutput(parseDriveLink(line), formats));
  return { outputs, capped };
}

/**
 * The checks, in the order to fix them: errors first, then the
 * things that are already right. Every check says what it means
 * and what to fix first.
 */
export function analyseDrive(outputs: DriveOutput[], capped: number): DriveCheck[] {
  const errors: DriveCheck[] = [];
  const oks: DriveCheck[] = [];

  const ready = outputs.filter((o) => o.primaryUrl !== null);
  const folders = outputs.filter((o) => o.parsed.kind === 'folder');
  const noId = outputs.filter((o) => o.parsed.kind === 'unknown' || !o.parsed.fileId);
  const already = outputs.filter((o) => o.alreadyDirect);
  const withKey = outputs.filter((o) => o.parsed.resourcekey !== null);

  if (outputs.length === 0) {
    errors.push({
      id: 'empty-list',
      level: 'error',
      title: 'No link pasted yet',
      meaning: 'There is nothing to rewrite — paste a Google Drive share link, or a file ID on its own, and the direct link builds itself.',
      fix: 'In Drive, right-click the file → Share → Copy link, and paste it here.',
    });
    return errors;
  }

  if (noId.length > 0) {
    errors.push({
      id: 'no-file-id',
      level: 'error',
      title: `${noId.length} line${noId.length === 1 ? '' : 's'} had no file ID`,
      meaning: `These lines aren’t Google Drive share links, so there is nothing to rewrite — the page never guesses a link: ${noId.slice(0, 2).map((o) => o.parsed.raw.slice(0, 40)).join(', ')}${noId.length > 2 ? `, and ${noId.length - 2} more` : ''}.`,
      fix: 'Paste the full share link from Drive (Share → Copy link), or the file ID on its own.',
    });
  }

  if (folders.length > 0) {
    errors.push({
      id: 'folder-links',
      level: 'error',
      title: `${folders.length} folder link${folders.length === 1 ? '' : 's'} — folders don’t work`,
      meaning: 'A shared folder can’t be downloaded with one direct link — Google only hands out direct links for files, not folders.',
      fix: 'Open the folder, pick the file inside, and paste that file’s share link instead.',
    });
  }

  if (capped > 0) {
    errors.push({
      id: 'over-cap',
      level: 'error',
      title: `List capped at ${DRIVE_BULK_MAX} links`,
      meaning: `You pasted ${outputs.length + capped} links; this first version transforms the first ${DRIVE_BULK_MAX}, and the other ${capped} are not in the results.`,
      fix: `Split the list into batches of ${DRIVE_BULK_MAX} and run one batch at a time.`,
    });
  }

  if (ready.length > 0) {
    oks.push({
      id: 'links-ready',
      level: 'ok',
      title: `${ready.length} direct link${ready.length === 1 ? '' : 's'} ready`,
      meaning: `The link${ready.length === 1 ? ' is' : 's are'} built and free to copy — but a link is only text. Whether the file actually downloads still depends on how it is shared; the warnings on this page say what can still go wrong.`,
      fix: '',
    });
  }

  if (already.length > 0) {
    oks.push({
      id: 'already-direct',
      level: 'ok',
      title: `${already.length} link${already.length === 1 ? ' was' : 's were'} already direct`,
      meaning: 'These were already direct-download or export links, so they are shown exactly as pasted — transforming them again would only break them.',
      fix: '',
    });
  }

  if (withKey.length > 0) {
    oks.push({
      id: 'resourcekey-carried',
      level: 'ok',
      title: `Sharing key carried over on ${withKey.length} link${withKey.length === 1 ? '' : 's'}`,
      meaning: 'The pasted link carried a resourcekey — the sharing key Google needs before it hands the file to someone who never opened it — and it is carried onto the direct link. Without it, the download can refuse strangers.',
      fix: '',
    });
  }

  return [...errors, ...oks];
}

/**
 * The lead's `domain` label for one link: kind · first 8 of the ID
 * · format. The full ID never appears here — it only ever appears
 * inside the generated links themselves.
 */
export function driveLeadLabel(output: DriveOutput): string {
  const p = output.parsed;
  if (p.kind === 'unknown' || !p.fileId) return 'No file ID found · pasted text had no Drive link';
  const short = shortFileId(p.fileId);
  if (p.kind === 'folder') return `Drive folder · ${short} · folders don’t work`;
  if (p.kind === 'file') return `Drive file · ${short} · direct download`;
  const format = output.exportUrls[0]?.format ?? '';
  if (p.kind === 'doc') return `Google Doc · ${short} · ${format.toUpperCase()} export`;
  if (p.kind === 'sheet') return `Google Sheet · ${short} · ${format.toUpperCase()} export`;
  return `Google Slides · ${short} · ${format.toUpperCase()} export`;
}

/** The lead's `domain` label for a pasted list: counts only, no IDs. */
export function driveBulkLeadLabel(outputs: DriveOutput[]): string {
  const ready = outputs.filter((o) => o.primaryUrl !== null).length;
  const folders = outputs.filter((o) => o.parsed.kind === 'folder').length;
  const noId = outputs.filter((o) => o.parsed.kind === 'unknown' || !o.parsed.fileId).length;
  const parts = [`Bulk · ${ready} link${ready === 1 ? '' : 's'} ready`];
  if (folders > 0) parts.push(`${folders} folder${folders === 1 ? '' : 's'} flagged`);
  if (noId > 0) parts.push(`${noId} line${noId === 1 ? '' : 's'} had no file ID`);
  return parts.join(' · ');
}

/** The gated-PDF report for this tool — same ToolReport shape as
 *  every other tool, so downloadPdf / pdfBlob need no change. The
 *  links table carries the first 50 rows plus an honest count of the
 *  rest; the full list copies free from the page. */
export function buildDriveReport(
  outputs: DriveOutput[],
  checks: DriveCheck[],
  capped: number,
): ToolReport {
  const ready = outputs.filter((o) => o.primaryUrl !== null);
  const shown = ready.slice(0, DRIVE_REPORT_MAX_ROWS);
  const subtitle =
    outputs.length === 1
      ? `For ${driveLeadLabel(outputs[0])}`
      : `${outputs.length} links pasted · ${ready.length} direct link${ready.length === 1 ? '' : 's'} ready`;
  return {
    tool: 'drive-download-generator',
    title: 'Google Drive Direct-Download Report',
    subtitle,
    sections: [
      {
        heading: 'Your direct links',
        table: {
          head: ['Link', 'Direct download / export'],
          rows:
            shown.length > 0
              ? shown.map((o) => [
                  `${kindWord(o.parsed.kind)} · ${o.parsed.fileId ? shortFileId(o.parsed.fileId) : o.parsed.raw.slice(0, 30)}`,
                  o.primaryUrl ?? '',
                ])
              : [['No link', 'Nothing to show yet — paste a Google Drive share link and the direct link builds itself.']],
        },
      },
      ...(shown.length < ready.length
        ? [
            {
              heading: 'The rest of the list',
              lines: [
                `…and ${ready.length - shown.length} more link${ready.length - shown.length === 1 ? '' : 's'} — the full list copies free from the page.`,
              ],
            },
          ]
        : []),
      {
        heading: 'The sharing checklist — do this before you send a link',
        lines: [
          '1. In Drive, right-click the file → Share → Share → set it to “Anyone with the link” (Viewer is enough). A file shared only with named people asks everyone else to sign in.',
          '2. Copy the direct link from this page — not the share link with its preview page.',
          '3. Open it in a private or incognito window while signed out. If it downloads there, it works for everyone.',
        ],
      },
      {
        heading: 'Before you send it — what can still go wrong',
        lines: [
          'Anyone with the link: the file must be shared “Anyone with the link” or the download fails for everyone else — they get a sign-in page instead of the file.',
          'Around 100 MB and larger: Google cannot finish its virus scan, so the download opens a warning page first (“Google Drive can’t scan this file for viruses”) and the visitor must click Download anyway. The file still downloads — it just isn’t one click, and no generator can make it one.',
          'Download quota: a popular file can hit Google’s download quota and lock for 24–48 hours. Google never says what the cap is, and no generator can fix or detect it — the only answer is to wait, or share a copy.',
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
          'This file was built by rewriting the link text you pasted — the page never fetched, opened or checked anything on Google’s servers, so it cannot confirm the file exists, is shared with “Anyone with the link”, or will actually download. Open the link in a private window, signed out, to prove it.',
          'Folders were flagged, not transformed — a folder has no direct download link. Lines with no file ID were left out, never guessed.',
          capped > 0
            ? `The list was capped at ${DRIVE_BULK_MAX} links; ${capped} more were not transformed.`
            : `Bulk mode takes up to ${DRIVE_BULK_MAX} links, one per line.`,
        ],
      },
    ],
    scopeNote:
      'This report rewrites link text only — it never opened Google Drive, so it cannot confirm any file exists, is shared the right way, or will download. Google has changed its link pattern before without notice, so a link that worked last year can stop working. The Deep Test checks the live file for real: the link opened, the sharing read, and the download proven.',
    ctaLine:
      'Want the file checked for real — link opened, sharing read, download proven? SyncOps Studio Deep Test — syncopsstudio.web.app/services/deep-test',
  };
}
