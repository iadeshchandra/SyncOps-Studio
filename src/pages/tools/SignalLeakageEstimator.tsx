import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Mail } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import ExportButtons from '../../components/ExportButtons';
import ReportShareButtons from '../../components/ReportShareButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { LEAKAGE_HONEST_COPY, LEAKAGE_RATE_PRESETS, PUBLISHED_LOSS_RANGES } from '../../data/tools';
import { computeSignalLeakage } from '../../lib/signalLeakage';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const TOOL = 'signal-leakage-estimator';

const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const pct = (rate: number) => `${Math.round(rate * 100)}%`;

export default function SignalLeakageEstimator() {
  useConfigPageMeta('toolSignalLeakage');

  const [spend, setSpend] = useState('50000');
  const [roas, setRoas] = useState('2.4');
  const [rateId, setRateId] = useState('typical');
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

  const preset = LEAKAGE_RATE_PRESETS.find((p) => p.id === rateId) ?? LEAKAGE_RATE_PRESETS[1];
  const spendNum = Number(spend) || 0;
  const roasNum = Number(roas) || 0;

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: TOOL });
    }
  };

  const r = useMemo(
    () => computeSignalLeakage({ monthlySpend: spendNum, roas: roasNum, lossRate: preset.rate }),
    [spendNum, roasNum, preset.rate],
  );

  useEffect(() => {
    if (r.valid && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: TOOL });
    }
  }, [r.valid]);

  /** The lead record's honest label for the record (the Quote form's
   *  precedent: `domain` carries the form's label, not a measured
   *  score). The estimate is a model, not an assessment — so the lead
   *  is saved with score 0 / grade '—', exactly like a quote lead. */
  const leadLabel = `Spend ${money(spendNum)}/mo · ROAS ${roasNum}x · est. leakage ${money(r.leakage)}/mo`;

  const buildReport = (): ToolReport => ({
    tool: TOOL,
    title: 'Signal Leakage Estimate',
    subtitle: `At a ${pct(preset.rate)} assumed pixel loss (${preset.label}) — a model, not a measurement`,
    sections: [
      {
        heading: 'Your inputs',
        table: {
          head: ['Input', 'Value'],
          rows: [
            ['Monthly ad spend', money(spendNum)],
            ['Reported blended ROAS', `${roasNum}x`],
            ['Assumed pixel loss rate', `${pct(preset.rate)} (${preset.label})`],
          ],
        },
      },
      {
        heading: 'The estimate',
        table: {
          head: ['Result', 'Value'],
          rows: [
            ['Reported revenue / month', money(r.reportedRevenue)],
            ['Estimated true revenue / month', money(r.trueRevenue)],
            ['Estimated leakage / month', money(r.leakage)],
            ['Estimated leakage / year', money(r.leakageYear)],
            ['Leakage at 25% loss / month', money(r.bandLow)],
            ['Leakage at 35% loss / month', money(r.bandHigh)],
            ['Recoverable with server-side tracking / month', `${money(r.recoverableLow)}–${money(r.recoverableHigh)}`],
            ['Recoverable with server-side tracking / year', `${money(r.recoverableLowYear)}–${money(r.recoverableHighYear)}`],
          ],
        },
      },
      {
        heading: 'How this was calculated',
        lines: [
          'Reported revenue = ad spend × reported ROAS. The reported figure is treated as the captured share of reality: true revenue = reported ÷ (1 − loss rate), and leakage = true − reported. At a 30% loss, that is reported ÷ 0.70. Annual figures are the unrounded monthly figures × 12.',
          'Recoverable leakage = leakage × 30–50% — the share server-side tracking typically recovers. One honest limit: Meta and Google already model some of the missing conversions back into the reported ROAS, so the reported figure is not purely measured conversions and this model can overstate the true revenue. No correction factor is applied, because no public number says how much of the gap is already modelled back.',
        ],
      },
    ],
    scopeNote: LEAKAGE_HONEST_COPY,
    ctaLine:
      'Want the real number measured on your own accounts? A Deep Test verifies what your platforms actually receive — and Server-Side Tracking & CAPI Setup is the fix: syncopsstudio.web.app/services/deep-test · syncopsstudio.web.app/services/capi',
  });

  const gatedPdf = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    if (hasLeadThrottle(TOOL)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(buildReport());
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
      await downloadPdf(buildReport());
      trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your estimate is downloading. The studio may follow up once, personally, with anything this model could not see — no newsletter, no spam.',
      );
      return;
    }
    setGateState('saving');
    const saved = await saveLead({
      email: em,
      domain: leadLabel,
      score: 0,
      grade: '—',
      source: TOOL,
    });
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: TOOL });
    if (saved) pingLeadAlert('Signal Leakage Estimator', leadLabel, `Loss ${pct(preset.rate)} · leakage ${money(r.leakage)}/mo · ${money(r.leakageYear)}/yr`);
    if (saved) postLeadToBrevo({ email: em, source: TOOL, domain: leadLabel, score: 0, grade: '—' });
    if (saved) setLeadThrottle(TOOL);
    await downloadPdf(buildReport());
    trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your estimate is downloading. The studio may follow up once, personally, with anything this model could not see — no newsletter, no spam.'
        : 'Your estimate is downloading. (Your email could not be saved just now — the estimate is yours regardless.)',
    );
  };

  const sliderSpend = Math.min(500_000, Math.max(500, spendNum || 500));
  const sliderRoas = Math.min(5, Math.max(1, roasNum || 1));
  const missingPer100 = Math.round(preset.rate * 100);
  const trueRoas = r.valid && spendNum > 0 ? r.trueRevenue / spendNum : 0;

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · signal leakage estimator
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">How much revenue are your pixels failing to report?</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Your ad platforms only optimise on the conversions they receive — and browser pixels
          lose a share of them to Safari and Firefox tracking prevention, iOS privacy rules and
          ad blockers. Two numbers you already know — your ad spend and your reported ROAS —
          are enough to model what that missing share is worth. It is a model with its
          assumptions printed below, not a measurement of your store.
        </p>
        <p className="telemetry mt-3">Runs entirely in your browser</p>

        <div className="mt-10 grid gap-6 lg:grid-cols-5">
          <div className="glass rounded-lg p-6 lg:col-span-2">
            <h2 className="h-display text-lg">Your numbers</h2>

            <label htmlFor="sle-spend" className="label-dark mt-5 block">
              Monthly ad spend (USD): <span className="text-cyan-300">{money(spendNum)}</span>
            </label>
            <input
              id="sle-spend" type="range" min="500" max="500000" step="500" value={sliderSpend}
              className="mt-2 w-full accent-cyan-400"
              onChange={(e) => { markStarted(); setSpend(e.target.value); }}
            />
            <input
              id="sle-spend-num" type="number" min="0" step="500" className="input-dark mt-2" value={spend}
              aria-label="Monthly ad spend in USD (exact figure)"
              onChange={(e) => { markStarted(); setSpend(e.target.value); }}
            />
            <p className="mt-1 flex justify-between text-xs text-slate-400">
              <span>$500</span><span>$500,000</span>
            </p>

            <label htmlFor="sle-roas" className="label-dark mt-6 block">
              Reported blended ROAS: <span className="text-cyan-300">{roasNum}x</span>
            </label>
            <input
              id="sle-roas" type="range" min="1" max="5" step="0.1" value={sliderRoas}
              className="mt-2 w-full accent-cyan-400"
              onChange={(e) => { markStarted(); setRoas(e.target.value); }}
            />
            <input
              id="sle-roas-num" type="number" min="0" step="0.1" className="input-dark mt-2" value={roas}
              aria-label="Reported blended ROAS (exact figure)"
              onChange={(e) => { markStarted(); setRoas(e.target.value); }}
            />
            <p className="mt-1 flex justify-between text-xs text-slate-400">
              <span>1.0x — break-even</span><span>5.0x — high margin</span>
            </p>

            <p className="label-dark mt-6">How much do your pixels likely miss?</p>
            <div className="mt-2 flex flex-col gap-2" role="group" aria-label="Assumed pixel loss rate">
              {LEAKAGE_RATE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={rateId === p.id}
                  onClick={() => { markStarted(); setRateId(p.id); }}
                  className={`rounded-lg px-4 py-2 text-left text-sm font-semibold transition-colors ${
                    rateId === p.id
                      ? 'border border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                      : 'border border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">{preset.note}</p>
          </div>

          <div className="lg:col-span-3">
            <div className="glass rounded-lg p-6">
              <h2 className="h-display text-lg">The estimate</h2>
              {r.valid ? (
                <>
                  <div className="mt-5 grid gap-4 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">estimated leakage / mo</p>
                      <p className="h-display mt-2 text-2xl text-rose-300">{money(r.leakage)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">estimated true revenue / mo</p>
                      <p className="h-display mt-2 text-2xl text-emerald-300">{money(r.trueRevenue)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                      <p className="telemetry">reported revenue / mo</p>
                      <p className="h-display mt-2 text-2xl text-cyan-300">{money(r.reportedRevenue)}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm leading-relaxed text-slate-400">
                    For every 100 conversions that really happen, about{' '}
                    <strong className="text-slate-200">{missingPer100} are never reported</strong> at a{' '}
                    {pct(preset.rate)} loss — the platform optimises on the {100 - missingPer100} it can
                    see. Per year, the leak at this rate is{' '}
                    <strong className="text-slate-200">{money(r.leakageYear)}</strong>.
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">
                    Across the full 25–35% range, the same inputs leak{' '}
                    <strong className="text-slate-200">{money(r.bandLow)}–{money(r.bandHigh)} a month</strong>{' '}
                    ({money(r.bandLowYear)}–{money(r.bandHighYear)} a year) — the band is the honest
                    answer; the single figure above is just its middle, at the rate you picked.
                  </p>
                </>
              ) : (
                <p className="mt-4 text-sm text-slate-400">Enter your monthly ad spend and reported ROAS to see the estimate.</p>
              )}
            </div>

            {r.valid && (
              <div className="glass mt-6 rounded-lg p-6">
                <h2 className="h-display text-lg">What this means</h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                  The missing conversions do not just understate a report — they steer the budget.
                  The algorithm bids toward the buyers it can see, so spend drifts toward the
                  measurable instead of the profitable, and good campaigns get cut for looking
                  mediocre. The same maths, run backwards, says your real ROAS is nearer{' '}
                  <strong className="text-slate-200">{trueRoas.toFixed(1)}x</strong> than the reported{' '}
                  {roasNum}x — on this model, the gap is measurement, not media buying.
                </p>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                  The fix is not a better dashboard; it is verified server-side tracking, where
                  your own server reports each conversion to the platform directly. A{' '}
                  <Link to="/services/deep-test" className="font-semibold text-cyan-300 hover:text-cyan-200">
                    Deep Test
                  </Link>{' '}
                  measures the real gap on your own accounts first — what arrives, what is missing,
                  what is duplicated — before any rebuild is proposed.
                </p>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                  Of the {money(r.leakage)} leaking each month, server-side tracking typically recovers{' '}
                  <strong className="text-slate-200">
                    30–50% — {money(r.recoverableLow)}–{money(r.recoverableHigh)} a month
                  </strong>{' '}
                  ({money(r.recoverableLowYear)}–{money(r.recoverableHighYear)} a year).{' '}
                  <Link to="/tools/sgtm-cost-estimator" className="font-semibold text-cyan-300 hover:text-cyan-200">
                    Price the fix with the sGTM Cost Estimator
                  </Link>
                  .
                </p>
              </div>
            )}

            {r.valid && (
              <div className="glass mt-6 rounded-lg p-6">
                <h3 className="h-display text-lg">The full estimate, as a PDF</h3>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                  Your inputs, the full breakdown and the model behind it, in one branded document
                  you can hand to a partner, a boss or your media buyer. It downloads the moment you
                  give an email — the email lets the studio follow up once, personally, with
                  anything this model could not see.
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
                  <label className="sr-only" htmlFor="sle-email">Email for the full estimate</label>
                  <input
                    id="sle-email"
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
                    report={buildReport()}
                    filename={`${reportFileStem(TOOL)}.pdf`}
                    summaryBullets={[
                      `At a ${pct(preset.rate)} assumed pixel loss, about ${money(r.leakage)} of revenue a month never reaches the ad platforms — ${money(r.leakageYear)} a year.`,
                      `Reported revenue ${money(r.reportedRevenue)}/mo is the captured share; estimated true revenue is ${money(r.trueRevenue)}/mo. Across the 25–35% range the leak runs ${money(r.bandLow)}–${money(r.bandHigh)}/mo.`,
                      `Of the ${money(r.leakage)} leaking each month, server-side tracking typically recovers 30–50% — ${money(r.recoverableLow)}–${money(r.recoverableHigh)}/mo.`,
                    ]}
                  />
                )}
              </div>
            )}

            {r.valid && (
              <ExportButtons
                tool={TOOL}
                onCsv={() => {
                  downloadCsv(
                    `${reportFileStem(TOOL)}.csv`,
                    ['metric', 'value'],
                    [
                      ['Monthly ad spend (USD)', String(spendNum)],
                      ['Reported blended ROAS', `${roasNum}x`],
                      ['Assumed pixel loss rate', pct(preset.rate)],
                      ['Reported revenue / month (USD)', String(Math.round(r.reportedRevenue))],
                      ['Estimated true revenue / month (USD)', String(Math.round(r.trueRevenue))],
                      ['Estimated leakage / month (USD)', String(Math.round(r.leakage))],
                      ['Estimated leakage / year (USD)', String(Math.round(r.leakageYear))],
                      ['Leakage at 25% loss / month (USD)', String(Math.round(r.bandLow))],
                      ['Leakage at 35% loss / month (USD)', String(Math.round(r.bandHigh))],
                      ['Recoverable with server-side tracking / month (USD)', `${Math.round(r.recoverableLow)}-${Math.round(r.recoverableHigh)}`],
                      ['Recoverable with server-side tracking / year (USD)', `${Math.round(r.recoverableLowYear)}-${Math.round(r.recoverableHighYear)}`],
                    ],
                  );
                }}
                onCopy={async () => {
                  await copyText(
                    plainSummary(buildReport(), [
                      `At a ${pct(preset.rate)} assumed pixel loss, about ${money(r.leakage)} of revenue a month never reaches the ad platforms — ${money(r.leakageYear)} a year.`,
                      `Reported revenue ${money(r.reportedRevenue)}/mo is the captured share; estimated true revenue is ${money(r.trueRevenue)}/mo. Across the 25–35% range the leak runs ${money(r.bandLow)}–${money(r.bandHigh)}/mo.`,
                      `Of the ${money(r.leakage)} leaking each month, server-side tracking typically recovers 30–50% — ${money(r.recoverableLow)}–${money(r.recoverableHigh)}/mo.`,
                    ]),
                  );
                }}
              />
            )}

            <div className="glass mt-6 rounded-lg p-6">
              <h2 className="h-display text-lg">The model — nothing hidden</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-400">
                <li>
                  Browser pixels typically miss <strong className="text-slate-200">25–35% of conversions</strong> to
                  Safari/Firefox tracking prevention (ITP/ETP), iOS privacy rules and ad blockers. That
                  range is an industry estimate — the model&apos;s declared assumption, not a
                  measurement of your store.
                </li>
                <li>{PUBLISHED_LOSS_RANGES}</li>
                <li>
                  Reported revenue = ad spend × reported ROAS. The reported figure is treated as the{' '}
                  <strong className="text-slate-200">captured share</strong> of reality: if your platform
                  reports 70% of reality, reality is the reported number divided by 0.70. True
                  revenue = reported ÷ (1 − loss rate); leakage = true − reported.
                </li>
                <li>
                  One more honest limit — <strong className="text-slate-200">modelled conversions</strong>. Meta and
                  Google already model some of the missing conversions back into the reported ROAS, so the
                  reported figure is not purely measured conversions. This model treats reported revenue as
                  if every reported conversion were measured, so it can overstate the true revenue. No
                  correction factor is applied, because no public number says how much of the gap is already
                  modelled back.
                </li>
                <li>
                  Your real loss depends on your audience&apos;s browsers, devices and consent rates —
                  which is why the answer is a band, not a point. An audit measures your real number
                  on your own accounts; this calculator models it.
                </li>
              </ul>
            </div>
          </div>
        </div>

        <RelatedNotes
          links={[
            { slug: 'why-your-roas-fell', anchor: 'Why the loss shows up as falling ROAS' },
            { slug: 'emq-explained', anchor: 'Match quality: the other half of the signal problem' },
          ]}
        />

        <ToolCta servicePath="/services/capi" serviceLabel="See Server-Side Tracking & CAPI Setup" />
      </main>
      <Footer />
    </div>
  );
}
