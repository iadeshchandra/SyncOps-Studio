import { useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import ExportButtons from '../../components/ExportButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { DEFAULT_REQUESTS_PER_SESSION, SGTM_PRICING_SOURCE } from '../../data/tools';
import { estimateSgtm, requestsFromSessions } from '../../lib/sgtmCost';
import { copyText, downloadCsv, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const fmt = (n: number) => n.toLocaleString('en-US');
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

export default function SgtmCostEstimator() {
  useConfigPageMeta('toolSgtmEstimator');
  const [mode, setMode] = useState<'sessions' | 'requests'>('sessions');
  const [sessions, setSessions] = useState(20_000);
  const [perSession, setPerSession] = useState(DEFAULT_REQUESTS_PER_SESSION);
  const [directRequests, setDirectRequests] = useState(500_000);
  const startedRef = useRef(false);

  const requests = mode === 'sessions' ? requestsFromSessions(sessions, perSession) : Math.max(0, Math.round(directRequests) || 0);
  const est = useMemo(() => estimateSgtm(requests), [requests]);

  const touch = () => {
    if (!startedRef.current) {
      startedRef.current = true;
      trackEvent('tool_started', { tool: 'sgtm-cost-estimator' });
      trackEvent('tool_completed', { tool: 'sgtm-cost-estimator' });
    }
  };

  const verdict =
    est.stape.custom
      ? 'Above 20 million requests a month, Stape moves to a custom quote — and at that scale Google Cloud Run’s mostly-fixed cost (about $135/month for the recommended setup, before any volume-based extras) usually wins. Get both quotes in writing.'
      : est.cheaper === 'stape'
        ? `At ${fmt(requests)} requests a month, managed hosting (Stape) is the cheaper route — ${usd(est.stape.monthlyUsd ?? 0)}/month against about ${usd(est.cloudRun.productionUsd)}/month for Google’s recommended Cloud Run setup — and someone else runs the servers.`
        : `At ${fmt(requests)} requests a month, the maths flips: Stape's ${est.stape.plan} plan (${usd(est.stape.monthlyUsd ?? 0)}/month) costs more than Google's recommended Cloud Run setup (about ${usd(est.cloudRun.productionUsd)}/month, mostly fixed). Cloud Run asks more of you — it is your server to maintain.`;

  const report: ToolReport = {
    tool: 'sgtm-cost-estimator',
    title: 'Server-side GTM hosting estimate',
    subtitle: `${fmt(requests)} container requests / month`,
    sections: [
      {
        heading: 'The two routes',
        table: {
          head: ['Route', 'Plan / setup', 'Monthly cost'],
          rows: [
            [
              'Stape (managed)',
              est.stape.custom ? 'Custom (over 20M requests)' : `${est.stape.plan} — up to its request allowance`,
              est.stape.custom ? 'Quoted' : `${usd(est.stape.monthlyUsd ?? 0)} billed monthly · ${usd(est.stape.annualMonthlyUsd ?? 0)} billed annually`,
            ],
            ['Google Cloud Run (self-hosted)', 'Test setup — 1 server', `~${usd(est.cloudRun.testUsd)}`],
            ['Google Cloud Run (self-hosted)', 'Recommended production — 2 tagging servers + preview', `~${usd(est.cloudRun.productionUsd)}`],
          ],
        },
      },
      { heading: 'Verdict', lines: [verdict] },
    ],
    scopeNote: SGTM_PRICING_SOURCE,
    ctaLine: 'Want server-side tagging set up and run properly? See Server-Side Tracking & CAPI Setup at syncopsstudio.web.app/services/capi',
  };

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-24 pt-16 sm:px-6">
        <p className="eyebrow">Free tool · Server-side GTM</p>
        <h1 className="h-display mt-3 max-w-3xl text-4xl sm:text-5xl">Server-Side GTM Cost Estimator</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          "How much does server-side tagging cost to run?" has two honest answers — a managed host that charges per
          request, or Google Cloud servers you run yourself at a mostly fixed cost. Put your traffic in and see
          both, with the assumptions printed.
        </p>
        <p className="telemetry mt-3">Runs entirely in your browser</p>

        <div className="glass mt-8 rounded-lg p-6">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['sessions', 'I know my monthly sessions'],
                ['requests', 'I know my monthly requests'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMode(key);
                  touch();
                }}
                className={
                  mode === key
                    ? 'rounded-md border border-emerald-400/70 bg-emerald-500/15 px-4 py-2.5 text-sm font-bold text-emerald-200'
                    : 'rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500'
                }
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'sessions' ? (
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              <div>
                <label htmlFor="sessions" className="label-dark">
                  Sessions per month (from GA4)
                </label>
                <input
                  id="sessions"
                  type="number"
                  min={0}
                  step={1000}
                  value={sessions}
                  onChange={(e) => {
                    setSessions(Number(e.target.value));
                    touch();
                  }}
                  className="mt-2 w-full rounded-md border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 font-mono text-sm text-slate-100 focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="per-session" className="label-dark">
                  Requests per session: <span className="font-mono text-slate-100">{perSession}</span>
                </label>
                <input
                  id="per-session"
                  type="range"
                  min={4}
                  max={15}
                  step={1}
                  value={perSession}
                  onChange={(e) => {
                    setPerSession(Number(e.target.value));
                    touch();
                  }}
                  className="mt-3 w-full accent-emerald-500"
                />
                <p className="mt-1 text-sm text-slate-400">
                  Script loads plus the events of a typical visit. 8 is a fair middle for an ecommerce site;
                  content sites run lower, heavy event setups higher.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-6 max-w-md">
              <label htmlFor="requests" className="label-dark">
                Incoming requests to the container, per month
              </label>
              <input
                id="requests"
                type="number"
                min={0}
                step={10000}
                value={directRequests}
                onChange={(e) => {
                  setDirectRequests(Number(e.target.value));
                  touch();
                }}
                className="mt-2 w-full rounded-md border border-slate-700 bg-slate-950/80 px-3.5 py-2.5 font-mono text-sm text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
              <p className="mt-2 text-sm text-slate-400">
                Count every incoming hit — including gtm.js / gtag.js loads. One hit that fans out to GA4 + Meta +
                TikTok inside the container counts once.
              </p>
            </div>
          )}

          <p className="mt-6 font-mono text-sm text-slate-300">
            ≈ <span className="text-xl font-bold text-slate-50">{fmt(requests)}</span> container requests / month
          </p>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="glass card-hover rounded-lg p-6">
            <p className="eyebrow">Route 1 · Managed hosting</p>
            <h2 className="h-display mt-2 text-2xl">Stape</h2>
            {est.stape.custom ? (
              <p className="mt-3 leading-relaxed text-slate-300">
                Above 20 million requests a month, Stape prices by <strong>custom quote</strong> — there is no
                published figure, and this tool will not invent one.
              </p>
            ) : (
              <>
                <p className="mt-3 font-mono text-4xl font-black text-slate-50">{usd(est.stape.monthlyUsd ?? 0)}<span className="text-base font-semibold text-slate-400">/mo</span></p>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">
                  <strong className="text-slate-200">{est.stape.plan}</strong> plan · {usd(est.stape.annualMonthlyUsd ?? 0)}/mo
                  billed annually
                  {est.stape.perMillionUsd !== null && est.stape.perMillionUsd > 0
                    ? ` · about $${est.stape.perMillionUsd.toFixed(2)} per million requests at your volume`
                    : ''}
                  . They run the servers, the CDN and the updates; you bring the container.
                </p>
              </>
            )}
          </div>

          <div className="glass card-hover rounded-lg p-6">
            <p className="eyebrow">Route 2 · Self-hosted</p>
            <h2 className="h-display mt-2 text-2xl">Google Cloud Run</h2>
            <p className="mt-3 font-mono text-4xl font-black text-slate-50">~{usd(est.cloudRun.productionUsd)}<span className="text-base font-semibold text-slate-400">/mo</span></p>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Google's recommended production setup — two tagging servers plus a preview server, at about $45 per
              server by Google's own estimate. A single-server test setup runs about {usd(est.cloudRun.testUsd)}/mo.
              The cost is mostly <strong className="text-slate-200">fixed</strong>, not per request — but the
              servers are yours to configure, secure and maintain.
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-5">
          <p className="font-semibold text-emerald-200">The honest verdict at your volume</p>
          <p className="mt-2 leading-relaxed text-slate-200">{verdict}</p>
        </div>

        <div className="mt-6">
          <ExportButtons
            tool="sgtm-cost-estimator"
            onPdf={async () => {
              await downloadPdf(report);
            }}
            onCsv={() => {
              downloadCsv(
                `${reportFileStem('sgtm-cost-estimator')}.csv`,
                ['route', 'plan', 'monthly'],
                [
                  ['Stape (managed)', est.stape.custom ? 'Custom (over 20M requests)' : (est.stape.plan ?? ''), est.stape.custom ? 'Quoted' : `$${est.stape.monthlyUsd}/mo`],
                  ['Google Cloud Run (test)', '1 server', `~$${est.cloudRun.testUsd}/mo`],
                  ['Google Cloud Run (production)', '2 tagging servers + preview', `~$${est.cloudRun.productionUsd}/mo`],
                ],
              );
            }}
            onCopy={async () => {
              await copyText(plainSummary(report, [verdict]));
            }}
          />
        </div>

        <div className="mt-6 rounded-lg border border-slate-800 bg-slate-900/40 p-5">
          <p className="flex items-center gap-2 font-semibold text-slate-200">
            <Info className="h-4 w-4" /> Assumptions &amp; sources
          </p>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{SGTM_PRICING_SOURCE}</p>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Not counted here, because no honest single number exists: your time (or an agency's) to build and
            maintain the container, and any platform fees on top. Hosting is the small line in a server-side
            project — the build is the big one.
          </p>
        </div>

        <ToolCta servicePath="/services/capi" serviceLabel="See Server-Side Tracking & CAPI Setup" />
      </main>
      <Footer />
    </div>
  );
}
