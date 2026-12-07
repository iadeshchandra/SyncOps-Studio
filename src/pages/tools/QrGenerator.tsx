import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, Loader2, Mail } from 'lucide-react';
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
  analyseQr,
  buildQrReport,
  contrastRatio,
  hostOfQrUrl,
  isQrUrl,
  makeQrMatrix,
  printSizeLabel,
  qrLeadLabel,
  QR_DEFAULT_EC,
  QR_DEFAULT_MARGIN,
  QR_DEFAULT_SIZE,
  QR_EC_WORDS,
  QR_ERROR_LEVELS,
  QR_MARGIN_OPTIONS,
  QR_SIZES,
  type QrErrorLevel,
  type QrMatrix,
} from '../../lib/qrGenerator';

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays
 *  'qr-generator' for analytics). */
const SOURCE = 'qr-generator';

/**
 * The QR as a PNG data URL, drawn from the matrix on a canvas — the
 * same drawing the preview shows and the download saves. The half
 * pixel of overlap keeps neighbouring squares from showing a hairline
 * gap where the canvas anti-aliases their edges.
 */
function drawQrDataUrl(matrix: QrMatrix, sizePx: number, margin: number, fg: string, bg: string): string {
  const total = matrix.size + margin * 2;
  const cell = sizePx / total;
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, sizePx, sizePx);
  ctx.fillStyle = fg;
  for (let r = 0; r < matrix.size; r += 1) {
    for (let c = 0; c < matrix.size; c += 1) {
      if (matrix.modules[r][c]) {
        ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell + 0.6, cell + 0.6);
      }
    }
  }
  return canvas.toDataURL('image/png');
}

