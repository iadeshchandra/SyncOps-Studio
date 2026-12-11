import { useArticles, type ProofImage } from '../lib/articles';
import { proofImageDimensions } from '../data/articles';

/**
 * Runtime proof strip — surfaces the Field Notes' "Verified in the
 * platform" galleries on the selling pages (service lines, homepage).
 *
 * The images are NOT copied here: they are pulled at runtime from the
 * published articles through the same articles library NoteDetail uses
 * (Firestore first, local mirror, compiled-in defaults), so a gallery
 * the owner edits or removes in the console changes everywhere at once
 * and no screenshot is ever stored twice.
 *
 * Presentation mirrors the NoteDetail gallery exactly — telemetry
 * eyebrow, display heading, captioned figures, and the standing
 * redaction line. Renders nothing while the shelf is loading and
 * nothing when none of the named notes carries proof images, so a
 * page never shows an empty proof frame.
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
  const { articles, loading } = useArticles();
  if (loading) return null;

  const byId = new Map(articles.map((a) => [a.id, a]));
  const images: ProofImage[] = [];
  for (const slug of slugs) {
    const proof = byId.get(slug)?.proofImages;
    if (proof) images.push(...proof);
    if (images.length >= max) break;
  }
  const shown = images.slice(0, Math.max(0, max));
  if (shown.length === 0) return null;

  const gridClass =
    shown.length >= 3
      ? 'mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3'
      : shown.length === 2
        ? 'mt-6 grid gap-6 sm:grid-cols-2'
        : 'mt-6 grid max-w-2xl gap-6';

  return (
    <section aria-label="Verified in the platform" className={className}>
      <div className={innerClassName}>
        <p className="telemetry text-emerald-400">PLATFORM PROOF</p>
        <h2 className="h-display mt-2 text-2xl">{heading}</h2>
        <div className={gridClass}>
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
  );
}
