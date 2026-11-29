import { Check } from 'lucide-react';
import { cx } from '../lib/format';

/**
 * The one package card (One System pass, 2026-11-30). Homepage pricing,
 * the Pricing page and the service pages all render packages through this
 * component so a package looks the same wherever a visitor meets it:
 * name, blurb, mono price, optional note, feature list, one primary CTA.
 */
interface PackageCardProps {
  name: string;
  blurb: string;
  price: string;
  priceNote?: string;
  features: string[];
  featureLimit?: number;
  ctaLabel: string;
  onStart: () => void;
  featured?: boolean;
}

export default function PackageCard({
  name,
  blurb,
  price,
  priceNote,
  features,
  featureLimit,
  ctaLabel,
  onStart,
  featured,
}: PackageCardProps) {
  const shown = featureLimit ? features.slice(0, featureLimit) : features;
  return (
    <div
      className={cx(
        'relative flex flex-col rounded-lg p-6 sm:p-8',
        featured
          ? 'border border-emerald-500/60 bg-slate-900/80 shadow-[0_0_50px_rgba(52,211,153,0.12)] backdrop-blur-xl'
          : 'glass card-hover',
      )}
    >
      {featured && (
        <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-emerald-500 px-3 py-1 font-mono text-[10px] font-bold tracking-[0.2em] text-slate-950">
          RECOMMENDED
        </span>
      )}
      <h3 className="h-display text-xl">{name}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{blurb}</p>
      <p className="mt-5 font-mono text-4xl font-black tracking-tight text-slate-50">{price}</p>
      {priceNote && <p className="telemetry mt-1">{priceNote}</p>}
      <ul className="mt-6 flex-1 space-y-2.5 border-t border-slate-800/80 pt-6">
        {shown.map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-sm text-slate-300">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onStart} className="btn-primary mt-8 w-full">
        {ctaLabel}
      </button>
    </div>
  );
}
