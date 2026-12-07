import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Chrome,
  FileDown,
  HelpCircle,
  Loader2,
  Mail,
  Radar,
  Search,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { useHireModal } from '../../components/HireModal';
import { usePublicServiceLines } from '../../lib/siteConfig';
import {
  PIXEL_AUDITOR_COVERAGE,
  PIXEL_AUDITOR_EVENTS,
  PIXEL_AUDITOR_HONEST_COPY,
  PIXEL_AUDITOR_SIGNATURE_COUNT,
  SOURCE_SCAN_LABEL,
} from '../../data/tools';
import {
  extractGtmIds,
  fetchContainer,
  fetchHomepage,
  normaliseSiteUrl,
  scanTracking,
  type ScanOutcome,
  type SignalFinding,
} from '../../lib/trackingChecker';
import {
  coverageMatrix,
  gapSummary,
  recommendLine,
  scanLeadLabel,
  type CoverageEntryResult,
  type FunnelLineId,
} from '../../lib/pixelScan';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const TOOL = 'pixel-auditor';
const LAUNCH_SOURCE = 'pixel-auditor-launch';
const SCAN_SOURCE = 'pixel-auditor-scan';

const STATE_META = {
  found: { icon: CheckCircle2, label: 'Found in source', cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' },
  partial: { icon: CheckCircle2, label: 'Partly found in source', cls: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200' },
  'not-found': { icon: XCircle, label: 'Not found in source', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-200' },
  unknown: { icon: HelpCircle, label: "Couldn't check", cls: 'border-slate-500/30 bg-slate-400/10 text-slate-300' },
} as const;

const MATRIX_META = {
  found: { icon: CheckCircle2, label: 'Found in source', cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' },
  partial: { icon: CheckCircle2, label: 'Partly found in source', cls: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200' },
  'not-found': { icon: XCircle, label: 'Not found in source', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-200' },
  blind: { icon: HelpCircle, label: 'Source scan can’t see this', cls: 'border-slate-500/30 bg-slate-400/10 text-slate-300' },
} as const;

/** Engine findings that are not part of the 33-signature matrix (the
 *  combined CMP check, Consent Mode keys, server-side signs) — shown
 *  as themselves, under their own names. */
const ALSO_CHECKED_IDS = ['consent-banner', 'consent-mode', 'server-signals'];

function FindingRow({ f }: { f: SignalFinding }) {
  const meta = STATE_META[f.state];
  const Icon = meta.icon;
  return (
    <li className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-white">{f.label}</span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
          <Icon className="h-3 w-3" /> {meta.label}
        </span>
        {f.ids.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {f.ids.map((id) => (
              <code key={id} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">{id}</code>
            ))}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{f.evidence}</p>
    </li>
  );
}

function MatrixRow({ e }: { e: CoverageEntryResult }) {
  const meta = MATRIX_META[e.state];
  const Icon = meta.icon;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
      <span className="text-sm font-semibold text-slate-100">{e.name}</span>
      <code className="font-mono text-[11px] text-slate-500">{e.identifier}</code>
      <span className={`ml-auto inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
        <Icon className="h-3 w-3" /> {meta.label}
      </span>
      {e.ids.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {e.ids.map((id) => (
            <code key={id} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">{id}</code>
          ))}
        </span>
      )}
      {e.note && <p className="w-full text-xs leading-relaxed text-slate-500">{e.note}</p>}
    </li>
  );
}

/** The funnel's two exits, shared by every scan outcome. A verdict,
 *  the app-shell no-verdict and the couldn't-read state all end at the
 *  same two doors — a scan that cannot judge a site is exactly where
 *  the in-browser audit and the Deep Test earn their place, so the
 *  doors must not exist only under a successful verdict. `primary` is
 *  the emerald treatment: the verdict state gives it to the order
 *  door, the shell state hands it to the extension door instead (that
 *  state is the extension's own pitch), and the couldn't-read state
 *  keeps both doors quiet, below the workaround. */
function ExtensionExitCard({ body, primary = false }: { body: string; primary?: boolean }) {
  return (
    <div
      className={
        primary
          ? 'rounded-lg border border-emerald-400/30 bg-emerald-400/[0.06] p-5'
          : 'rounded-lg border border-white/10 bg-white/[0.03] p-5'
      }
    >
      <p className={`flex items-center gap-2 text-sm font-bold ${primary ? 'text-emerald-200' : 'text-slate-100'}`}>
        <Chrome className="h-4 w-4" /> See it live, in your browser
      </p>
      <p className={`mt-2 text-sm leading-relaxed ${primary ? 'text-slate-300' : 'text-slate-400'}`}>{body}</p>
      <Link to="/extensions/pixel-auditor" className={`${primary ? 'btn-primary' : 'btn-ghost'} mt-4 inline-flex items-center gap-1.5`}>
        Get the extension <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

function OrderExitCard({
  reason,
  primaryLine,
  secondaryLines = [],
  lineName,
  onOpen,
  primary = true,
  title = 'Have it fixed for you',
  buttonLabel,
}: {
  reason: string;
  primaryLine: FunnelLineId;
  secondaryLines?: FunnelLineId[];
  lineName: (id: FunnelLineId) => string;
  onOpen: (id: FunnelLineId) => void;
  primary?: boolean;
  title?: string;
  buttonLabel?: string;
}) {
  return (
    <div
      className={
        primary
          ? 'rounded-lg border border-emerald-400/30 bg-emerald-400/[0.06] p-5'
          : 'rounded-lg border border-white/10 bg-white/[0.03] p-5'
      }
    >
      <p className={`flex items-center gap-2 text-sm font-bold ${primary ? 'text-emerald-200' : 'text-slate-100'}`}>
        <Wrench className="h-4 w-4" /> {title}
      </p>
      <p className={`mt-2 text-sm leading-relaxed ${primary ? 'text-slate-300' : 'text-slate-400'}`}>{reason}</p>
      <button
        type="button"
        onClick={() => onOpen(primaryLine)}
        className={`${primary ? 'btn-primary' : 'btn-ghost'} mt-4 inline-flex items-center gap-1.5`}
      >
        {buttonLabel ?? `Fix this for me — ${lineName(primaryLine)}`} <ArrowRight className="h-4 w-4" />
      </button>
      {secondaryLines.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {secondaryLines.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onOpen(id)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 transition-colors hover:border-slate-500"
            >
              {id === 'deep-test' ? 'Not sure — test everything first' : `Or start with ${lineName(id)}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PixelAuditor() {
  useConfigPageMeta('toolPixelAuditor');
  const { openHireModal } = useHireModal();
  const serviceLines = usePublicServiceLines();
  const lineName = (id: FunnelLineId) => serviceLines.find((l) => l.id === id)?.name ?? id;

  /* ---- quick source scan (the Tracking Checker's engine, URL mode) ---- */
  const [site, setSite] = useState('');
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [target, setTarget] = useState('');

  /* ---- scan-summary email gate (the PDF report) ---- */
  const [scanEmail, setScanEmail] = useState('');
  // Honeypot, same pattern as the other tools: a filled trap means a
  // bot — the PDF still downloads, nothing is saved. Never stored.
  const [scanTrap, setScanTrap] = useState('');
  const [scanGateState, setScanGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(SCAN_SOURCE) ? 'done' : 'idle',
  );
  const [scanGateNote, setScanGateNote] = useState(() => (hasLeadThrottle(SCAN_SOURCE) ? ALREADY_SENT_NOTE : ''));

  /* ---- launch list ---- */
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the form then behaves exactly as normal (same thank-you)
  // but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [joinState, setJoinState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(LAUNCH_SOURCE) ? 'done' : 'idle',
  );
  const [joinNote, setJoinNote] = useState(() =>
    hasLeadThrottle(LAUNCH_SOURCE)
      ? 'Your details were already sent from this browser — you are on the launch list.'
      : '',
  );

  const started = useRef(false);
  const shownAt = useRef(Date.now());
  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: TOOL });
    }
  };

  const runScan = async () => {
    markStarted();
    const norm = normaliseSiteUrl(site);
    if (!norm) {
      setError('That does not look like a website address — try something like your-store.com');
      return;
    }
    setError(null);
    setBlocked(false);
    setOutcome(null);
    setScanGateState('idle');
    setScanGateNote('');
    setRunning(true);
    setStep(0);
    try {
      const cached = sessionStorage.getItem(`syncops_auditor_scan_${norm.host}`);
      if (cached) {
        setOutcome(JSON.parse(cached) as ScanOutcome);
        setTarget(norm.host);
        trackEvent('tool_completed', { tool: TOOL });
        return;
      }
      const home = await fetchHomepage(norm.url);
      setStep(1);
      let container: string | null = null;
      let gtmUsed = '';
      if (home) {
        const ids = extractGtmIds(home.text);
        if (ids.length > 0) {
          gtmUsed = ids[0];
          container = await fetchContainer(ids[0]);
        }
      }
      setStep(2);
      const sources: string[] = [];
      if (home) sources.push(`homepage (read ${home.via})`);
      if (container) sources.push(`published GTM container ${gtmUsed}`);
      if (!home && !container) {
        setBlocked(true);
        return;
      }
      const o = scanTracking(home?.text ?? null, container, sources);
      try {
        sessionStorage.setItem(`syncops_auditor_scan_${norm.host}`, JSON.stringify(o));
      } catch {
        /* cache is a courtesy, not a requirement */
      }
      setOutcome(o);
      setTarget(norm.host);
      trackEvent('tool_completed', { tool: TOOL });
    } finally {
      setRunning(false);
    }
  };

  const joinLaunchList = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setJoinNote('Enter a valid email and you are on the list — one announcement when the auditor reaches the Chrome Web Store, nothing else.');
      return;
    }
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped, or submitted faster than a person could read
      // the form: normal success behaviour, but no lead is saved and
      // nothing is posted anywhere — a bot should not learn it was caught.
      setJoinState('done');
      setJoinNote('You are on the launch list. One email when the Pixel Auditor reaches the Chrome Web Store — no newsletter, no spam.');
      return;
    }
    if (hasLeadThrottle(LAUNCH_SOURCE)) {
      // Already sent from this browser — show the done state, save nothing twice.
      setJoinState('done');
      setJoinNote('Your details were already sent from this browser — you are on the launch list.');
      return;
    }
    setJoinState('saving');
    const normSite = website.trim() ? normaliseSiteUrl(website) : null;
    const label = normSite ? normSite.host : 'Pixel Auditor launch list';
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: LAUNCH_SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: LAUNCH_SOURCE });
    if (saved) pingLeadAlert('Pixel Auditor launch list', label, 'Wants the launch announcement email');
    if (saved) postLeadToBrevo({ email: em, source: LAUNCH_SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(LAUNCH_SOURCE);
    setJoinState('done');
    setJoinNote(
      saved
        ? 'You are on the launch list. One email when the Pixel Auditor reaches the Chrome Web Store — no newsletter, no spam.'
        : 'Your email could not be saved just now — try again in a moment. (Nothing was recorded.)',
    );
  };

  const found = outcome?.findings.filter((f) => f.state === 'found') ?? [];
  const notFound = outcome?.findings.filter((f) => f.state === 'not-found') ?? [];
  const unknown = outcome?.findings.filter((f) => f.state === 'unknown') ?? [];
  const matrix = outcome && !outcome.shellOnly ? coverageMatrix(outcome.findings) : null;
  const gaps = outcome && !outcome.shellOnly ? gapSummary(outcome.findings, outcome.duplicates) : [];
  const recommendation = outcome && !outcome.shellOnly ? recommendLine(outcome.findings, outcome.duplicates) : null;
  const alsoChecked = outcome?.findings.filter((f) => ALSO_CHECKED_IDS.includes(f.id)) ?? [];
  const scanSteps = ['Reading the homepage source', 'Reading the published GTM container', 'Matching tracking signatures in the source'];

  const buildScanReport = (): ToolReport | null => {
    if (!outcome || !matrix || !recommendation) return null;
    const names = (list: CoverageEntryResult[]) => list.map((e) => e.name + (e.ids.length ? ` (${e.ids.join(', ')})` : ''));
    return {
      tool: TOOL,
      title: `Pixel Auditor source scan — ${target}`,
      subtitle: `Found vs missing across the ${PIXEL_AUDITOR_SIGNATURE_COUNT} signatures the auditor knows. No score is given: a source read is not an audit.`,
      sections: [
        { heading: 'What was read', lines: [outcome.sourcesRead.join(' · ') || 'Nothing could be read.'] },
        ...(matrix.entries.some((e) => e.state === 'found' || e.state === 'partial')
          ? [{ heading: 'Found in the source', lines: names(matrix.entries.filter((e) => e.state === 'found' || e.state === 'partial')) }]
          : []),
        ...(matrix.entries.some((e) => e.state === 'not-found')
          ? [{ heading: 'Not found in the source', lines: names(matrix.entries.filter((e) => e.state === 'not-found')) }]
          : []),
        ...(matrix.entries.some((e) => e.state === 'blind')
          ? [{ heading: 'A source read cannot judge these', lines: names(matrix.entries.filter((e) => e.state === 'blind')) }]
          : []),
        ...(alsoChecked.length
          ? [{
              heading: 'Also checked',
              lines: alsoChecked.map(
                (f) => `${f.label}: ${f.state === 'found' ? 'found in source' : f.state === 'partial' ? 'partly configured in source' : f.state === 'not-found' ? 'not found in source' : "couldn't check"} — ${f.evidence}`,
              ),
            }]
          : []),
        ...(outcome.duplicates.length ? [{ heading: 'Duplicates & multiples', lines: outcome.duplicates }] : []),
        ...(gaps.length ? [{ heading: 'The gaps, in plain words', lines: gaps }] : []),
        {
          heading: 'Where the fix starts',
          lines: [`${recommendation.reason} (${lineName(recommendation.lineId)} — syncopsstudio.web.app/services/${recommendation.lineId})`],
        },
      ],
      scopeNote: `${SOURCE_SCAN_LABEL} ${PIXEL_AUDITOR_HONEST_COPY}`,
      ctaLine:
        'The full audit — every tag on the rendered page, the events that genuinely fire, duplicate warnings — runs in your own browser with the free SyncOps Pixel Auditor extension.',
    };
  };

  const gatedScanPdf = async () => {
    const rep = buildScanReport();
    if (!rep || !outcome) return;
    if (hasLeadThrottle(SCAN_SOURCE)) {
      // Already sent from this browser — the summary downloads again, no
      // second lead is saved.
      await downloadPdf(rep);
      trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
      setScanGateState('done');
      setScanGateNote(ALREADY_SENT_NOTE);
      return;
    }
    const em = scanEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setScanGateNote('Enter a valid email and the scan summary PDF is yours — it downloads straight away.');
      return;
    }
    // Honeypot tripped, or submitted faster than a person could read
    // the form — same branch, same invisible behaviour.
    if (scanTrap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped: the PDF is the visitor's either way, but no
      // lead is saved and nothing is posted anywhere.
      await downloadPdf(rep);
      trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
      setScanGateState('done');
      setScanGateNote('Your scan summary is downloading. The studio may follow up once, personally, on what this scan flagged — no newsletter, no spam.');
      return;
    }
    setScanGateState('saving');
    const label = scanLeadLabel(target, outcome.findings);
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: SCAN_SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: SCAN_SOURCE });
    if (saved) pingLeadAlert('Pixel Auditor scan', label, 'Asked for the scan summary by email');
    if (saved) postLeadToBrevo({ email: em, source: SCAN_SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SCAN_SOURCE);
    await downloadPdf(rep);
    trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
    setScanGateState('done');
    setScanGateNote(
      saved
        ? 'Your scan summary is downloading. The studio may follow up once, personally, on what this scan flagged — no newsletter, no spam.'
        : 'Your scan summary is downloading. (Your email could not be saved just now — the summary is yours regardless.)',
    );
  };

  const orderDoors: FunnelLineId[] = recommendation
    ? [recommendation.lineId, ...(['capi', 'analytics', 'deep-test'] as FunnelLineId[]).filter((id) => id !== recommendation.lineId)]
    : [];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · pixel auditor
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Which pixels and tags is your site running — and which is it missing?</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Enter your site and the quick source scan reads its publicly served code — the
          homepage source and the published GTM container — then lines up what it finds
          against the {PIXEL_AUDITOR_SIGNATURE_COUNT} tracking signatures the Pixel Auditor
          knows: found, not found, and honestly marked where a source read cannot judge.
          The gaps come back in plain words, and the fix is one click from the results.
          The full audit — the free Chrome extension — does the same job inside your
          browser, where runtime-injected tags are visible too.
        </p>
        <p className="telemetry mt-3">Free · No sign-up · The scan is never scored</p>

        {/* ---- the scan (the hero) ---- */}
        <section className="glass mt-10 rounded-lg p-6" aria-label="Quick source scan">
          <h2 className="h-display text-lg">Scan your site — the quick source scan</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            It is the same engine as the studio&apos;s{' '}
            <Link to="/tools/tracking-checker" className="font-semibold text-cyan-300 hover:text-cyan-200">
              Tracking Checker
            </Link>
            , pointed at one question: what is in the source?
          </p>
          <div className="mt-4 rounded-lg border border-cyan-400/25 bg-cyan-400/[0.06] p-4">
            <p className="text-sm leading-relaxed text-slate-200">{SOURCE_SCAN_LABEL}</p>
          </div>

          <div className="mt-5">
            <label htmlFor="pa-site" className="label-dark block">Your website</label>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <input
                id="pa-site"
                className="input-dark flex-1"
                placeholder="your-store.com"
                value={site}
                onChange={(e) => { markStarted(); setSite(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void runScan(); }}
              />
              <button type="button" onClick={() => void runScan()} disabled={running} className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50">
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Run the source scan
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              One read of your public homepage and container, nothing stored on our side. Some
              sites block outside readers — if yours does, the scan says so rather than guessing.
            </p>
          </div>

          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {running && (
            <ol className="mt-5 space-y-2">
              {scanSteps.map((s, i) => (
                <li key={s} className={`flex items-center gap-2 text-sm ${i <= step ? 'text-slate-200' : 'text-slate-400'}`}>
                  {i < step ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : i === step ? (
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                  ) : (
                    <span className="h-4 w-4 rounded-full border border-slate-700" />
                  )}
                  {s}
                </li>
              ))}
            </ol>
          )}

          {blocked && !running && (
            <>
              <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-100">
                <strong>We couldn&apos;t read that site just now.</strong> Some sites block outside
                readers, and the free relays this scan uses are sometimes busy — that is a limit of
                a source read, not a verdict on your tracking. The same evidence can still be read
                another way: the studio&apos;s{' '}
                <Link to="/tools/tracking-checker" className="font-semibold underline">
                  Tracking Checker
                </Link>{' '}
                reads a published GTM container ID or pasted page source directly. And the full
                audit in your own browser has no outside reader to block, because nothing is read
                from outside.
              </div>

              {/* ---- the two exits stay open here too, quietly ---- */}
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <ExtensionExitCard body="The free Pixel Auditor extension audits the rendered page in your own browser — no outside reader for a site to block, and every tag the page loads is there to be seen. It is available now as a free download from the extensions page." />
                <OrderExitCard
                  primary={false}
                  title="Have it tested for you"
                  reason="This scan could not read your site, so it produced no evidence to base a fix on. The Deep Test works from the other end — what your platforms actually receive, verified in their own test tools."
                  buttonLabel={`Test everything first — ${lineName('deep-test')}`}
                  primaryLine="deep-test"
                  lineName={lineName}
                  onOpen={(id) => openHireModal({ serviceLine: id })}
                />
              </div>
            </>
          )}

          {outcome && outcome.shellOnly && (
            <>
              <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-5">
                <h3 className="h-display text-base text-amber-100">Your site loads its tracking with JavaScript</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-200">
                  We read the homepage source for {target}, and it is an app shell — tracking is
                  injected after the page loads, so static source cannot show it. That is common
                  (this studio&apos;s own site works the same way) and it is not a fault — but a
                  source-only read would invent a verdict, so this scan reports none. This is
                  exactly the gap the full audit closes: in your browser, injected tags are simply
                  there to be seen.
                </p>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">{SOURCE_SCAN_LABEL}</p>
              </div>

              {/* ---- the two exits: the extension leads here, because
                   this state is its pitch; the Deep Test follows ---- */}
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <ExtensionExitCard
                  primary
                  body="The free Pixel Auditor extension audits the rendered page — the injected tags this source read cannot see, the events that genuinely fire, and the duplicates — on any site you visit. It is available now as a free download from the extensions page."
                />
                <OrderExitCard
                  primary={false}
                  title="Have it tested for you"
                  reason="A source read saw nothing here, so there is nothing honest to aim a fix at yet. The Deep Test starts from evidence instead — what your platforms actually receive, verified in their own test tools."
                  buttonLabel={`Test everything first — ${lineName('deep-test')}`}
                  primaryLine="deep-test"
                  lineName={lineName}
                  onOpen={(id) => openHireModal({ serviceLine: id })}
                />
              </div>
            </>
          )}

          {outcome && !outcome.shellOnly && matrix && recommendation && (
            <div className="mt-6">
              <h3 className="h-display text-base">Source scan — {target}</h3>
              <p className="mt-1 text-xs text-slate-400">Read: {outcome.sourcesRead.join(' · ')}</p>

              {outcome.duplicates.length > 0 && (
                <div className="mt-4 space-y-2">
                  {outcome.duplicates.map((d) => (
                    <p key={d} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {d}
                    </p>
                  ))}
                </div>
              )}

              {/* ---- found vs missing across the 33 ---- */}
              <h4 className="h-display mt-8 text-sm">
                Found vs missing — the {PIXEL_AUDITOR_SIGNATURE_COUNT} signatures the auditor knows
              </h4>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400">
                A source scan can judge {matrix.evaluable} of the {PIXEL_AUDITOR_SIGNATURE_COUNT}{' '}
                signatures (plus Google Tag Manager containers, which are infrastructure, not a
                signature) from served code. The rest leave no reliable trace in static source —
                they are marked honestly, and checking them is the in-browser audit&apos;s job.
              </p>
              <div className="mt-4 grid gap-5 lg:grid-cols-2">
                {PIXEL_AUDITOR_COVERAGE.map((group) => (
                  <div key={group.category}>
                    <p className="telemetry">{group.category}</p>
                    <ul className="mt-2 space-y-1.5">
                      {matrix.entries
                        .filter((e) => e.category === group.category)
                        .map((e) => (
                          <MatrixRow key={e.name} e={e} />
                        ))}
                    </ul>
                  </div>
                ))}
              </div>

              {alsoChecked.length > 0 && (
                <div className="mt-6">
                  <h4 className="h-display text-sm">Also checked by this scan</h4>
                  <ul className="mt-3 space-y-2">
                    {alsoChecked.map((f) => (
                      <FindingRow key={f.id} f={f} />
                    ))}
                  </ul>
                </div>
              )}

              {/* ---- the gaps, in plain words ---- */}
              {gaps.length > 0 && (
                <div className="mt-8 rounded-lg border border-cyan-400/25 bg-cyan-400/[0.06] p-5">
                  <h4 className="h-display text-base text-cyan-100">What this means, in plain words</h4>
                  <div className="mt-3 space-y-3">
                    {gaps.map((g) => (
                      <p key={g.slice(0, 48)} className="text-sm leading-relaxed text-slate-200">{g}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* ---- two exits ---- */}
              <div className="mt-8 grid gap-5 lg:grid-cols-2">
                <OrderExitCard
                  reason={recommendation.reason}
                  primaryLine={recommendation.lineId}
                  secondaryLines={orderDoors.slice(1)}
                  lineName={lineName}
                  onOpen={(id) => openHireModal({ serviceLine: id })}
                />
                <ExtensionExitCard body="This scan reads source. The free Pixel Auditor extension audits the rendered page — every signature above, the events that genuinely fire, and the duplicates — on any site you visit. It is available now as a free download from the extensions page." />
              </div>

              {/* ---- the scan summary, by email (PDF) ---- */}
              <div className="glass mt-6 rounded-lg p-6">
                <h4 className="h-display text-base">This scan, as a PDF you can hand over</h4>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                  The found-vs-missing picture, the plain-words gaps and where the fix starts —
                  in one branded document for your developer, your boss or your own records. It
                  downloads the moment you give an email; the email lets the studio follow up
                  once, personally, on what the scan flagged.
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
                      value={scanTrap}
                      onChange={(e) => setScanTrap(e.target.value)}
                    />
                  </label>
                </div>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <label className="sr-only" htmlFor="pa-scan-email">Email for the scan summary</label>
                  <input
                    id="pa-scan-email"
                    type="email"
                    className="input-dark flex-1"
                    placeholder="you@your-store.com"
                    value={scanEmail}
                    onChange={(e) => setScanEmail(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void gatedScanPdf(); }}
                  />
                  <button
                    type="button"
                    onClick={() => void gatedScanPdf()}
                    disabled={scanGateState === 'saving'}
                    className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {scanGateState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                    {scanGateState === 'done' ? 'Download the summary again' : 'Email me this scan summary'}
                  </button>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-500">
                  One personal follow-up on this scan — and nothing else unless you ask. Reply
                  &apos;stop&apos; to any email and we stop.
                </p>
                {scanGateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{scanGateNote}</p>}
                {scanGateState === 'done' && (
                  <ReportShareButtons
                    report={buildScanReport()}
                    filename={`${reportFileStem(TOOL)}.pdf`}
                    summaryBullets={[
                      ...matrix.entries
                        .filter((e) => e.state === 'found' || e.state === 'partial')
                        .map((e) => `Found in source: ${e.name}${e.ids.length ? ` (${e.ids.join(', ')})` : ''}`),
                      ...matrix.entries
                        .filter((e) => e.state === 'not-found')
                        .map((e) => `Not found in source: ${e.name}`),
                      ...outcome.duplicates,
                    ]}
                  />
                )}
              </div>

              <ExportButtons
                tool={TOOL}
                onCsv={() => {
                  downloadCsv(
                    `${reportFileStem(TOOL)}-scan.csv`,
                    ['signature', 'family', 'state', 'ids'],
                    [
                      ...matrix.entries.map(
                        (e) => [e.name, e.category, MATRIX_META[e.state].label, e.ids.join(' ')] as string[],
                      ),
                      ...alsoChecked.map(
                        (f) => [f.label, 'Also checked', STATE_META[f.state].label, f.ids.join(' ')] as string[],
                      ),
                    ],
                  );
                }}
                onCopy={async () => {
                  const rep = buildScanReport();
                  if (!rep) return;
                  await copyText(
                    plainSummary(rep, [
                      ...matrix.entries
                        .filter((e) => e.state === 'found' || e.state === 'partial')
                        .map((e) => `Found in source: ${e.name}${e.ids.length ? ` (${e.ids.join(', ')})` : ''}`),
                      ...matrix.entries
                        .filter((e) => e.state === 'not-found')
                        .map((e) => `Not found in source: ${e.name}`),
                      ...outcome.duplicates,
                    ]),
                  );
                }}
              />

              {/* ---- the evidence ---- */}
              <h4 className="h-display mt-10 text-sm">The evidence, finding by finding</h4>
              {[
                ['Found in the source', found],
                ['Not found in the source', notFound],
                ["Couldn't check", unknown],
              ].map(
                ([title, list]) =>
                  (list as SignalFinding[]).length > 0 && (
                    <div key={title as string} className="mt-5">
                      <p className="telemetry">{title as string}</p>
                      <ul className="mt-3 space-y-2">
                        {(list as SignalFinding[]).map((f) => (
                          <FindingRow key={f.id} f={f} />
                        ))}
                      </ul>
                    </div>
                  ),
              )}

              <p className="mt-5 text-xs leading-relaxed text-slate-500">
                IDs above are read from the served source and the published container only.
                &ldquo;Not found in the source&rdquo; means exactly that — a tag can still be
                installed and firing at runtime. No score is given: a source read is not an audit.
              </p>
            </div>
          )}
        </section>

        {/* ---- the coverage panel ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="What the auditor recognises">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h-display text-lg">What the auditor recognises</h2>
            <p className="telemetry">{PIXEL_AUDITOR_SIGNATURE_COUNT} signatures · six families</p>
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Detection combines three signals — the page globals a library sets, the script URLs
            it loads from, and the requests visible in the page&apos;s own resource log — so a
            pixel is caught even when a tag manager wraps its global. Every result shows which
            signals proved it.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PIXEL_AUDITOR_COVERAGE.map((group) => (
              <div key={group.category} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                <p className="telemetry">
                  {group.category} · {group.category === 'Tag managers' ? 'containers + 1 signature' : `${group.signatureCount} signatures`}
                </p>
                <ul className="mt-3 space-y-1.5">
                  {group.entries.map((e) => (
                    <li key={e.name} className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="text-slate-200">{e.name}</span>
                      <code className="font-mono text-[11px] text-cyan-200">{e.identifier}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Google Tag Manager containers are detected as infrastructure (container IDs), not
            counted among the {PIXEL_AUDITOR_SIGNATURE_COUNT} signatures. Anything a page loads
            that matches no signature is still listed by hostname as an unidentified third-party
            script — listed, never guessed at.
          </p>
        </section>

        {/* ---- the full audit ---- */}
        <section className="mt-10" aria-label="The full audit in your browser">
          <h2 className="h-display text-2xl">What the full audit adds</h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-slate-400">
            The extension audits the rendered page — after tag managers, consent tools and app
            injectors have done their work — which is the page your visitors actually get.
          </p>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                title: 'Found, missing, and the exact IDs',
                body: 'Every recognised tag with the pixel and container IDs it is running — GA4 and Google Ads IDs reported separately, never lumped together.',
              },
              {
                title: 'The events that genuinely fired',
                body: `Observed on the page while you watch — only real firings, never inferred: ${PIXEL_AUDITOR_EVENTS.join(', ')}.`,
              },
              {
                title: 'Duplicate warnings that matter',
                body: 'The same pixel installed twice — a common cause of double-counted conversions — or several different pixels on one channel, called out in plain words.',
              },
              {
                title: 'Unidentified scripts, listed honestly',
                body: 'Third-party scripts the page loads that match no known signature are listed by hostname. We list them; we never guess what they are.',
              },
              {
                title: 'One-click plain-text report',
                body: 'The whole audit — single page or full walk — copies out as a plain-text report you can hand to your developer or your tracking specialist.',
              },
              {
                title: 'Private by design',
                body: 'Audits run only when you click, on your machine. Nothing is collected, nothing is sent anywhere, and there is nothing to sign up for.',
              },
            ].map((c) => (
              <div key={c.title} className="glass rounded-lg p-5">
                <h3 className="h-display text-base">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{c.body}</p>
              </div>
            ))}
          </div>

          <div className="glass mt-6 rounded-lg p-6">
            <h3 className="h-display text-lg">The funnel walk — and the coverage matrix</h3>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              A single page is not a funnel. Type a domain, grant the extension permission for
              that domain only, and walk the journey like a buyer — home, product, cart,
              checkout. Every page is audited as it loads, and at the end you get a coverage
              matrix: platforms across, funnel events down — exactly which platform saw your
              AddToCart, and which never saw your Purchase. Stopping the walk removes the
              recording scripts and the domain permission; steps you did not visit are not
              audited, and the report says so.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                <caption className="pb-2 text-left text-xs text-slate-500">
                  The shape of a walk report — illustrative layout; your walk produces this from your own pages.
                </caption>
                <thead>
                  <tr className="border-b border-slate-800 text-slate-300">
                    <th className="py-2 pr-3 font-semibold">Platform</th>
                    {['PageView', 'ViewContent', 'AddToCart', 'Purchase'].map((e) => (
                      <th key={e} className="px-2 py-2 font-semibold">{e}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-slate-400">
                  {[
                    ['Meta', ['✓', '✓', '✓', '—']],
                    ['TikTok', ['✓', '✓', '—', '—']],
                    ['Pinterest', ['✓', '—', '—', '—']],
                  ].map(([platform, cells]) => (
                    <tr key={platform as string} className="border-b border-slate-800/60">
                      <td className="py-2 pr-3 text-slate-200">{platform}</td>
                      {(cells as string[]).map((c, i) => (
                        <td key={i} className={`px-2 py-2 ${c === '✓' ? 'text-emerald-300' : 'text-slate-600'}`}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ---- honesty block ---- */}
        <div className="mt-10 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-200">
            <ShieldCheck className="h-4 w-4" /> What this auditor can and cannot see
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{PIXEL_AUDITOR_HONEST_COPY}</p>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Want the server-side half checked properly?{' '}
            <Link to="/services/deep-test" className="font-semibold text-cyan-300 hover:text-cyan-200">
              The Deep Test
            </Link>{' '}
            verifies what your platforms actually receive — in their own test tools.
          </p>
        </div>

        {/* ---- install / launch list ---- */}
        <section id="get-extension" className="glass mt-6 rounded-lg p-6" aria-label="Get the Pixel Auditor">
          <div className="flex flex-wrap items-center gap-3">
            <span className="icon-chip h-10 w-10">
              <Chrome className="h-5 w-5" />
            </span>
            <h2 className="h-display text-lg">Get the extension</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-200">
              <FileDown className="h-3.5 w-3.5" /> Available now — free download
            </span>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
            The auditor is available now: the current version is a free download from the{' '}
            <Link to="/extensions/pixel-auditor" className="font-semibold text-cyan-300 hover:text-cyan-200">
              extensions page
            </Link>
            , which carries the install steps and the version history. The Chrome Web Store
            listing is being prepared — when it goes live, the store takes over updates, and
            installing from the store will need no Developer mode. Leave an email below and
            the studio will send one announcement when the store listing launches. The
            extension itself collects no data — read its{' '}
            <Link to="/privacy/pixel-auditor" className="font-semibold text-cyan-300 hover:text-cyan-200">
              privacy policy
            </Link>
            .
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
          <div className="mt-4 flex flex-col gap-3 lg:flex-row">
            <label className="sr-only" htmlFor="pa-email">Email for the store-launch announcement</label>
            <input
              id="pa-email"
              type="email"
              className="input-dark flex-1"
              placeholder="you@your-store.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void joinLaunchList(); }}
            />
            <label className="sr-only" htmlFor="pa-website">Your website (optional)</label>
            <input
              id="pa-website"
              className="input-dark flex-1"
              placeholder="Your website (optional)"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void joinLaunchList(); }}
            />
            <button
              type="button"
              onClick={() => void joinLaunchList()}
              disabled={joinState === 'saving'}
              className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {joinState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {joinState === 'done' ? 'You are on the list' : 'Tell me when it hits the store'}
            </button>
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
            <Radar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            One announcement email when the auditor reaches the Chrome Web Store — and nothing
            else unless you ask. Reply &apos;stop&apos; and we stop.
          </p>
          {joinNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{joinNote}</p>}
        </section>

        <RelatedNotes
          links={[
            { slug: 'deduplication-explained', anchor: 'Why the duplicate warning matters: one purchase, counted once' },
            { slug: 'emq-explained', anchor: 'Match quality: what the browser half cannot fix' },
          ]}
        />

        <ToolCta servicePath="/services/deep-test" serviceLabel="See the Deep Test" />
      </main>
      <Footer />
    </div>
  );
}
