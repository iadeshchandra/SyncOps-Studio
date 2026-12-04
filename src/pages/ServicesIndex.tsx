import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Satellite, Radar, AppWindow, Bot, ScanSearch, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { usePageMeta } from '../lib/meta';
import { usePublicServiceLines } from '../lib/siteConfig';
import { displayPrice, packagePriceUsd, VERIFICATION_GUARANTEE } from '../data/services';
import type { ServiceLine } from '../data/services';
import { PLATFORM_PAGES } from '../data/platforms';

const ICONS: Record<string, LucideIcon> = { Satellite, Radar, AppWindow, Bot, ScanSearch, ShieldCheck };

/** The cheapest priced package on a line — the honest "from" figure.
 *  Lines whose packages are all Custom-priced say so instead. */
function startingPrice(line: ServiceLine): string {
  const priced = line.packages.filter((p) => packagePriceUsd(p) > 0);
  if (priced.length === 0) return 'Custom pricing';
  const cheapest = priced.reduce((a, b) => (packagePriceUsd(a) <= packagePriceUsd(b) ? a : b));
  return `from ${displayPrice(cheapest)}`;
}

/**
 * The services index — every book line and every platform page on one
 * page. Lines render from the same merged book the rest of the site
 * uses (console saves win), so names and prices here can never drift
 * from the service pages they link to.
 */
export default function ServicesIndex() {
  const lines = usePublicServiceLines();
  usePageMeta(
    'Services — SyncOps Studio',
    'Every SyncOps Studio service on one page: server-side tracking and CAPI setup, analytics and pixel setup, AI app builds, ChatGPT Ads measurement, Deep Test and Measurement Assurance — fixed scope, published prices.',
  );

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">services</p>
        <h1 className="h-display mt-3 text-3xl sm:text-4xl">Every service, one page</h1>
        <p className="mt-4 max-w-3xl leading-relaxed text-slate-400">
          Six ways to work with the studio — each one a fixed-scope service with published
          prices, delivered by the architect personally and verified before it is called done.
          No servers for sale, no hosting, no platform subscription: you hire the work, and
          everything is built inside your own accounts.
        </p>

        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {lines.map((line) => {
            const Icon = ICONS[line.icon] ?? Satellite;
            return (
              <Link
                key={line.id}
                to={`/services/${line.id}`}
                className="glass card-hover group flex flex-col rounded-lg p-6"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-950">
                  <Icon className="h-6 w-6 text-emerald-300" />
                </span>
                <span className="h-display mt-4 text-xl text-slate-50">{line.name}</span>
                <span className="mt-1 text-sm font-medium text-slate-300">{line.tagline}</span>
                <span className="mt-3 block flex-1 text-sm leading-relaxed text-slate-400">
                  {line.description}
                </span>
                <span className="mt-5 flex items-center justify-between gap-3 border-t border-slate-800/80 pt-4">
                  <span className="text-sm font-semibold text-slate-100">{startingPrice(line)}</span>
                  <span className="inline-flex items-center gap-1 text-sm font-semibold text-cyan-300">
                    See packages
                    <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </span>
              </Link>
            );
          })}
        </div>

        <section aria-label="Platform setup pages" className="mt-16">
          <p className="telemetry text-emerald-400">ONE PLATFORM, IN DEPTH</p>
          <h2 className="h-display mt-2 text-2xl">Platform setup pages</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Each platform gets its own page — what a browser-only setup loses, exactly what is
            delivered, and the proof standard it is verified against. Platform work is delivered
            under the published packages above; there is no separate per-platform price list.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLATFORM_PAGES.map((pl) => (
              <Link
                key={pl.id}
                to={pl.route}
                className="glass card-hover group rounded-lg p-5"
              >
                <span className="flex items-center justify-between gap-3 text-sm font-bold text-slate-50">
                  {pl.name}
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-cyan-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </span>
                <span className="mt-2 block text-sm leading-relaxed text-slate-400">{pl.lead}</span>
              </Link>
            ))}
          </div>
        </section>

        <div className="mt-12 flex gap-3 rounded-lg border border-emerald-800/50 bg-emerald-950/20 px-5 py-4">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
          <p className="text-sm leading-relaxed text-slate-300">
            <span className="font-semibold text-slate-100">The Verification Guarantee. </span>
            {VERIFICATION_GUARANTEE}
          </p>
        </div>

        <div className="glass mt-12 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="h-display text-lg text-slate-100">A shape these packages don’t describe?</h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Multi-store, agency roster, custom scope — request a fixed quote, scoped from the
              same published rates, within one business day.
            </p>
          </div>
          <Link to="/quote" className="btn-primary shrink-0 whitespace-nowrap">
            Get a fixed quote
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
