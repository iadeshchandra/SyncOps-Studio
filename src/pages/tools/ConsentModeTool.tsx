import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, HelpCircle, Loader2, Mail, XCircle } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { CONSENT_SPEC_SOURCE } from '../../data/tools';
import {
  analyseConsent,
  generateConsentSnippets,
  type ConsentAnalysis,
  type ConsentSeverity,
} from '../../lib/consentMode';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const CORRECT_SAMPLE = `<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }

  gtag('consent', 'default', {
    ad_storage: 'denied',
    analytics_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: 500
  });

  gtag('js', new Date());
  gtag('config', 'G-XXXXXXXXXX');

  function grantConsent() {
    gtag('consent', 'update', {
      ad_storage: 'granted',
      analytics_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted'
    });
  }
</script>`;

const BROKEN_SAMPLE = `<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() { dataLayer.push(arguments); }

  gtag('js', new Date());
  gtag('config', 'G-XXXXXXXXXX');

  // Added later by the banner plugin — only the two original keys,
  // granted to everyone, and set after the config already fired.
  gtag('consent', 'default', {
    ad_storage: 'granted',
    analytics_storage: 'granted'
  });
</script>`;

const SEVERITY_STYLE: Record<ConsentSeverity, { icon: typeof XCircle; cls: string; label: string }> = {
  error: { icon: XCircle, cls: 'border-rose-800/60 bg-rose-950/30 text-rose-200', label: 'Error' },
  warning: { icon: AlertTriangle, cls: 'border-amber-800/60 bg-amber-950/30 text-amber-200', label: 'Warning' },
  note: { icon: HelpCircle, cls: 'border-slate-700/60 bg-slate-900/40 text-slate-300', label: 'Note' },
};

function buildReport(a: ConsentAnalysis): ToolReport {
  const verdictLine =
    a.verdict === 'clean'
      ? 'Matches the Consent Mode v2 specification'
      : a.verdict === 'warnings'
        ? 'Valid, with warnings'
        : a.verdict === 'problems'
          ? 'Problems found'
          : 'No Consent Mode code found';
  return {
    tool: 'consent-mode-checker',
    title: 'Consent Mode v2 check',
    subtitle: `${verdictLine} — ${a.errors} errors · ${a.warnings} warnings · ${a.notes} notes`,
    sections: [
      {
        heading: 'Findings',
        table: {
          head: ['Severity', 'Finding', 'What it means'],
          rows: a.findings.map((f) => [f.severity, f.title, f.fix ? `${f.detail} Fix: ${f.fix}` : f.detail]),
        },
      },
    ],
    scopeNote:
      'This check reads only the code that was pasted into the tool. Consent set by a banner platform, a GTM template or another file is not visible to it, and findings say so where that matters. It is a static read of the snippet — not a legal opinion on your consent setup.',
    ctaLine: 'Want the studio to set up Consent Mode v2 properly? See Analytics & Pixel Setup at syncopsstudio.web.app/services/analytics',
  };
}

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by. */
const SOURCE = 'consent-mode-checker';

