import { Activity, AlertTriangle, CheckCircle2, History, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import TelemetryBento from '../components/TelemetryBento';
import Terminal from '../components/Terminal';
import { NODES } from '../lib/telemetry';
import { useConfigPageMeta } from '../lib/meta';
import { usePageWords } from '../lib/siteConfig';

const INCIDENTS = [
  {
    date: '2026-09-28',
    title: 'TikTok Events API elevated error rates',
    detail:
      'Upstream 5xx responses from the TikTok Events API caused retry storms on the relay. Automatic exponential backoff absorbed the spike; no events lost.',
    duration: '42 min',
  },
  {
    date: '2026-08-14',
    title: 'Firestore listener latency spike (us-central1)',
    detail:
      'Regional routing degradation pushed snapshot sync p50 from 18ms to 210ms. Traffic failed over to the multi-region replica within 4 minutes.',
    duration: '25 min',
  },
  {
    date: '2026-07-02',
    title: 'GA4 Measurement Protocol validation backlog',
    detail:
      'A schema update from Google rejected a subset of staging payloads. Validators were hot-patched and the backlog drained without production impact.',
    duration: '18 min',
  },
];

export default function Status() {
  useConfigPageMeta('status');
  const w = usePageWords('status');

  const nodes = NODES;
  const operationalCount = nodes.filter((n) => n.status === 'operational').length;

  return (
    <div className="min-h-screen bg-slate-950">
      <h1 className="sr-only">{w.title}</h1>
      <Header />

      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        {/* SLA banner */}
        <section className="glass relative overflow-hidden rounded-lg p-6 sm:p-8">
          <div className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />
          {/* The honesty notice sits at hero scale, not in a footnote:
              this page shows the targets the studio designs to and the
              scenarios it drills against — it is not a live feed. */}
          <div className="relative mb-6 flex gap-3 rounded-md border border-amber-400/40 bg-amber-400/10 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <p className="text-sm leading-relaxed text-amber-100">
              <strong className="font-bold">Demonstration page — design targets and drill data, not live telemetry.</strong>{' '}
              Every figure below is a target the studio designs to, or a scenario it drills
              against. Nothing on this page is a live feed from running systems, and the
              numbers do not change while you watch — because they are not being measured
              right now.
            </p>
          </div>
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="eyebrow">{w.eyebrow}</p>
              <div className="mt-3 flex items-end gap-4">
                <span className="h-display text-5xl sm:text-6xl">99.99%</span>
                <div className="pb-1.5">
                  <p className="text-sm font-semibold text-slate-200">uptime design target</p>
                  <p className="telemetry mt-0.5">simulated feed — demonstration data</p>
                </div>
              </div>
              <div className="mt-4 inline-flex items-center gap-2 rounded-md border border-emerald-700/80 bg-emerald-950/80 px-3 py-1.5 font-mono text-xs tracking-[0.14em] text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
                {operationalCount}/{nodes.length} OPERATIONAL — DESIGN BOARD
              </div>
            </div>
          </div>
        </section>

        {/* Bento grid */}
        <section className="mt-8">
          <div className="mb-4 flex items-center gap-2">
            <Activity className="h-4 w-4 text-cyan-400" />
            <h2 className="text-lg font-bold tracking-tight text-slate-50">Telemetry nodes</h2>
          </div>
          <TelemetryBento nodes={nodes} />
        </section>

        {/* Streaming terminal */}
        <section className="mt-8">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-lg font-bold tracking-tight text-slate-50">Edge stream — simulated</h2>
          </div>
          <Terminal title="syncops-edge — drill log (demonstration)" bodyClassName="h-[420px]" className="w-full" />
        </section>

        {/* Incident history */}
        <section className="mt-8">
          <div className="mb-4 flex items-center gap-2">
            <History className="h-4 w-4 text-slate-400" />
            <h2 className="text-lg font-bold tracking-tight text-slate-50">Incident drills</h2>
            <span className="telemetry ml-1">example scenarios</span>
          </div>
          <div className="space-y-3">
            {INCIDENTS.map((inc) => (
              <article key={inc.date} className="glass card-hover rounded-lg p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="telemetry">{inc.date}</span>
                  <span className="inline-flex items-center gap-1.5 rounded border border-emerald-700/80 bg-emerald-950/80 px-2 py-0.5 font-mono text-[10px] tracking-[0.14em] text-emerald-400">
                    <CheckCircle2 className="h-3 w-3" /> RESOLVED
                  </span>
                  <span className="telemetry ml-auto">mitigated in {inc.duration}</span>
                </div>
                <h3 className="mt-2 font-semibold text-slate-100">{inc.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{inc.detail}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
