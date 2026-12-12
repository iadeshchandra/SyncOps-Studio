import { useEffect, useState } from 'react';
import { loadProofImages, type ProofImage } from '../lib/articles';
import { useApproach } from '../lib/useApproach';
import { proofImageDimensions } from '../data/articles';

/**
 * Runtime proof strip — surfaces the Field Notes' "Verified in the
 * platform" galleries on the selling pages (service lines, homepage).
 *
 * The images are NOT copied here: each named note's gallery is
 * fetched at runtime through the articles library (masked REST read
 * on marketing routes, compiled-in defaults offline), so a gallery
 * the owner edits or removes in the console changes everywhere at
 * once and no screenshot is ever stored twice. Only the named notes
 * are fetched — the articles list read no longer carries the
 * galleries (1.26 MB of base64 across the shelf).
 *
 * The fetch is approach-gated (useApproach, 600px): the strip sits
 * below the fold on every page that carries it, and its galleries
 * (measured 373 KB for the homepage pair, 2026-12-12) must not
 * compete with the hero's font/paint window on slow connections.
 * While loading it renders a skeleton in the section's own shell so
 * the space is reserved and nothing jumps when the images land;
 * when none of the named notes carries proof images it renders
 * nothing, so a page never shows an empty proof frame.
 *
 * Presentation mirrors the NoteDetail gallery exactly — telemetry
 * eyebrow, display heading, captioned figures, and the standing
 * redaction line.
 */
export default function ProofStrip({
  slugs,
  max = 3,
  heading = 'Verified in the platform',
  className,
  innerClassName,
}: {
  /** Article ids (slugs), in the order their images should appear. */
  slugs: string[];
  /** Cap on images shown across all named notes. Default 3. */
  max?: number;
  heading?: string;
  /** Classes for the root <section> (rendered only when there is proof). */
  className?: string;
  /** Classes for the inner container div. */
  innerClassName?: string;
}) {
  const [images, setImages] = useState<ProofImage[] | null>(null);
  const slugKey = slugs.join(',');
  const [wrapRef, approached] = useApproach<HTMLDivElement>();

  useEffect(() => {
    if (!approached) return;
    let cancelled = false;
    void (async () => {
      const galleries = await Promise.all(
        slugKey.split(',').filter(Boolean).map((slug) => loadProofImages(slug)),
      );
      if (!cancelled) setImages(galleries.flat());
    })();
    return () => {
      cancelled = true;
    };
  }, [slugKey, approached]);

  const gridClass =
    max >= 3
      ? 'mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3'
      : max === 2
        ? 'mt-6 grid gap-6 sm:grid-cols-2'
        : 'mt-6 grid max-w-2xl gap-6';

  // Loading (or not yet approached): reserve the section's space with
  // a skeleton in the same shell, so the galleries landing — or the
  // strip collapsing when a gallery is empty — never shifts content
  // the visitor is already reading. The wrapper carries the approach
  // observer's ref in every state.
  if (!images) {
    return (
      <div ref={wrapRef} aria-hidden="true">
        <section className={className}>
          <div className={innerClassName}>
            <div className="h-4 w-32 animate-pulse rounded bg-slate-800/80" />
            <div className="mt-2 h-8 w-72 max-w-full animate-pulse rounded bg-slate-800/80" />
            <div className={gridClass}>
              {Array.from({ length: Math.max(1, max) }, (_, i) => (
                <div key={`proof-skeleton-${i}`} className="min-w-0">
                  <div className="aspect-[3/2] w-full animate-pulse rounded-lg border border-slate-800 bg-slate-900/60" />
                  <div className="mt-2 h-3 w-2/3 animate-pulse rounded bg-slate-800/60" />
                </div>
              ))}
            </div>
            <div className="mt-6 h-3 w-80 max-w-full animate-pulse rounded bg-slate-800/60" />
          </div>
        </section>
      </div>
    );
  }

  const shown = images.slice(0, Math.max(0, max));
  if (shown.length === 0) return null;

  const shownGridClass =
    shown.length >= 3
      ? 'mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3'
      : shown.length === 2
        ? 'mt-6 grid gap-6 sm:grid-cols-2'
        : 'mt-6 grid max-w-2xl gap-6';

  return (
    <div ref={wrapRef}>
      <section aria-label="Verified in the platform" className={className}>
        <div className={innerClassName}>
          <p className="telemetry text-emerald-400">PLATFORM PROOF</p>
          <h2 className="h-display mt-2 text-2xl">{heading}</h2>
          <div className={shownGridClass}>
            {shown.map((p, i) => {
              const dims =
                p.width && p.height ? { width: p.width, height: p.height } : proofImageDimensions(p.src);
              return (
              <figure key={`proof-${i}`} className="min-w-0">
                <img
                  src={p.src}
                  alt={p.caption}
                  loading="lazy"
                  width={dims?.width}
                  height={dims?.height}
                  className="h-auto w-full rounded-lg border border-slate-800 object-cover"
                />
                {p.caption && (
                  <figcaption className="mt-2 text-xs leading-relaxed text-slate-500">
                    {p.caption}
                  </figcaption>
                )}
              </figure>
              );
            })}
          </div>
          <p className="mt-6 text-xs leading-relaxed text-slate-500">
            Screenshots from the live job. Client details are blurred or covered
            where they are not already public.
          </p>
        </div>
      </section>
    </div>
  );
}
