import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Mail } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { PLATFORM_PRESETS, PUBLISHED_LOSS_RANGES } from '../../data/tools';
import { computeLostConversions } from '../../lib/lostConversions';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const num = (n: number) => Math.round(n).toLocaleString('en-US');

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays
 *  'lost-conversions-calculator' for analytics). */
const SOURCE = 'lost-conversions';

export default function LostConversionsCalculator() {
  useConfigPageMeta('toolLostConversions');

  const [platformId, setPlatformId] = useState('meta');
  const [orders, setOrders] = useState('1000');
  const [aov, setAov] = useState('60');
  const [adSpend, setAdSpend] = useState('');
  // The slider starts where the default platform's preset starts, so
  // the first load never shows a preset and a different number.
  const [missedPct, setMissedPct] = useState(Math.round(PLATFORM_PRESETS[0].missedShare * 100));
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

  const preset = PLATFORM_PRESETS.find((p) => p.id === platformId) ?? PLATFORM_PRESETS[0];

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'lost-conversions-calculator' });
    }
  };

  const pickPlatform = (id: string) => {
    markStarted();
    setPlatformId(id);
    const p = PLATFORM_PRESETS.find((x) => x.id === id);
    if (p) setMissedPct(Math.round(p.missedShare * 100));
  };

  const r = useMemo(
    () =>
      computeLostConversions({
        orders: Number(orders) || 0,
        aov: Number(aov) || 0,
        adSpend: Number(adSpend) || 0,
        missedShare: missedPct / 100,
      }),
    [orders, aov, adSpend, missedPct],
  );

  useEffect(() => {
    if (r.valid && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: 'lost-conversions-calculator' });
    }
  }, [r.valid]);

  const buildCalcReport = (): ToolReport => ({
    tool: 'lost-conversions-calculator',
    title: 'Lost-Conversions Estimate',
    subtitle: `For a store selling mainly through ${preset.label} at a ${missedPct}% missed-conversion rate`,
    sections: [
      {
        heading: 'Your inputs',
        table: {
          head: ['Input', 'Value'],
          rows: [
            ['Main ad platform', preset.label],
            ['Orders per month', num(Number(orders) || 0)],
            ['Average order value', money(Number(aov) || 0)],
            ['Conversions the platform misses', `${missedPct}%`],
            ...(r.blindSpend !== null ? [['Monthly ad spend', money(Number(adSpend) || 0)]] : []),
          ],
        },
      },
      {
        heading: 'The estimate',
        table: {
          head: ['Result', 'Value'],
          rows: [
            ['Invisible conversions / month', num(r.missed)],
            ['Recoverable conversions / month', `${num(r.recLow)}–${num(r.recHigh)}`],
            ['Recoverable revenue / month', `${money(r.revLow)}–${money(r.revHigh)}`],
            ['Recoverable revenue / year', `${money(r.yearlyLow)}–${money(r.yearlyHigh)}`],
            ...(r.blindSpend !== null
              ? [['Ad spend optimised blind / month', `About ${money(r.blindSpend)}`]]
              : []),
          ],
        },
      },
      {
        heading: 'How this was calculated',
        lines: [
          'Invisible conversions = orders × missed share. Recoverable = invisible × 30–50% — server-side tracking recovers a share of missed events, never all of them; any tool promising 100% recovery is inventing numbers. Recoverable revenue = recoverable conversions × average order value. ' +
            PUBLISHED_LOSS_RANGES,
        ],
      },
    ],
    scopeNote:
      'This is an estimate from the numbers entered, using the stated missed-share preset — not a measurement of your store. Your real figures depend on consent rates, browser mix and checkout setup; a full audit measures them on your store instead of estimating.',
    ctaLine:
      'Want the real numbers measured on your store? SyncOps Studio builds the server-side tracking that recovers these conversions — syncopsstudio.web.app/services/capi',
  });

  // The gated PDF — the same capture the Tracking Checker and Signal
  // Leakage Estimator use: an email unlocks the branded PDF, and the
  // lead is saved with the result in plain words (the
  // pixel-auditor-scan pattern). An estimate is never scored.
  const gatedPdf = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    const label = `${preset.label} · missed ${num(r.missed)}/mo · ${money(r.revLow)}–${money(r.revHigh)} recoverable/mo`;
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(buildCalcReport());
      trackEvent('report_exported', { tool: 'lost-conversions-calculator', format: 'pdf' });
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
      await downloadPdf(buildCalcReport());
      trackEvent('report_exported', { tool: 'lost-conversions-calculator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your estimate is downloading. The studio may follow up once, personally, with anything this estimate could not see — no newsletter, no spam.',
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
    if (saved) trackEvent('lead_captured', { tool: 'lost-conversions-calculator', source: SOURCE });
    if (saved) pingLeadAlert('Lost-Conversions Calculator', label, `Missed ${num(r.missed)}/mo · recoverable ${money(r.revLow)}–${money(r.revHigh)}/mo`);
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(buildCalcReport());
    trackEvent('report_exported', { tool: 'lost-conversions-calculator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your estimate is downloading. The studio may follow up once, personally, with anything this estimate could not see — no newsletter, no spam.'
        : 'Your estimate is downloading. (Your email could not be saved just now — the estimate is yours regardless.)',
    );
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · calculator
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">How many conversions are your ads not seeing?</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Safari and Firefox tracking prevention, ad blockers and consent refusals mean a share
          of your real orders never reaches Meta, Google or TikTok — so their algorithms
          optimise against a partial picture. This calculator estimates that invisible share
          and what server-side tracking could recover. It is an estimate with its formula
          printed below, not a measurement.
        </p>

        <div className="mt-10 grid gap-6 lg:grid-cols-5">
          <div className="glass rounded-lg p-6 lg:col-span-2">
            <h2 className="h-display text-lg">Your numbers</h2>

            <label htmlFor="lc-platform" className="label-dark mt-5 block">Main ad platform</label>
            <select
              id="lc-platform"
              className="input-dark"
              value={platformId}
              onChange={(e) => pickPlatform(e.target.value)}
            >
              {PLATFORM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">{preset.note}</p>

            <label htmlFor="lc-orders" className="label-dark mt-5 block">Orders per month</label>
            <input
              id="lc-orders" type="number" min="0" className="input-dark" value={orders}
              onChange={(e) => { markStarted(); setOrders(e.target.value); }}
            />

            <label htmlFor="lc-aov" className="label-dark mt-5 block">Average order value (USD)</label>
            <input
              id="lc-aov" type="number" min="0" className="input-dark" value={aov}
              onChange={(e) => { markStarted(); setAov(e.target.value); }}
            />

            <label htmlFor="lc-spend" className="label-dark mt-5 block">Monthly ad spend (USD, optional)</label>
            <input
              id="lc-spend" type="number" min="0" className="input-dark" value={adSpend}
              placeholder="e.g. 5000"
              onChange={(e) => { markStarted(); setAdSpend(e.target.value); }}
            />

            <label htmlFor="lc-missed" className="label-dark mt-6 block">
              Conversions the platform misses: <span className="text-cyan-300">{missedPct}%</span>
            </label>
            <input
              id="lc-missed" type="range" min="5" max="55" step="1" value={missedPct}
              className="w-full accent-cyan-400"
              onChange={(e) => { markStarted(); setMissedPct(Number(e.target.value)); }}
            />
            <p className="mt-1 flex justify-between text-xs text-slate-400">
              <span>5% — light loss</span><span>55% — TikTok-heavy traffic</span>
            </p>
          </div>

          <div className="lg:col-span-3">
            <div className="glass rounded-lg p-6">
              <h2 className="h-display text-lg">The estimate</h2>
              {r.valid ? (
                <>
                  <div className="mt-5 grid gap-4 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">invisible conversions / mo</p>
                      <p className="h-display mt-2 text-2xl text-rose-300">{num(r.missed)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">recoverable conversions / mo</p>
                      <p className="h-display mt-2 text-2xl text-cyan-300">{num(r.recLow)}–{num(r.recHigh)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">recoverable revenue / mo</p>
                      <p className="h-display mt-2 text-2xl text-emerald-300">{money(r.revLow)}–{money(r.revHigh)}</p>
                    </div>
                  </div>
                  {r.blindSpend !== null && (
                    <p className="mt-4 text-sm leading-relaxed text-slate-400">
                      At a {missedPct}% miss rate, roughly <strong className="text-slate-200">{money(r.blindSpend)}</strong> of
                      your monthly ad spend is being optimised against conversions the platform
                      cannot see — the algorithm is steering with part of the map missing.
                    </p>
                  )}
                  <p className="mt-4 text-sm leading-relaxed text-slate-400">
                    Per year, the recoverable range is <strong className="text-slate-200">{money(r.yearlyLow)}–{money(r.yearlyHigh)}</strong> —
                    against a one-time server-side build, not a subscription.
                  </p>
                </>
              ) : (
                <p className="mt-4 text-sm text-slate-400">Enter your monthly orders and average order value to see the estimate.</p>
              )}
            </div>

            {r.valid && (
              <>
                <div className="glass mt-6 rounded-lg p-6">
                  <h3 className="h-display text-lg">The full estimate, as a PDF</h3>
                  <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                    Your inputs, the full breakdown and the formula behind it, in one branded document
                    you can hand to a partner, a boss or your media buyer. It downloads the moment you
                    give an email — the email lets the studio follow up once, personally, with
                    anything this estimate could not see.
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
                    <label className="sr-only" htmlFor="lc-email">Email for the full estimate</label>
                    <input
                      id="lc-email"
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
                      {gateState === 'done' ? 'Download the PDF again' : 'Get the full PDF estimate'}
                    </button>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-500">
                    We&apos;ll email nothing beyond this estimate and one personal follow-up — and
                    nothing else unless you ask. Reply &apos;stop&apos; to any email and we stop.
                  </p>
                  {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
                  {gateState === 'done' && (
                    <ReportShareButtons
                      report={buildCalcReport()}
                      filename={`${reportFileStem('lost-conversions-calculator')}.pdf`}
                      summaryBullets={[
                        `${num(r.missed)} conversions a month never reach ${preset.label} at a ${missedPct}% miss rate.`,
                        `Recoverable with server-side tracking: ${num(r.recLow)}–${num(r.recHigh)} conversions, worth ${money(r.revLow)}–${money(r.revHigh)} a month (${money(r.yearlyLow)}–${money(r.yearlyHigh)} a year).`,
                        ...(r.blindSpend !== null
                          ? [`About ${money(r.blindSpend)} of monthly ad spend is optimised against conversions the platform cannot see.`]
                          : []),
                      ]}
                    />
                  )}
                </div>
                <ExportButtons
                  tool="lost-conversions-calculator"
                  onCsv={() => {
                  downloadCsv(
                    `${reportFileStem('lost-conversions-calculator')}.csv`,
                    ['metric', 'value'],
                    [
                      ['Platform', preset.label],
                      ['Orders per month', orders],
                      ['Average order value (USD)', aov],
                      ['Missed share', `${missedPct}%`],
                      ['Invisible conversions / month', String(Math.round(r.missed))],
                      ['Recoverable conversions / month', `${Math.round(r.recLow)}-${Math.round(r.recHigh)}`],
                      ['Recoverable revenue / month (USD)', `${Math.round(r.revLow)}-${Math.round(r.revHigh)}`],
                      ['Recoverable revenue / year (USD)', `${Math.round(r.yearlyLow)}-${Math.round(r.yearlyHigh)}`],
                      ...(r.blindSpend !== null ? [['Ad spend optimised blind / month (USD)', String(Math.round(r.blindSpend))]] : []),
                    ],
                  );
                }}
                onCopy={async () => {
                  await copyText(
                    plainSummary(buildCalcReport(), [
                      `${num(r.missed)} conversions a month never reach ${preset.label} at a ${missedPct}% miss rate.`,
                      `Recoverable with server-side tracking: ${num(r.recLow)}–${num(r.recHigh)} conversions, worth ${money(r.revLow)}–${money(r.revHigh)} a month (${money(r.yearlyLow)}–${money(r.yearlyHigh)} a year).`,
                      ...(r.blindSpend !== null
                        ? [`About ${money(r.blindSpend)} of monthly ad spend is optimised against conversions the platform cannot see.`]
                        : []),
                    ]),
                  );
                }}
              />
              </>
            )}

            <div className="glass mt-6 rounded-lg p-6">
              <h2 className="h-display text-lg">The formula — nothing hidden</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-400">
                <li>Invisible conversions = orders × missed share ({missedPct}% above). Each platform preset starts at the low end of its published loss range.</li>
                <li>{PUBLISHED_LOSS_RANGES}</li>
                <li>Recoverable = invisible × <strong className="text-slate-200">30–50%</strong>. Server-side tracking recovers a share of missed events — never all of them, and any tool promising 100% recovery is inventing numbers.</li>
                <li>Recoverable revenue = recoverable conversions × average order value.</li>
                <li>Your real numbers will differ: consent rates, browser mix and checkout setup all move them. A full audit measures them on your store instead of estimating.</li>
              </ul>
            </div>
          </div>
        </div>

        <RelatedNotes
          links={[
            { slug: 'why-your-roas-fell', anchor: 'Why the loss shows up as falling ROAS' },
          ]}
        />

        <ToolCta servicePath="/services/capi" serviceLabel="See Server-Side Tracking & CAPI Setup" />
      </main>
      <Footer />
    </div>
  );
}
