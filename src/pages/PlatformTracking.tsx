import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import FaqList from '../components/FaqList';
import PackageCard from '../components/PackageCard';
import ProofStrip from '../components/ProofStrip';
import { useHireModal } from '../components/HireModal';
import { useConfigPageMeta, useJsonLd } from '../lib/meta';
import { usePublicServiceLines } from '../lib/siteConfig';
import { displayPrice, getServiceLine, packagePriceUsd, VERIFICATION_GUARANTEE } from '../data/services';
import { getPlatformPage } from '../data/platforms';

/**
 * Platform service page — the shared renderer for the studio's
 * per-platform setup pages (data in src/data/platforms.ts; the first
 * was Pinterest, 2026-12-03).
 *
 * A platform page is NOT a new service line: the services book is
 * console-managed and its save path drops code-only lines, so a fake
 * per-platform line would vanish. Each platform's setup is honestly
 * delivered under a published line — the page says so, renders that
 * line's real packages, and invents no platform price. The page
 * exists so a buyer (or an AI assistant) looking for one platform's
 * tracking specifically can find, understand and cite the service.
 */
export default function PlatformTracking({ platformId }: { platformId: string }) {
  const { openHireModal } = useHireModal();
  const platform = getPlatformPage(platformId);
  useConfigPageMeta(platform.seoKey);

  // The book line this page is delivered under — packages, prices and
  // blurb all read from it, never retyped here. Console-saved lines
  // win (same source as /pricing); the code book is the fallback, so
  // a price edited in the console reaches this page too
  // (truth-in-editing, 2026-12-12).
  const lines = usePublicServiceLines();
  const line = lines.find((l) => l.id === platform.lineId) ?? getServiceLine(platform.lineId);
  const otherId = platform.lineId === 'capi' ? 'analytics' : 'capi';
  const otherLine = lines.find((l) => l.id === otherId) ?? getServiceLine(otherId);

  useJsonLd(`${platform.schemaKey}-service-schema`, {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: platform.name,
    serviceType: platform.serviceType,
    description: platform.schemaDescription,
    url: `https://syncopsstudio.web.app${platform.route}`,
    provider: {
      '@type': 'ProfessionalService',
      name: 'SyncOps Studio',
      url: 'https://syncopsstudio.web.app/',
      email: 'iadeshchandra@gmail.com',
      sameAs: ['https://www.fiverr.com/adesh_chandra'],
    },
    offers: line.packages
      .filter((pkg) => packagePriceUsd(pkg) > 0)
      .map((pkg) => ({
        '@type': 'Offer',
        name: `${pkg.name} (${line.name})`,
        description: pkg.blurb,
        price: packagePriceUsd(pkg),
        priceCurrency: 'USD',
      })),
  });

  useJsonLd(`${platform.schemaKey}-faq-schema`, {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: platform.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  });

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">{platform.eyebrow}</p>
        <h1 className="h-display mt-3 text-3xl sm:text-4xl">{platform.name}</h1>
        <p className="mt-3 max-w-3xl text-lg text-slate-300">{platform.lead}</p>
        <p className="mt-4 max-w-3xl leading-relaxed text-slate-400">{platform.intro}</p>
        <p className="mt-4 rounded-md border border-slate-800 bg-black/50 px-3 py-2 font-mono text-[11px] text-emerald-300/90 sm:inline-block">
          {platform.idsChip}
        </p>

        <section aria-label="The problems this solves" className="mt-12">
          <p className="telemetry text-emerald-400">THE PROBLEM</p>
          <h2 className="h-display mt-2 text-2xl">{platform.problemsHeading}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {platform.problems.map((p) => (
              <div key={p.title} className="glass rounded-lg p-5">
                <h3 className="text-sm font-bold text-slate-50">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{p.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="What is delivered" className="mt-12">
          <p className="telemetry text-emerald-400">WHAT IS DELIVERED</p>
          <h2 className="h-display mt-2 text-2xl">The setup, item by item</h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {platform.delivered.map((d) => (
              <li key={d} className="flex gap-3 rounded-lg border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-sm leading-relaxed text-slate-300">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex gap-3 rounded-lg border border-emerald-800/50 bg-emerald-950/20 px-5 py-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <p className="text-sm leading-relaxed text-slate-300">
              <span className="font-semibold text-slate-100">The Verification Guarantee. </span>
              {VERIFICATION_GUARANTEE}
            </p>
          </div>
        </section>

        {platform.proofSlugs && (
          <div className="mt-12">
            <ProofStrip slugs={platform.proofSlugs} max={platform.proofMax ?? 3} />
            {platform.proofNote && (
              <p className="mt-4 text-sm leading-relaxed text-slate-400">
                {platform.proofNote.map((seg, i) =>
                  typeof seg === 'string' ? (
                    <span key={i}>{seg}</span>
                  ) : (
                    <Link
                      key={i}
                      to={`/notes/${seg.slug}`}
                      className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                    >
                      {seg.text}
                    </Link>
                  ),
                )}
              </p>
            )}
          </div>
        )}

        <section aria-label="Packages" className="mt-12">
          <p className="telemetry text-emerald-400">PACKAGES</p>
          <h2 className="h-display mt-2 text-2xl">Delivered under {line.name}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
            {platform.shortName} setup has no separate price list, and this page will not invent
            one. It is delivered under the studio&apos;s published{' '}
            <Link to={`/services/${line.id}`} className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
              {line.name}
            </Link>{' '}
            line — the same packages, the same prices, the same Verification Guarantee. Which
            tier fits depends on your funnel; the free audit answers that honestly, including
            when the answer is none.
          </p>
          {platform.lineNote && (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">{platform.lineNote}</p>
          )}
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            {line.packages.map((pkg) => (
              <PackageCard
                key={pkg.id}
                name={pkg.name}
                blurb={pkg.blurb}
                price={displayPrice(pkg)}
                features={pkg.features}
                ctaLabel={`Start with ${pkg.name}`}
                onStart={() => openHireModal({ packageId: pkg.id })}
              />
            ))}
          </div>
        </section>

        <section aria-label={`${platform.shortName} setup questions`} className="mt-12">
          <p className="telemetry text-emerald-400">QUESTIONS</p>
          <h2 className="h-display mt-2 text-2xl">Asked straight, answered straight</h2>
          <div className="mt-6 max-w-4xl">
            <FaqList items={platform.faqs} />
          </div>
        </section>

        <div className="glass mt-12 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="h-display text-lg text-slate-100">Not sure your {platform.shortName} tracking is broken?</h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Get a fixed quote scoped from the same published rates — or start with a Deep Test
              and get the findings in writing first, yours to keep either way.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link to={`/quote?line=${line.id}`} className="btn-primary whitespace-nowrap">
              Get a fixed quote
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/services/deep-test"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
            >
              Deep Test instead
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="text-slate-500">Before you decide:</span>
          <Link to={`/services/${line.id}`} className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            The {line.name} line
          </Link>
          <Link to={`/services/${otherLine.id}`} className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            {otherLine.name}
          </Link>
          <Link to="/process" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            How we work
          </Link>
          <Link to="/case-studies" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            Proof from real engagements
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
