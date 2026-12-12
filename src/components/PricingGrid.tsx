import { PACKAGES } from '../data/content';
import { displayPrice, getServiceLine } from '../data/services';
import { usePageWords, usePublicServiceLines } from '../lib/siteConfig';
import { useHireModal } from './HireModal';
import PackageCard from './PackageCard';

/**
 * Homepage pricing preview. Packages render from the console-managed
 * CAPI service line — the same source as /pricing — so a name,
 * blurb, feature list or price edited in the console reaches the
 * homepage too (truth-in-editing, 2026-12-12). The code book is the
 * fallback. Price-note and CTA wording are presentation details the
 * console shape does not carry; they keep their per-package code
 * defaults, matched by package id.
 */
export default function PricingGrid() {
  const { openHireModal } = useHireModal();
  const lines = usePublicServiceLines();
  const w = usePageWords('homePricing');
  const capi = lines.find((l) => l.id === 'capi') ?? getServiceLine('capi');
  const presentation = new Map(PACKAGES.map((p) => [p.id, p]));

  return (
    <div id="pricing" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
      <p className="eyebrow mb-4">{w.eyebrow}</p>
      <h2 className="h-display text-3xl sm:text-4xl">{w.title}</h2>
      <p className="mt-4 max-w-2xl text-slate-400">{w.intro}</p>

      <div className="mt-12 grid gap-6 lg:grid-cols-3">
        {capi.packages.map((pkg, i) => (
          <PackageCard
            key={pkg.id}
            name={pkg.name}
            blurb={pkg.blurb}
            price={displayPrice(pkg)}
            priceNote={presentation.get(pkg.id)?.priceNote}
            features={pkg.features}
            ctaLabel={presentation.get(pkg.id)?.cta ?? `Start with ${pkg.name}`}
            onStart={() => openHireModal({ packageId: pkg.id })}
            featured={i === 1}
          />
        ))}
      </div>

      <p className="telemetry mt-8 text-center">
        Every engagement includes the client project portal, revision management and the
        encrypted Lead Architect channel.
      </p>
    </div>
  );
}