export default function QrGenerator() {
  useConfigPageMeta('toolQrGenerator');

  // The UTM Builder can send a finished link straight here (?url=…),
  // so a visitor never has to copy it twice.
  const [url, setUrl] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('url') ?? '';
    } catch {
      return '';
    }
  });
  const [sizePx, setSizePx] = useState<number>(QR_DEFAULT_SIZE);
  const [ec, setEc] = useState<QrErrorLevel>(QR_DEFAULT_EC);
  const [margin, setMargin] = useState<number>(QR_DEFAULT_MARGIN);
  const [fg, setFg] = useState('#0f172a');
  const [bg, setBg] = useState('#ffffff');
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

  const valid = useMemo(() => isQrUrl(url), [url]);
  const matrix = useMemo(() => (valid ? makeQrMatrix(url.trim(), ec) : null), [url, valid, ec]);
  const qrDataUrl = useMemo(
    () => (matrix ? drawQrDataUrl(matrix, sizePx, margin, fg, bg) : null),
    [matrix, sizePx, margin, fg, bg],
  );
  const checks = useMemo(
    () => analyseQr({ url, sizePx, ec, fg, bg, margin }, matrix),
    [url, sizePx, ec, fg, bg, margin, matrix],
  );
  const report = useMemo(
    () => buildQrReport({ url, sizePx, ec, fg, bg, margin }, matrix, checks, qrDataUrl),
    [url, sizePx, ec, fg, bg, margin, matrix, checks, qrDataUrl],
  );
  const label = useMemo(() => qrLeadLabel(url, sizePx, ec), [url, sizePx, ec]);
  const ratio = useMemo(() => contrastRatio(fg, bg), [fg, bg]);
  const host = useMemo(() => hostOfQrUrl(url), [url]);

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'qr-generator' });
    }
  };

  useEffect(() => {
    if (matrix && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: 'qr-generator' });
    }
  }, [matrix]);

  const copyLink = async (key: string, text: string) => {
    await copyText(text);
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    trackEvent('report_exported', { tool: 'qr-generator', format: 'link-copy' });
  };

  const downloadPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `syncops-qr-${host || 'code'}.png`;
    a.click();
    trackEvent('report_exported', { tool: 'qr-generator', format: 'png' });
  };

  // The gated PDF — the same capture the Drive Download Generator
  // uses: an email unlocks the branded PDF, and the lead is saved
  // with the findings in plain words (the pixel-auditor-scan
  // pattern). The QR image itself is never gated: it downloads free
  // above.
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
      trackEvent('report_exported', { tool: 'qr-generator', format: 'pdf' });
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
      trackEvent('report_exported', { tool: 'qr-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this code could not say — no newsletter, no spam.',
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
    if (saved) trackEvent('lead_captured', { tool: 'qr-generator', source: SOURCE });
    if (saved) pingLeadAlert('QR Code Generator', label, checks.filter((c) => c.level !== 'ok').map((c) => c.title).slice(0, 3).join(' · ') || 'QR code ready');
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(report);
    trackEvent('report_exported', { tool: 'qr-generator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this code could not say — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const summaryBullets = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => `${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`);
  const shareBullets =
    summaryBullets.length > 0
      ? summaryBullets
      : [`QR code for ${host || 'your link'} — ${sizePx} px, error correction ${ec}, static and untracked.`];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · qr code
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Turn a link into a QR code that never changes</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Paste the link and download the code — sized for print, with the plain-words checks
          that say whether it will actually scan. No account, no redirect in between, nothing
          uploaded: the code is drawn in your browser.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-amber-200/90">
          This QR never changes and never tracks scans — a code that changes or counts scans
          needs a server, and this page has none.
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          Built a UTM link? Paste it here — the QR keeps the exact link, UTM parameters
          included. No UTM link yet?{' '}
          <Link to="/tools/utm-builder" className="text-cyan-300 hover:text-cyan-200">
            Build one in the UTM Builder
          </Link>{' '}
          first, then bring it back here.
        </p>

        {/* ---- Paste the link + settings ---- */}
        <section className="glass mt-10 rounded-lg p-6" aria-label="Paste the link">
          <h2 className="h-display text-lg">1 · Paste the link</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            The address the code should open — a plain link, or a UTM-tagged one from the
            UTM Builder. The code builds itself as you paste.
          </p>
          <div className="mt-5">
            <label htmlFor="qr-url" className="label-dark block">Web address for the QR code</label>
            <input
              id="qr-url"
              type="url"
              className="input-dark mt-1 w-full font-mono"
              placeholder="https://your-store.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=spring_sale"
              value={url}
              onChange={(e) => { markStarted(); setUrl(e.target.value); }}
            />
            <p className="mt-2 text-sm leading-relaxed text-slate-400" aria-live="polite">
              {matrix
                ? `Code ready — version ${matrix.version}, ${matrix.size}×${matrix.size} modules.`
                : valid
                  ? 'Too long for any QR code — shorten the link first.'
                  : url.trim()
                    ? 'That is not a web address yet — paste the full address, starting with https://.'
                    : 'No link pasted yet.'}
            </p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="qr-size" className="label-dark block">Size of the download</label>
              <select
                id="qr-size"
                className="input-dark mt-1 w-full"
                value={sizePx}
                onChange={(e) => { markStarted(); setSizePx(Number(e.target.value)); }}
              >
                {QR_SIZES.map((s) => (
                  <option key={s} value={s}>{s} px</option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Prints {printSizeLabel(sizePx)}.
              </p>
            </div>
            <div>
              <label htmlFor="qr-ec" className="label-dark block">Error correction</label>
              <select
                id="qr-ec"
                className="input-dark mt-1 w-full"
                value={ec}
                onChange={(e) => { markStarted(); setEc(e.target.value as QrErrorLevel); }}
              >
                {QR_ERROR_LEVELS.map((level) => (
                  <option key={level} value={level}>{QR_EC_WORDS[level]}</option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Higher survives more damage — and makes a denser code.
              </p>
            </div>
            <div>
              <label htmlFor="qr-margin" className="label-dark block">Quiet zone</label>
              <select
                id="qr-margin"
                className="input-dark mt-1 w-full"
                value={margin}
                onChange={(e) => { markStarted(); setMargin(Number(e.target.value)); }}
              >
                {QR_MARGIN_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? '0 modules — no border' : m === 4 ? '4 modules — the standard' : `${m} modules`}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                The clear border scanners need to find the code.
              </p>
            </div>
            <div>
              <span className="label-dark block">Colours</span>
              <div className="mt-1 flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input
                    id="qr-fg"
                    type="color"
                    className="h-10 w-10 cursor-pointer rounded border border-slate-700 bg-slate-900"
                    value={fg}
                    onChange={(e) => { markStarted(); setFg(e.target.value); }}
                    aria-label="QR code colour"
                  />
                  Code
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input
                    id="qr-bg"
                    type="color"
                    className="h-10 w-10 cursor-pointer rounded border border-slate-700 bg-slate-900"
                    value={bg}
                    onChange={(e) => { markStarted(); setBg(e.target.value); }}
                    aria-label="QR background colour"
                  />
                  Background
                </label>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {ratio !== null ? `Contrast ${ratio.toFixed(1)}:1 — dark on white scans best.` : 'Pick two colours.'}
              </p>
            </div>
          </div>
        </section>

        {/* ---- Your QR code ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Your QR code">
          <h2 className="h-display text-lg">2 · Your QR code</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Download it free — no email needed. The file above is yours either way.
          </p>
          {!matrix ? (
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Paste a link above and the code draws itself.
            </p>
          ) : (
            <>
              <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-start">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${url.trim()}`}
                    width={320}
                    height={320}
                    className="h-auto w-full max-w-[320px] rounded-lg bg-white p-2"
                    style={{ imageRendering: 'pixelated' }}
                  />
                )}
                <div className="w-full max-w-md">
                  <p className="text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-100">{host || 'Your link'}</span>
                    {' · '}
                    {sizePx} px · error correction {ec} · version {matrix.version}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    Prints {printSizeLabel(sizePx)}.
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    Point your phone camera at it — it should open the link. If it doesn’t
                    open at arm’s length, print it bigger.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={downloadPng}
                      className="btn-primary inline-flex items-center gap-2"
                    >
                      <Download className="h-4 w-4" /> Download PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyLink('url', url.trim())}
                      className="btn-ghost inline-flex items-center gap-2"
                    >
                      <Copy className="h-4 w-4" /> {copied === 'url' ? 'Copied' : 'Copy link'}
                    </button>
                  </div>
                  <p className="mt-3 font-mono text-xs break-all text-slate-500">{url.trim()}</p>
                </div>
              </div>
            </>
          )}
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

        {/* ---- Gated PDF — only once a code exists: no result, no email form. ---- */}
        {matrix && (
          <section className="glass mt-6 rounded-lg p-6" aria-label="Full report">
            <h3 className="h-display text-lg">The full report, as a PDF</h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
              The QR code itself, the link, the print guidance and the checks — in one branded
              document you can hand to a printer or keep with the campaign. It downloads the
              moment you give an email — the email lets the studio follow up once, personally,
              with anything this code could not say.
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
              <label className="sr-only" htmlFor="qr-email">Email for the full report</label>
              <input
                id="qr-email"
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
                filename={`${reportFileStem('qr-generator')}.pdf`}
                summaryBullets={shareBullets}
                shareTitle="QR Code Report"
                shareText="My QR code report from SyncOps Studio"
              />
            )}
          </section>
        )}

        <div className="glass mt-6 rounded-lg p-6">
          <h2 className="h-display text-lg">What this tool cannot do</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            It makes a static code — one that never changes and never counts scans. A code
            that changes after printing, or reports how many times it was scanned, needs a
            server in the middle, and this page has none. It cannot confirm the code scans
            at the printed size, on the paper you print it on, or in the light where it will
            hang — only pointing a phone camera at the print proves that. And it cannot tell
            you whether GA4 records the visits the code brings in: the QR is only the
            carrier. The Deep Test checks that for real — the link opened, the UTM read,
            and the visit proven in GA4.
          </p>
        </div>

        <p className="mt-6 max-w-2xl text-sm leading-relaxed text-slate-300">
          This QR points to a UTM-tagged landing page — is GA4 actually recording it?
        </p>
        <ToolCta servicePath="/services/deep-test" serviceLabel="See Deep Test for AI-Built Apps" />
      </main>
      <Footer />
    </div>
  );
}
