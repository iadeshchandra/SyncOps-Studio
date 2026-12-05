import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, HelpCircle, Loader2, Mail, Search, XCircle } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { CHECKER_HONEST_COPY } from '../../data/tools';
import {
  extractGtmIds,
  fetchContainer,
  fetchHomepage,
  normaliseSiteUrl,
  scanTracking,
  type ScanOutcome,
  type SignalFinding,
} from '../../lib/trackingChecker';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const TOOL = 'tracking-checker';
type Mode = 'url' | 'gtm' | 'paste';

const STATE_META = {
  found: { icon: CheckCircle2, label: 'Found', cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' },
  partial: { icon: CheckCircle2, label: 'Partly configured', cls: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-200' },
  'not-found': { icon: XCircle, label: 'Not found in public code', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-200' },
  unknown: { icon: HelpCircle, label: "Couldn't check", cls: 'border-slate-500/30 bg-slate-400/10 text-slate-300' },
} as const;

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

export default function TrackingChecker() {
  useConfigPageMeta('toolTrackingChecker');
  const [mode, setMode] = useState<Mode>('url');
  const [site, setSite] = useState('');
  const [gtmId, setGtmId] = useState('');
  const [paste, setPaste] = useState('');
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [target, setTarget] = useState('');
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the gate then behaves exactly as normal (PDF downloads,
  // same note) but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [gateState, setGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(TOOL) ? 'done' : 'idle',
  );
  const [gateNote, setGateNote] = useState(() => (hasLeadThrottle(TOOL) ? ALREADY_SENT_NOTE : ''));
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: TOOL });
    }
  };
  const finish = (o: ScanOutcome, label: string) => {
    setOutcome(o);
    setTarget(label);
    setGateState('idle');
    setGateNote('');
    if (!completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: TOOL });
    }
  };

  const runUrl = async () => {
    markStarted();
    const norm = normaliseSiteUrl(site);
    if (!norm) {
      setError('That does not look like a website address — try something like your-store.com');
      return;
    }
    setError(null);
    setBlocked(false);
    setOutcome(null);
    setRunning(true);
    setStep(0);
    try {
      const cached = sessionStorage.getItem(`syncops_checker_${norm.host}`);
      if (cached) {
        finish(JSON.parse(cached) as ScanOutcome, norm.host);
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
        sessionStorage.setItem(`syncops_checker_${norm.host}`, JSON.stringify(o));
      } catch {
        /* cache is a courtesy, not a requirement */
      }
      finish(o, norm.host);
    } finally {
      setRunning(false);
    }
  };

  const runGtm = async () => {
    markStarted();
    const id = gtmId.trim().toUpperCase();
    if (!/^GTM-[A-Z0-9]{4,}$/.test(id)) {
      setError('Container IDs look like GTM-XXXXXXX — check the ID and try again.');
      return;
    }
    setError(null);
    setBlocked(false);
    setOutcome(null);
    setRunning(true);
    setStep(0);
    try {
      const container = await fetchContainer(id);
      setStep(1);
      if (!container) {
        setBlocked(true);
        return;
      }
      finish(scanTracking(null, container, [`published GTM container ${id}`]), id);
    } finally {
      setRunning(false);
    }
  };

  const runPaste = () => {
    markStarted();
    if (paste.trim().length < 40) {
      setError('Paste a little more of the page source — the check needs the head section with its scripts.');
      return;
    }
    setError(null);
    setBlocked(false);
    const ids = extractGtmIds(paste);
    finish(scanTracking(paste, null, ['pasted page source']), ids[0] ? `page source (${ids[0]})` : 'page source');
  };

  const buildReport = (): ToolReport | null => {
    if (!outcome) return null;
    const group = (state: SignalFinding['state']) => outcome.findings.filter((f) => f.state === state);
    const tableOf = (list: SignalFinding[]) => ({
      head: ['Check', 'Evidence', 'What fixing looks like'],
      rows: list.map((f) => [f.label + (f.ids.length ? ` (${f.ids.join(', ')})` : ''), f.evidence, f.fix]),
    });
    return {
      tool: TOOL,
      title: `Lite Tracking Check — ${target}`,
      subtitle: outcome.score
        ? `Public-signals score ${outcome.score.pct}/100 (grade ${outcome.score.grade}) — ${outcome.score.found} of ${outcome.score.evaluable} checks that apply to the stack found`
        : outcome.sourcesRead.length === 0
          ? 'No score — nothing could be evaluated'
          : 'No score — no ad platform was found to grade',
      sections: [
        { heading: 'What was read', lines: [outcome.sourcesRead.join(' · ') || 'Nothing could be read.'] },
        ...(group('found').length ? [{ heading: 'Found', table: tableOf(group('found')) }] : []),
        ...(group('partial').length ? [{ heading: 'Partly configured', table: tableOf(group('partial')) }] : []),
        ...(group('not-found').length ? [{ heading: 'Not found in public code', table: tableOf(group('not-found')) }] : []),
        ...(group('unknown').length ? [{ heading: "Couldn't check", table: tableOf(group('unknown')) }] : []),
        ...(outcome.duplicates.length ? [{ heading: 'Duplicates & multiples', lines: outcome.duplicates }] : []),
      ],
      scopeNote: CHECKER_HONEST_COPY,
      ctaLine:
        'Want the full picture — checkout events, server-side delivery and deduplication verified? That is SyncOps Studio’s Server-Side Tracking & CAPI Setup work — syncopsstudio.web.app/services/capi',
    };
  };

  const gatedPdf = async () => {
    const rep = buildReport();
    if (!rep || !outcome) return;
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    if (hasLeadThrottle(TOOL)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(rep);
      trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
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
      await downloadPdf(rep);
      trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this Lite check could not see — no newsletter, no spam.',
      );
      return;
    }
    setGateState('saving');
    const saved = await saveLead({
      email: em,
      domain: target,
      score: outcome.score?.pct ?? 0,
      grade: outcome.score?.grade ?? '—',
      source: 'tracking-checker',
    });
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: 'tracking-checker' });
    if (saved) pingLeadAlert('Tracking Checker', target, `Score ${outcome.score?.pct ?? 0} · grade ${outcome.score?.grade ?? '—'}`);
    if (saved) postLeadToBrevo({ email: em, source: 'tracking-checker', domain: target, score: outcome.score?.pct ?? 0, grade: outcome.score?.grade ?? '—' });
    if (saved) setLeadThrottle(TOOL);
    await downloadPdf(rep);
    trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this Lite check could not see — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const steps =
    mode === 'url'
      ? ['Reading your homepage', 'Reading your published GTM container', 'Scanning for tracking signatures']
      : mode === 'gtm'
        ? ['Reading your published GTM container', 'Scanning for tracking signatures']
        : [];

  const found = outcome?.findings.filter((f) => f.state === 'found') ?? [];
  const partial = outcome?.findings.filter((f) => f.state === 'partial') ?? [];
  const notFound = outcome?.findings.filter((f) => f.state === 'not-found') ?? [];
  const unknown = outcome?.findings.filter((f) => f.state === 'unknown') ?? [];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · tracking checker — lite
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">What tracking can the public see on your site?</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Enter your site and this check reads the same public code every visitor's browser downloads — your homepage
          source and your published GTM container — and shows, with evidence, which pixels and tags are installed,
          which are missing from public view, and which it honestly cannot judge.
        </p>

        <div className="glass mt-10 rounded-lg p-6">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Check method">
            {(
              [
                ['url', 'Your site’s URL'],
                ['gtm', 'GTM container ID'],
                ['paste', 'Paste page source'],
              ] as Array<[Mode, string]>
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => { markStarted(); setMode(m); setError(null); }}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  mode === m
                    ? 'border border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                    : 'border border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'url' && (
            <div className="mt-5">
              <label htmlFor="tc-site" className="label-dark block">Website address</label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                <input
                  id="tc-site"
                  className="input-dark flex-1"
                  placeholder="your-store.com"
                  value={site}
                  onChange={(e) => { markStarted(); setSite(e.target.value); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void runUrl(); }}
                />
                <button type="button" onClick={() => void runUrl()} disabled={running} className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Run the Lite check
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                One read of your public homepage, nothing stored. Some sites block outside readers — if yours does,
                the GTM ID and paste options below still work.
              </p>
            </div>
          )}

          {mode === 'gtm' && (
            <div className="mt-5">
              <label htmlFor="tc-gtm" className="label-dark block">GTM container ID</label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                <input
                  id="tc-gtm"
                  className="input-dark flex-1 font-mono"
                  placeholder="GTM-XXXXXXX"
                  value={gtmId}
                  onChange={(e) => { markStarted(); setGtmId(e.target.value); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void runGtm(); }}
                />
                <button type="button" onClick={() => void runGtm()} disabled={running} className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                  Read my container
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Your published container is a public file — every visitor downloads it. Find the ID in Google Tag
                Manager, top of the workspace screen.
              </p>
            </div>
          )}

          {mode === 'paste' && (
            <div className="mt-5">
              <label htmlFor="tc-paste" className="label-dark block">Page source (the &lt;head&gt; is where the truth lives)</label>
              <textarea
                id="tc-paste"
                className="input-dark mt-2 min-h-36 font-mono text-xs"
                placeholder="Paste your homepage source here — in your browser: right-click → View page source, copy the top part."
                value={paste}
                onChange={(e) => { markStarted(); setPaste(e.target.value); }}
              />
              <button type="button" onClick={runPaste} className="btn-primary mt-3 inline-flex items-center gap-2">
                <Search className="h-4 w-4" /> Scan this source
              </button>
            </div>
          )}

          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {running && steps.length > 0 && (
            <ol className="mt-5 space-y-2">
              {steps.map((s, i) => (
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
            <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-100">
              <strong>We couldn't read that site just now.</strong> Some sites block outside readers, and the free
              relays this check uses are sometimes busy — that is a limit of the Lite check, not a verdict on your
              tracking. Try the <button type="button" className="font-semibold underline" onClick={() => setMode('gtm')}>GTM container ID</button> or{' '}
              <button type="button" className="font-semibold underline" onClick={() => setMode('paste')}>paste your page source</button> instead —
              both read exactly the same evidence.
            </div>
          )}
        </div>

        {outcome && outcome.shellOnly && (
          <div className="mt-10 rounded-lg border border-amber-400/30 bg-amber-400/10 p-6">
            <h2 className="h-display text-xl text-amber-100">Your site loads its tracking with JavaScript</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-200">
              We read your homepage's source, and it is an app shell — the tracking is injected by JavaScript after
              the page loads, so static source cannot show it. That is common (our own studio site works this way)
              and it is not a fault — but it means a source-only read would invent a verdict, so we won't score it.
              Your published GTM container is still fully readable:
            </p>
            <button
              type="button"
              onClick={() => setMode('gtm')}
              className="btn-primary mt-4"
            >
              Check my GTM container ID instead
            </button>
            <p className="mt-4 text-xs leading-relaxed text-slate-400">{CHECKER_HONEST_COPY}</p>
          </div>
        )}

        {outcome && !outcome.shellOnly && (
          <div className="mt-10">
            <div className="glass flex flex-col gap-5 rounded-lg p-6 sm:flex-row sm:items-center">
              {outcome.score ? (
                <>
                  <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-lg border border-cyan-500/40 bg-slate-900/60">
                    <span className="font-mono text-4xl font-black text-slate-50">{outcome.score.grade}</span>
                    <span className="telemetry mt-1">{outcome.score.pct}/100</span>
                  </div>
                  <div>
                    <h2 className="h-display text-xl">Public-signals score for {target}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-slate-400">
                      {outcome.score.found} of {outcome.score.evaluable} checks that apply to the stack found.
                      Platforms you don&apos;t use aren&apos;t scored against you — the score grades the stack you
                      have, plus Consent Mode v2. It is not a grade of your whole tracking setup.
                    </p>
                    <p className="mt-2 text-xs text-slate-400">Read: {outcome.sourcesRead.join(' · ')}</p>
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-300">No score could be computed — nothing was evaluable.</p>
              )}
            </div>

            {outcome.duplicates.length > 0 && (
              <div className="mt-5 space-y-2">
                {outcome.duplicates.map((d) => (
                  <p key={d} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {d}
                  </p>
                ))}
              </div>
            )}

            {[
              ['Found', found],
              ['Partly configured', partial],
              ['Not found in public code', notFound],
              ["Couldn't check", unknown],
            ].map(
              ([title, list]) =>
                (list as SignalFinding[]).length > 0 && (
                  <div key={title as string} className="mt-8">
                    <h3 className="h-display text-lg">{title as string}</h3>
                    <ul className="mt-3 space-y-2">
                      {(list as SignalFinding[]).map((f) => (
                        <FindingRow key={f.id} f={f} />
                      ))}
                    </ul>
                  </div>
                ),
            )}

            <div className="mt-8 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] p-5">
              <p className="text-sm font-bold text-amber-200">What this check can and cannot see</p>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{CHECKER_HONEST_COPY}</p>
            </div>

            <div className="glass mt-8 rounded-lg p-6">
              <h3 className="h-display text-lg">The full report, as a PDF</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                Every finding above with its evidence and what fixing it looks like, in one branded document you can
                hand to a client, a boss or your developer. It downloads the moment you give an email — the email
                lets the studio follow up once, personally, with anything this Lite check couldn't see.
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
                <label className="sr-only" htmlFor="tc-email">Email for the full report</label>
                <input
                  id="tc-email"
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
                  className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {gateState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  {gateState === 'done' ? 'Download the PDF again' : 'Get the full PDF report'}
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                We'll email nothing beyond this report and one personal follow-up — and
                nothing else unless you ask. Reply 'stop' to any email and we stop.
              </p>
              {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
              {gateState === 'done' && (
                <ReportShareButtons
                  report={buildReport()}
                  filename={`${reportFileStem(TOOL)}.pdf`}
                  summaryBullets={[
                    ...(outcome.score
                      ? [`Public-signals score ${outcome.score.pct}/100 (grade ${outcome.score.grade}) — ${outcome.score.found} of ${outcome.score.evaluable} checks that apply to the stack found.`]
                      : []),
                    ...found.map((f) => `Found: ${f.label}${f.ids.length ? ` (${f.ids.join(', ')})` : ''}`),
                    ...partial.map((f) => `Partly configured: ${f.label} — ${f.evidence}`),
                    ...notFound.map((f) => `Not found in public code: ${f.label}`),
                    ...outcome.duplicates,
                  ]}
                />
              )}
            </div>

            <ExportButtons
              tool={TOOL}
              onCsv={() => {
                downloadCsv(
                  `${reportFileStem(TOOL)}.csv`,
                  ['check', 'state', 'ids', 'evidence'],
                  outcome.findings.map((f) => [f.label, f.state, f.ids.join(' '), f.evidence]),
                );
              }}
              onCopy={async () => {
                const rep = buildReport();
                if (!rep) return;
                await copyText(
                  plainSummary(rep, [
                    ...(outcome.score
                      ? [`Public-signals score ${outcome.score.pct}/100 (grade ${outcome.score.grade}) — ${outcome.score.found} of ${outcome.score.evaluable} checks that apply to the stack found.`]
                      : []),
                    ...found.map((f) => `Found: ${f.label}${f.ids.length ? ` (${f.ids.join(', ')})` : ''}`),
                    ...partial.map((f) => `Partly configured: ${f.label} — ${f.evidence}`),
                    ...notFound.map((f) => `Not found in public code: ${f.label}`),
                    ...outcome.duplicates,
                  ]),
                );
              }}
            />
          </div>
        )}

        <RelatedNotes
          links={[
            { slug: 'emq-explained', anchor: 'If your check raises questions, start with match quality' },
            { slug: 'deduplication-explained', anchor: 'The discipline behind clean counts' },
            { slug: 'meta-capi-events-not-showing', anchor: 'When the events are not arriving at all' },
          ]}
        />

        <ToolCta servicePath="/services/capi" serviceLabel="See Server-Side Tracking & CAPI Setup" />
      </main>
      <Footer />
    </div>
  );
}
