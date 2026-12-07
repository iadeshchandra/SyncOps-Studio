import { PACKAGES } from '../data/content';
import { fmtUSD } from '../lib/format';
import { usePublicServiceLines, type PackageConfig } from '../lib/siteConfig';
import { priceForPackageIn } from '../lib/pricing';
import { useHireModal } from './HireModal';
import PackageCard from './PackageCard';

export default function PricingGrid() {
  const { openHireModal } = useHireModal();
  const lines = usePublicServiceLines();
  const packages: PackageConfig[] = PACKAGES;

  return (
    <div id="pricing" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
      <p className="eyebrow mb-4">Transparent Pricing</p>
      <h2 className="h-display text-3xl sm:text-4xl">Fixed-price packages</h2>
      <p className="mt-4 max-w-2xl text-slate-400">
        One-time engineering fees. No percentage-of-spend, no surprises — the one
        optional exception is a monthly care service, never required.
        Every tier ships with a live project portal and an SLA-backed handover.
      </p>

      <div className="mt-12 grid gap-6 lg:grid-cols-3">
        {packages.map((pkg, i) => (
          <PackageCard
            key={pkg.id}
            name={pkg.name}
            blurb={pkg.tagline}
            price={fmtUSD(priceForPackageIn(lines, pkg.id))}
            priceNote={pkg.priceNote}
            features={pkg.features}
            ctaLabel={pkg.cta}
            onStart={() => openHireModal({ packageId: pkg.id })}
            featured={pkg.highlighted ?? i === 1}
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
