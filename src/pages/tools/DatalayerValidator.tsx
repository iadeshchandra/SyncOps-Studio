import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, Mail, XCircle } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { GA4_SPEC_SOURCE } from '../../data/tools';
import { validateDataLayer, type Severity } from '../../lib/datalayerValidator';

const GOOD_SAMPLE = `dataLayer.push({
  event: "purchase",
  ecommerce: {
    transaction_id: "T-1042",
    value: 74.98,
    currency: "USD",
    items: [
      { item_id: "SKU-100", item_name: "Trail Shoes", price: 34.99, quantity: 2 },
      { item_id: "SKU-205", item_name: "Wool Socks", price: 5.00, quantity: 1 }
    ]
  }
});`;

const BROKEN_SAMPLE = `dataLayer.push({
  event: "purchase",
  ecommerce: {
    value: "129.00",
    currency: "usd",
    items: [
      { item_name: "Leather Wallet", price: "59.00", quantity: 1 },
      { price: 70.00, quantity: 1 }
    ]
  }
});`;

const SEVERITY_STYLE: Record<Severity, { icon: typeof XCircle; classes: string; label: string }> = {
  error: { icon: XCircle, classes: 'border-rose-400/30 bg-rose-400/10 text-rose-200', label: 'Error' },
  warning: { icon: AlertTriangle, classes: 'border-amber-400/30 bg-amber-400/10 text-amber-200', label: 'Warning' },
  note: { icon: Info, classes: 'border-sky-400/30 bg-sky-400/10 text-sky-200', label: 'Note' },
};

function buildValidatorReport(result: NonNullable<ReturnType<typeof validateDataLayer>>, verdictText: string): ToolReport {
  return {
    tool: 'datalayer-validator',
    title: 'GA4 dataLayer Validation Report',
    subtitle: `Verdict: ${verdictText} — ${result.events.length} event(s) checked · ${result.errors} errors · ${result.warnings} warnings · ${result.notes} note${result.notes === 1 ? '' : 's'}`,
    sections: result.events.map((ev) => ({
      heading: `Event: ${ev.name}`,
      table: {
        head: ['Severity', 'Finding', 'What it means'],
        rows: ev.findings.map((f) => [f.severity.toUpperCase(), f.title, f.detail]),
      },
    })),
    scopeNote:
      'This report checks the event exactly as pasted against Google’s GA4 ecommerce specification. It cannot prove the event fires on your live checkout, fires only once, or reaches GA4 and the ad platforms — that requires a live test order watched in GA4 DebugView and each platform’s test tools.',
    ctaLine:
      'Want this verified on your live checkout? SyncOps Studio’s Analytics & Pixel Setup includes a full dataLayer and GA4 ecommerce audit on real test orders — syncopsstudio.web.app/services/analytics',
  };
}

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by. */
const SOURCE = 'datalayer-validator';