export default function ConsentModeTool() {
  useConfigPageMeta('toolConsentChecker');
  const [tab, setTab] = useState<'check' | 'generate'>('check');
  const [input, setInput] = useState('');
  const [analysis, setAnalysis] = useState<ConsentAnalysis | null>(null);
  const [posture, setPosture] = useState<'eea' | 'denied'>('eea');
  const [waitMs, setWaitMs] = useState(500);
  const [copied, setCopied] = useState('');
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

  const snippets = useMemo(() => generateConsentSnippets({ posture, waitForUpdate: waitMs }), [posture, waitMs]);

  const run = (text: string) => {
    trackEvent('tool_started', { tool: 'consent-mode-checker' });
    const result = analyseConsent(text);
    setAnalysis(result);
    trackEvent('tool_completed', {
      tool: 'consent-mode-checker',
      errors: result.errors,
      warnings: result.warnings,
    });
  };

  const doCopy = async (label: string, text: string) => {
    await copyText(text);
    setCopied(label);
    window.setTimeout(() => setCopied(''), 2000);
  };

  // The gated PDF — the same capture the Tracking Checker and Signal
  // Leakage Estimator use: an email unlocks the branded PDF, and the
  // lead is saved with the result in plain words (the
  // pixel-auditor-scan pattern). A static check is never scored. The
  // Generate tab has no check result to gate, so capture lives on the
  // Check tab only.
  const gatedPdf = async () => {
    if (!analysis) return;
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    const verdictLine =
      analysis.verdict === 'clean'
        ? 'Matches the specification'
        : analysis.verdict === 'warnings'
          ? 'Valid, with warnings'
          : analysis.verdict === 'problems'
            ? 'Problems found'
            : 'No Consent Mode code found';
    const label = `Consent Mode v2 · ${verdictLine} · ${analysis.errors} errors · ${analysis.warnings} warnings`;
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(buildReport(analysis));
      trackEvent('report_exported', { tool: 'consent-mode-checker', format: 'pdf' });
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
      await downloadPdf(buildReport(analysis));
      trackEvent('report_exported', { tool: 'consent-mode-checker', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your check is downloading. The studio may follow up once, personally, with anything this check could not see — no newsletter, no spam.',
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
    if (saved) trackEvent('lead_captured', { tool: 'consent-mode-checker', source: SOURCE });
    if (saved) pingLeadAlert('Consent Mode v2 Checker', label, `${verdictLine} · ${analysis.errors} errors · ${analysis.warnings} warnings`);
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(buildReport(analysis));
    trackEvent('report_exported', { tool: 'consent-mode-checker', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your check is downloading. The studio may follow up once, personally, with anything this check could not see — no newsletter, no spam.'
        : 'Your check is downloading. (Your email could not be saved just now — the check is yours regardless.)',
    );
  };

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const verdictBanner = analysis && {
    problems: {
      cls: 'border-rose-800/60 bg-rose-950/30',
      title: 'Problems found',
      line: `${plural(analysis.errors, 'error')} · ${plural(analysis.warnings, 'warning')} · ${plural(analysis.notes, 'note')}`,
    },
    warnings: {
      cls: 'border-amber-800/60 bg-amber-950/30',
      title: 'Valid, with warnings',
      line: `No errors · ${plural(analysis.warnings, 'warning')} · ${plural(analysis.notes, 'note')}`,
    },
    clean: {
      cls: 'border-emerald-800/60 bg-emerald-950/30',
      title: 'Matches the Consent Mode v2 specification',
      line: `No errors · no warnings · ${plural(analysis.notes, 'note')}`,
    },
    none: {
      cls: 'border-rose-800/60 bg-rose-950/30',
      title: 'No Consent Mode code found',
      line: 'The paste contains no gtag consent call this checker can read.',
    },
  }[analysis.verdict];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-24 pt-16 sm:px-6">
        <p className="eyebrow">Free tool · Consent Mode v2</p>
        <h1 className="h-display mt-3 max-w-3xl text-4xl sm:text-5xl">Consent Mode v2 Checker &amp; Generator</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Since March 2024, Google requires four consent signals for ads features in the EEA — and the two new
          ones (<span className="font-mono text-slate-200">ad_user_data</span> and{' '}
          <span className="font-mono text-slate-200">ad_personalization</span>) are missing from most snippets we
          audit. Paste yours to check it, or generate a correct one.
        </p>
        <p className="telemetry mt-3">Runs entirely in your browser — your code never leaves this page</p>

        <div className="mt-8 flex gap-2">
          {(
            [
              ['check', 'Check my code'],
              ['generate', 'Generate my code'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={
                tab === key
                  ? 'rounded-md bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950'
                  : 'rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500'
              }
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'check' && (
          <div className="mt-6">
            <div className="glass rounded-lg p-6">
              <label htmlFor="consent-input" className="label-dark">
                Paste your consent snippet (from your banner, theme or GTM template)
              </label>
              <textarea
                id="consent-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={12}
                spellCheck={false}
                placeholder={"gtag('consent', 'default', {\n  ad_storage: 'denied',\n  ...\n});"}
                className="mt-2 w-full rounded-md border border-slate-700 bg-slate-950/80 px-3.5 py-3 font-mono text-[13px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-emerald-600 focus:outline-none"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => run(input)}
                  className="rounded-md bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  Check this snippet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInput(CORRECT_SAMPLE);
                    run(CORRECT_SAMPLE);
                  }}
                  className="rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
                >
                  Try a correct snippet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInput(BROKEN_SAMPLE);
                    run(BROKEN_SAMPLE);
                  }}
                  className="rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
                >
                  Try a broken one
                </button>
              </div>
            </div>

            {analysis && verdictBanner && (
              <div className="mt-6 space-y-4">
                <div className={`rounded-lg border p-5 ${verdictBanner.cls}`}>
                  <p className="h-display text-xl text-slate-50">{verdictBanner.title}</p>
                  <p className="telemetry mt-1">{verdictBanner.line}</p>
                </div>
                {analysis.findings.map((f, i) => {
                  const S = SEVERITY_STYLE[f.severity];
                  const Icon = S.icon;
                  return (
                    <div key={i} className={`rounded-lg border p-5 ${S.cls}`}>
                      <div className="flex items-start gap-3">
                        <Icon className="mt-0.5 h-5 w-5 shrink-0" />
                        <div>
                          <p className="font-semibold text-slate-50">
                            <span className="telemetry mr-2 opacity-80">{S.label}</span>
                            {f.title}
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{f.detail}</p>
                          {f.fix && (
                            <p className="mt-2 text-sm leading-relaxed text-slate-200">
                              <span className="font-semibold text-emerald-300">Fix: </span>
                              {f.fix}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="glass mt-6 rounded-lg p-6">
                  <h3 className="h-display text-lg">The full check, as a PDF</h3>
                  <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                    Every finding and its fix, in one branded document you can hand to a partner, a
                    boss or your media buyer. It downloads the moment you give an email — the email
                    lets the studio follow up once, personally, with anything this check could not see.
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
                    <label className="sr-only" htmlFor="cm-email">Email for the full check</label>
                    <input
                      id="cm-email"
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
                    We&apos;ll email nothing beyond this report and one personal follow-up — and
                    nothing else unless you ask. Reply &apos;stop&apos; to any email and we stop.
                  </p>
                  {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
                  {gateState === 'done' && (
                    <ReportShareButtons
                      report={buildReport(analysis)}
                      filename={`${reportFileStem('consent-mode-checker')}.pdf`}
                      summaryBullets={[
                        `Verdict: ${buildReport(analysis).subtitle}`,
                        ...analysis.findings
                          .filter((f) => f.severity !== 'note')
                          .map((f) => f.title)
                          .slice(0, 8),
                      ]}
                    />
                  )}
                </div>
                <ExportButtons
                  tool="consent-mode-checker"
                  onCsv={() => {
                    downloadCsv(
                      `${reportFileStem('consent-mode-checker')}.csv`,
                      ['severity', 'finding', 'detail', 'fix'],
                      analysis.findings.map((f) => [f.severity, f.title, f.detail, f.fix ?? '']),
                    );
                  }}
                  onCopy={async () => {
                    const rep = buildReport(analysis);
                    const bullets = [
                      `Verdict: ${rep.subtitle}`,
                      ...analysis.findings
                        .filter((f) => f.severity !== 'note')
                        .map((f) => f.title)
                        .slice(0, 8),
                    ];
                    await copyText(plainSummary(rep, bullets));
                  }}
                />
              </div>
            )}

            <div className="mt-6 rounded-lg border border-amber-800/50 bg-amber-950/20 p-5">
              <p className="flex items-center gap-2 font-semibold text-amber-200">
                <AlertTriangle className="h-4 w-4" /> What this checker can and cannot see
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                It reads only the code you paste. If your banner platform or a GTM template sets consent from
                another file, that code is invisible here — findings say "not in this paste" where that matters.
                A clean result means the snippet matches Google's v2 specification; it is not a legal opinion on
                whether your banner collects consent correctly.
              </p>
              <p className="telemetry mt-3">{CONSENT_SPEC_SOURCE}</p>
            </div>
          </div>
        )}

        {tab === 'generate' && (
          <div className="mt-6 space-y-6">
            <div className="glass rounded-lg p-6">
              <p className="label-dark">Who visits your site?</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setPosture('eea')}
                  className={`rounded-md border p-4 text-left transition-colors ${posture === 'eea' ? 'border-emerald-600 bg-emerald-950/30' : 'border-slate-700 bg-slate-900/40 hover:border-slate-500'}`}
                >
                  <span className="font-semibold text-slate-50">EEA / UK + the rest of the world</span>
                  <span className="mt-1 block text-sm text-slate-400">
                    Denied by default for EEA + UK visitors, granted elsewhere — the standard v2 pattern.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPosture('denied')}
                  className={`rounded-md border p-4 text-left transition-colors ${posture === 'denied' ? 'border-emerald-600 bg-emerald-950/30' : 'border-slate-700 bg-slate-900/40 hover:border-slate-500'}`}
                >
                  <span className="font-semibold text-slate-50">Denied everywhere until the visitor chooses</span>
                  <span className="mt-1 block text-sm text-slate-400">
                    The strictest posture — nothing is granted until the banner sends an update.
                  </span>
                </button>
              </div>
              <label htmlFor="wait-ms" className="label-dark mt-6 block">
                wait_for_update (milliseconds tags pause for the banner's answer)
              </label>
              <input
                id="wait-ms"
                type="number"
                min={0}
                max={5000}
                step={100}
                value={waitMs}
                onChange={(e) => setWaitMs(Number(e.target.value))}
                className="mt-2 w-40 rounded-md border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 font-mono text-sm text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
              <p className="mt-2 text-sm text-slate-400">500 is the common setting.</p>
            </div>

            {[
              {
                label: '1 · The default — place before GTM and any gtag config',
                text: snippets.defaultSnippet,
                key: 'default',
              },
              { label: '2 · The update — call from your banner’s buttons', text: snippets.updateSnippet, key: 'update' },
            ].map((block) => (
              <div key={block.key} className="glass rounded-lg p-6">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold text-slate-50">{block.label}</p>
                  <button
                    type="button"
                    onClick={() => doCopy(block.key, block.text)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/60 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-500"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied === block.key ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="mt-3 overflow-x-auto rounded-md border border-slate-800 bg-slate-950/80 p-4 font-mono text-[12.5px] leading-relaxed text-slate-200">
                  {block.text}
                </pre>
              </div>
            ))}

            <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-5">
              <p className="flex items-center gap-2 font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4" /> Verified against the checker above
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                This exact output is part of the tool's golden test battery — every release re-checks that the
                generated code passes the checker with a clean verdict. Paste it into the Check tab yourself to
                see the verdict.
              </p>
            </div>
          </div>
        )}

        <ToolCta servicePath="/services/analytics" serviceLabel="See Analytics & Pixel Setup" />
      </main>
      <Footer />
    </div>
  );
}
