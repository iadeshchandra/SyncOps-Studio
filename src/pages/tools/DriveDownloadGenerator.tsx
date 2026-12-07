import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Loader2, Mail } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import ReportShareButtons from '../../components/ReportShareButtons';
import { copyText, downloadPdf, reportFileStem } from '../../lib/report';
import {
  analyseDrive,
  buildDriveReport,
  driveBulkLeadLabel,
  driveLeadLabel,
  kindWord,
  parseDriveLines,
  shortFileId,
  DRIVE_BULK_MAX,
  DOC_FORMATS,
  SHEET_FORMATS,
  SLIDE_FORMATS,
  type DocFormat,
  type DriveFormats,
  type SheetFormat,
  type SlideFormat,
} from '../../lib/driveDownload';

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays
 *  'drive-download-generator' for analytics). */
const SOURCE = 'drive-download-generator';

export default function DriveDownloadGenerator() {
  useConfigPageMeta('toolDriveDownloadGenerator');

  const [linkText, setLinkText] = useState('');
  const [docFormat, setDocFormat] = useState<DocFormat>('pdf');
  const [sheetFormat, setSheetFormat] = useState<SheetFormat>('xlsx');
  const [slideFormat, setSlideFormat] = useState<SlideFormat>('pdf');
  const [copied, setCopied] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the gate then behaves exactly as normal (PDF downloads,
  // same note) but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [gateState, setGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(SOURCE) ? 'done' : 'idle',
  );
  const [gateNote, setGateNote] = useState(() => (hasLeadThrottle(SOURCE) ? ALREADY_SENT_NOTE : ''));
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);

  const formats: DriveFormats = useMemo(
    () => ({ doc: docFormat, sheet: sheetFormat, slide: slideFormat }),
    [docFormat, sheetFormat, slideFormat],
  );
  const { outputs, capped } = useMemo(() => parseDriveLines(linkText, formats), [linkText, formats]);
  const ready = useMemo(() => outputs.filter((o) => o.primaryUrl !== null), [outputs]);
  const folders = useMemo(() => outputs.filter((o) => o.parsed.kind === 'folder'), [outputs]);
  const noId = useMemo(
    () => outputs.filter((o) => o.parsed.kind === 'unknown' || !o.parsed.fileId),
    [outputs],
  );
  const checks = useMemo(() => analyseDrive(outputs, capped), [outputs, capped]);
  const report = useMemo(() => buildDriveReport(outputs, checks, capped), [outputs, checks, capped]);
  const label = useMemo(
    () => (outputs.length <= 1 ? (outputs[0] ? driveLeadLabel(outputs[0]) : 'No link pasted yet') : driveBulkLeadLabel(outputs)),
    [outputs],
  );

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'drive-download-generator' });
    }
  };

  useEffect(() => {
    if (ready.length > 0 && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: 'drive-download-generator' });
    }
  }, [ready.length]);

  const copyLink = async (key: string, text: string) => {
    await copyText(text);
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    trackEvent('report_exported', { tool: 'drive-download-generator', format: 'link-copy' });
  };

  // The gated PDF — the same capture the Robots & Sitemap Generator
  // uses: an email unlocks the branded PDF, and the lead is saved
  // with the findings in plain words (the pixel-auditor-scan
  // pattern). The generated links themselves are never gated: they
  // copy free above.
  const gatedPdf = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'drive-download-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(ALREADY_SENT_NOTE);
      return;
    }
    // Honeypot tripped, or submitted faster than a person could read
    // the form — same branch, same invisible behaviour.
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped: the normal success behaviour (the PDF is the
      // visitor's either way), but no lead is saved and nothing is
      // posted anywhere — a bot should not learn it was caught.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'drive-download-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this link could not say — no newsletter, no spam.',
      );
      return;
    }
    setGateState('saving');
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: 'drive-download-generator', source: SOURCE });
    if (saved) pingLeadAlert('Drive Download Generator', label, checks.filter((c) => c.level !== 'ok').map((c) => c.title).slice(0, 3).join(' · ') || 'Links built');
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(report);
    trackEvent('report_exported', { tool: 'drive-download-generator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this link could not say — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const summaryBullets = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => `${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`);
  const shareBullets =
    summaryBullets.length > 0
      ? summaryBullets
      : [`${ready.length} direct link${ready.length === 1 ? '' : 's'} ready — copy them free from the page.`];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · drive download
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Turn a Google Drive share link into a direct download</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Paste the share link and get the link that downloads the file — no preview page in
          between. Docs, Sheets and Slides come out as export links instead, in the format
          you pick, and a whole list of links transforms at once.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-amber-200/90">
          This page never fetches, opens or checks anything on Google’s servers — it rewrites the link you paste, in your browser. Nothing you paste leaves this page.
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          A direct link is text, not a promise — whether the file actually downloads still
          depends on how it is shared. The warnings below say what can still go wrong.
        </p>

        {/* ---- Paste the link(s) ---- */}
        <section className="glass mt-10 rounded-lg p-6" aria-label="Paste the links">
          <h2 className="h-display text-lg">1 · Paste the link — or a whole list</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            One link per line, up to {DRIVE_BULK_MAX} — a share link, or a file ID on its own.
            The direct links build themselves as you paste.
          </p>
          <div className="mt-5">
            <label htmlFor="dd-links" className="label-dark block">Google Drive link, or many links — one per line</label>
            <textarea
              id="dd-links"
              className="input-dark mt-1 min-h-32 w-full font-mono"
              placeholder={'https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing'}
              value={linkText}
              onChange={(e) => { markStarted(); setLinkText(e.target.value); }}
            />
            <p className="mt-2 text-sm leading-relaxed text-slate-400" aria-live="polite">
              {outputs.length === 0
                ? 'No links pasted yet.'
                : `${ready.length} direct link${ready.length === 1 ? '' : 's'} ready${folders.length > 0 ? ` · ${folders.length} folder${folders.length === 1 ? '' : 's'} flagged` : ''}${noId.length > 0 ? ` · ${noId.length} line${noId.length === 1 ? '' : 's'} with no file ID` : ''}${capped > 0 ? ` · ${capped} beyond the ${DRIVE_BULK_MAX}-link cap, not included` : ''}.`}
            </p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="dd-doc-format" className="label-dark block">Google Docs export as</label>
              <select
                id="dd-doc-format"
                className="input-dark mt-1 w-full"
                value={docFormat}
                onChange={(e) => { markStarted(); setDocFormat(e.target.value as DocFormat); }}
              >
                {DOC_FORMATS.map((f) => (
                  <option key={f} value={f}>{f.toUpperCase()}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dd-sheet-format" className="label-dark block">Google Sheets export as</label>
              <select
                id="dd-sheet-format"
                className="input-dark mt-1 w-full"
                value={sheetFormat}
                onChange={(e) => { markStarted(); setSheetFormat(e.target.value as SheetFormat); }}
              >
                {SHEET_FORMATS.map((f) => (
                  <option key={f} value={f}>{f.toUpperCase()}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="dd-slide-format" className="label-dark block">Google Slides export as</label>
              <select
                id="dd-slide-format"
                className="input-dark mt-1 w-full"
                value={slideFormat}
                onChange={(e) => { markStarted(); setSlideFormat(e.target.value as SlideFormat); }}
              >
                {SLIDE_FORMATS.map((f) => (
                  <option key={f} value={f}>{f.toUpperCase()}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            The format you pick is the big link for each Doc, Sheet or Slide — every other
            format is listed beside it, so nothing is hidden.
          </p>
        </section>

        {/* ---- Your links ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Your direct links">
          <h2 className="h-display text-lg">2 · Your direct links</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Copy any link straight from here — free, no email needed. A link that is already
            direct is shown as you pasted it, never transformed twice.
          </p>
          {outputs.length === 0 ? (
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Paste a link above and the direct links build themselves.
            </p>
          ) : (
            <ul className="mt-5 space-y-4">
              {outputs.map((o, i) => (
                <li key={`${i}-${o.parsed.raw.slice(0, 12)}`} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        o.error
                          ? 'rounded-full bg-rose-950 px-2 py-0.5 text-xs font-semibold text-rose-300'
                          : o.alreadyDirect
                            ? 'rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300'
                            : 'rounded-full bg-emerald-950 px-2 py-0.5 text-xs font-semibold text-emerald-300'
                      }
                    >
                      {o.error ? 'Fix now' : o.alreadyDirect ? 'Already direct' : kindWord(o.parsed.kind)}
                    </span>
                    <span className="font-mono text-sm font-semibold break-all text-slate-100">
                      {o.parsed.fileId ? `${kindWord(o.parsed.kind)} · ${shortFileId(o.parsed.fileId)}` : o.parsed.raw.slice(0, 60)}
                    </span>
                  </p>
                  {o.error ? (
                    <p className="mt-2 text-sm leading-relaxed text-slate-300">{o.error}</p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">{o.primaryLabel}</p>
                      <p className="mt-1">
                        <a
                          href={o.primaryUrl ?? undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-sm break-all text-cyan-300 hover:text-cyan-200"
                        >
                          {o.primaryUrl}
                        </a>
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copyLink(`primary-${i}`, o.primaryUrl ?? '')}
                          className="btn-primary inline-flex items-center gap-2"
                        >
                          <Copy className="h-4 w-4" /> {copied === `primary-${i}` ? 'Copied' : 'Copy link'}
                        </button>
                        {o.thumbnailUrl && (
                          <button
                            type="button"
                            onClick={() => void copyLink(`thumb-${i}`, o.thumbnailUrl ?? '')}
                            className="btn-ghost inline-flex items-center gap-2"
                          >
                            <Copy className="h-4 w-4" /> {copied === `thumb-${i}` ? 'Copied' : 'Copy thumbnail link'}
                          </button>
                        )}
                      </div>
                      {o.exportUrls.length > 1 && (
                        <div className="mt-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Other export formats</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {o.exportUrls.slice(1).map((e) => (
                              <button
                                key={e.format}
                                type="button"
                                onClick={() => void copyLink(`fmt-${i}-${e.format}`, e.url)}
                                className="btn-ghost inline-flex items-center gap-1.5"
                              >
                                <Copy className="h-3.5 w-3.5" /> {copied === `fmt-${i}-${e.format}` ? 'Copied' : e.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {o.thumbnailUrl && (
                        <p className="mt-3 font-mono text-xs break-all text-slate-500">
                          Thumbnail: {o.thumbnailUrl}
                        </p>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---- Warnings + checklist ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Before you send it">
          <h2 className="h-display text-lg">3 · Before you send it — what can still go wrong</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            The link is built. These three things decide whether anyone can actually open it —
            and this page cannot see any of them, so check them yourself.
          </p>
          <ul className="mt-5 space-y-4">
            <li className="rounded-lg border border-amber-900/60 bg-amber-950/30 p-4">
              <p className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300">Check this first</span>
                <span className="font-semibold text-slate-100">“Anyone with the link” — or nobody gets in</span>
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                The file must be shared “Anyone with the link”, or the download fails for
                everyone else — they get a sign-in page instead of the file, however good
                the link is. A file shared only with named people stays closed to the rest
                of the world.
              </p>
            </li>
            <li className="rounded-lg border border-amber-900/60 bg-amber-950/30 p-4">
              <p className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300">Large files</span>
                <span className="font-semibold text-slate-100">Around 100 MB and larger — a warning page first</span>
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Google cannot finish its virus scan on files around 100 MB and larger, so
                the download opens a warning page first (“Google Drive can’t scan this file
                for viruses”) and the visitor must click Download anyway. The file still
                downloads — it just isn’t one click, and no generator can make it one.
              </p>
            </li>
            <li className="rounded-lg border border-amber-900/60 bg-amber-950/30 p-4">
              <p className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300">Popular files</span>
                <span className="font-semibold text-slate-100">Download quota — a 24–48 hour lock</span>
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                A popular file can hit Google’s download quota and lock for 24–48 hours.
                Google never says what the cap is, and no generator can fix or detect it —
                the only answer is to wait, or share a copy of the file.
              </p>
            </li>
          </ul>

          <h3 className="h-display mt-6 text-base">The sharing checklist — do this before you send a link</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-300">
            <li>
              In Drive, right-click the file → Share → Share → set it to “Anyone with the
              link” (Viewer is enough).
            </li>
            <li>Copy the direct link from this page — not the share link with its preview page.</li>
            <li>
              Open it in a private or incognito window while signed out. If it downloads
              there, it works for everyone.
            </li>
          </ol>
        </section>

        {/* ---- Checks ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Checks">
          <h2 className="h-display text-lg">What to fix first</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            Each check says what it means and what to fix first — in the order to fix them.
          </p>
          <ul className="mt-5 space-y-4">
            {checks.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      c.level === 'error'
                        ? 'rounded-full bg-rose-950 px-2 py-0.5 text-xs font-semibold text-rose-300'
                        : c.level === 'warning'
                          ? 'rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300'
                          : 'rounded-full bg-emerald-950 px-2 py-0.5 text-xs font-semibold text-emerald-300'
                    }
                  >
                    {c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good'}
                  </span>
                  <span className="font-semibold text-slate-100">{c.title}</span>
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{c.meaning}</p>
                {c.fix && (
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-100">Fix first: </span>{c.fix}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* ---- Gated PDF — only once a direct link exists: no result, no email form. ---- */}
        {ready.length > 0 && (
          <section className="glass mt-6 rounded-lg p-6" aria-label="Full report">
            <h3 className="h-display text-lg">The full list, as a PDF</h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
              Every direct link, the sharing checklist, and the warnings — in one branded
              document you can hand to a colleague or keep with the file. It downloads the
              moment you give an email — the email lets the studio follow up once, personally,
              with anything this link could not say.
            </p>
            {/* Honeypot — off-screen, aria-hidden, never stored. */}
            <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
              <label>
                Leave this field empty
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={trap}
                  onChange={(e) => setTrap(e.target.value)}
                />
              </label>
            </div>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <label className="sr-only" htmlFor="dd-email">Email for the full report</label>
              <input
                id="dd-email"
                type="email"
                className="input-dark flex-1"
                placeholder="you@your-store.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void gatedPdf(); }}
              />
              <button
                type="button"
                onClick={() => void gatedPdf()}
                disabled={gateState === 'saving'}
                className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
              >
                {gateState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {gateState === 'done' ? 'Download the PDF again' : 'Get the full PDF report'}
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              We&apos;ll email nothing beyond this report and one personal follow-up — and
              nothing else unless you ask. Reply &apos;stop&apos; to any email and we stop.
            </p>
            {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
            {gateState === 'done' && (
              <ReportShareButtons
                report={report}
                filename={`${reportFileStem('drive-download-generator')}.pdf`}
                summaryBullets={shareBullets}
                shareTitle="Google Drive Direct-Download Report"
                shareText="My Google Drive direct-download links from SyncOps Studio"
              />
            )}
          </section>
        )}

        <div className="glass mt-6 rounded-lg p-6">
          <h2 className="h-display text-lg">What this tool cannot do</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            It never fetches, opens or checks anything on Google’s servers, so it cannot
            confirm the file exists, is shared with “Anyone with the link”, or will actually
            download — only opening the link, signed out, proves that. It cannot see the
            file’s size or type, and it cannot tell you whether a file will hit the virus-scan
            warning or the download quota. Google has changed its link pattern before without
            notice, so a link that worked last year can stop working. The Deep Test checks
            the live file for real: the link opened, the sharing read, and the download proven.
          </p>
        </div>

        <ToolCta servicePath="/services/deep-test" serviceLabel="See Deep Test for AI-Built Apps" />
      </main>
      <Footer />
    </div>
  );
}