export default function DatalayerValidator() {
  useConfigPageMeta('toolDatalayerValidator');
  const [input, setInput] = useState('');
  const [submitted, setSubmitted] = useState<string | null>(null);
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
  const startedRef = useRef(false);
  const completedRef = useRef(false);

  const result = useMemo(() => (submitted ? validateDataLayer(submitted) : null), [submitted]);

  const markStarted = () => {
    if (!startedRef.current) {
      startedRef.current = true;
      trackEvent('tool_started', { tool: 'datalayer-validator' });
    }
  };

  const run = (text: string) => {
    markStarted();
    setSubmitted(text);
    if (!completedRef.current && text.trim()) {
      completedRef.current = true;
      trackEvent('tool_completed', { tool: 'datalayer-validator' });
    }
  };

  const verdict = result
    ? result.parseError
      ? null
      : result.errors > 0
        ? { text: 'Problems found', classes: 'text-rose-300' }
        : result.warnings > 0
          ? { text: 'Valid, with warnings', classes: 'text-amber-300' }
          : { text: 'Matches the specification', classes: 'text-emerald-300' }
    : null;

  // The gated PDF — the same capture the Tracking Checker and Signal
  // Leakage Estimator use: an email unlocks the branded PDF, and the
  // lead is saved with the result in plain words (the
  // pixel-auditor-scan pattern). A validation is never scored.
  const gatedPdf = async () => {
    if (!result || result.parseError) return;
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    const label = `${result.events.map((e) => e.name).join(', ') || 'event'} · ${verdict?.text ?? 'checked'} · ${result.errors} errors · ${result.warnings} warnings`;
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(buildValidatorReport(result, verdict?.text ?? ''));
      trackEvent('report_exported', { tool: 'datalayer-validator', format: 'pdf' });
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
      await downloadPdf(buildValidatorReport(result, verdict?.text ?? ''));
      trackEvent('report_exported', { tool: 'datalayer-validator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your validation is downloading. The studio may follow up once, personally, with anything this check could not see — no newsletter, no spam.',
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
    if (saved) trackEvent('lead_captured', { tool: 'datalayer-validator', source: SOURCE });
    if (saved) pingLeadAlert('GA4 dataLayer Validator', label, `${verdict?.text ?? 'checked'} · ${result.errors} errors · ${result.warnings} warnings`);
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(buildValidatorReport(result, verdict?.text ?? ''));
    trackEvent('report_exported', { tool: 'datalayer-validator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your validation is downloading. The studio may follow up once, personally, with anything this check could not see — no newsletter, no spam.'
        : 'Your validation is downloading. (Your email could not be saved just now — the validation is yours regardless.)',
    );
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · validator
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">GA4 dataLayer Validator</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Paste a <code className="rounded bg-white/5 px-1.5 py-0.5 text-[0.9em] text-slate-200">dataLayer.push(…)</code> from
          your site — a purchase, an add_to_cart, any ecommerce event — and see it checked line by line against Google's GA4
          ecommerce specification. Everything runs in your browser: nothing you paste is sent anywhere or stored.
        </p>

      <div className="glass mt-8 rounded-lg p-6">
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => { setInput(GOOD_SAMPLE); run(GOOD_SAMPLE); }}
            className="rounded-md border border-emerald-400/40 px-4 py-2 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-400/10"
          >
            Try a correct purchase
          </button>
          <button
            type="button"
            onClick={() => { setInput(BROKEN_SAMPLE); run(BROKEN_SAMPLE); }}
            className="rounded-md border border-rose-400/40 px-4 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-400/10"
          >
            Try a broken one
          </button>
        </div>

        <label className="mt-6 block">
          <span className="text-sm font-medium text-slate-300">Your dataLayer event</span>
          <textarea
            value={input}
            onChange={(e) => { setInput(e.target.value); markStarted(); }}
            rows={12}
            spellCheck={false}
            placeholder={'dataLayer.push({ event: "purchase", ecommerce: { … } })'}
            className="mt-2 w-full rounded-lg border border-white/10 bg-slate-900/70 p-4 font-mono text-base leading-relaxed text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-400/50"
          />
        </label>
        <button
          type="button"
          onClick={() => run(input)}
          disabled={!input.trim()}
          className="btn-primary mt-4"
        >
          Validate this event
        </button>
      </div>

      {result && (
        <div className="mt-10">
          {result.parseError ? (
            <div className="rounded-lg border border-rose-400/30 bg-rose-400/10 p-5 text-sm leading-relaxed text-rose-100">
              {result.parseError}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <p className={`inline-flex items-center gap-2 text-lg font-bold ${verdict?.classes ?? ''}`}>
                  {result.errors === 0 && result.warnings === 0
                    ? <CheckCircle2 className="h-5 w-5" />
                    : <AlertTriangle className="h-5 w-5" />}
                  {verdict?.text}
                </p>
                <p className="text-sm text-slate-400">
                  {result.events.length} event{result.events.length === 1 ? '' : 's'} checked · {result.errors} errors ·{' '}
                  {result.warnings} warnings · {result.notes} note{result.notes === 1 ? '' : 's'}
                </p>
              </div>

              <div className="mt-6 space-y-6">
                {result.events.map((ev, i) => (
                  <div key={i} className="glass rounded-lg p-5">
                    <h2 className="font-mono text-sm font-bold text-white">{ev.name}</h2>
                    <ul className="mt-4 space-y-3">
                      {ev.findings.map((f, j) => {
                        const s = SEVERITY_STYLE[f.severity];
                        const Icon = s.icon;
                        return (
                          <li key={j} className={`rounded-lg border p-4 ${s.classes}`}>
                            <p className="flex items-center gap-2 text-sm font-bold">
                              <Icon className="h-4 w-4 shrink-0" />
                              {s.label} — {f.title}
                            </p>
                            <p className="mt-1.5 text-sm leading-relaxed opacity-90">{f.detail}</p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>

              <p className="mt-6 text-sm leading-relaxed text-slate-400">
                What this proves, honestly: the event <em>as pasted</em> matches the specification. It cannot prove the
                event actually fires on your live checkout, fires only once, or reaches GA4 and the ad platforms — that
                takes a live test order, which is exactly what our audits do.
              </p>

              <div className="glass mt-6 rounded-lg p-6">
                <h3 className="h-display text-lg">The full validation, as a PDF</h3>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                  Every event, every finding and what each one means, in one branded document you
                  can hand to a partner, a boss or your media buyer. It downloads the moment you
                  give an email — the email lets the studio follow up once, personally, with
                  anything this check could not see.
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
                  <label className="sr-only" htmlFor="dv-email">Email for the full validation</label>
                  <input
                    id="dv-email"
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
                    report={buildValidatorReport(result, verdict?.text ?? '')}
                    filename={`${reportFileStem('datalayer-validator')}.pdf`}
                    summaryBullets={[
                      `Verdict: ${verdict?.text} — ${result.events.length} event(s) checked, ${result.errors} errors, ${result.warnings} warnings.`,
                      ...result.events.flatMap((ev) =>
                        ev.findings.filter((f) => f.severity !== 'note').map((f) => `${ev.name}: ${f.title}`),
                      ).slice(0, 8),
                    ]}
                  />
                )}
              </div>

              <ExportButtons
                tool="datalayer-validator"
                onCsv={() => {
                  const rows: string[][] = [];
                  result.events.forEach((ev) =>
                    ev.findings.forEach((f) => rows.push([ev.name, f.severity, f.title, f.detail])),
                  );
                  downloadCsv(`${reportFileStem('datalayer-validator')}.csv`, ['event', 'severity', 'finding', 'detail'], rows);
                }}
                onCopy={async () => {
                  const rep = buildValidatorReport(result, verdict?.text ?? '');
                  const bullets = [
                    `Verdict: ${verdict?.text} — ${result.events.length} event(s) checked, ${result.errors} errors, ${result.warnings} warnings.`,
                    ...result.events.flatMap((ev) =>
                      ev.findings.filter((f) => f.severity !== 'note').map((f) => `${ev.name}: ${f.title}`),
                    ).slice(0, 8),
                  ];
                  await copyText(plainSummary(rep, bullets));
                }}
              />
            </>
          )}
        </div>
      )}

      <p className="mt-10 text-xs text-slate-400">{GA4_SPEC_SOURCE}</p>

      <RelatedNotes
        links={[
          { slug: 'deduplication-explained', anchor: 'Why one ID per event matters' },
          { slug: 'ga4-google-ads-conversions-dont-match', anchor: 'When GA4 and Google Ads disagree' },
        ]}
      />

      <ToolCta servicePath="/services/analytics" serviceLabel="See Analytics & Pixel Setup" />
      </main>
      <Footer />
    </div>
  );
}
