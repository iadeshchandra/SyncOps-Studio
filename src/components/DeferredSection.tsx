import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Defers mounting its children until the section approaches the viewport
 * (800px early). Below-the-fold homepage sections use this so their code
 * stays out of the first-paint window: the entry bundle stays lean, the
 * hero paints fast, and each section's chunk loads just before it is seen.
 * The placeholder reserves the section's height so nothing jumps (CLS).
 */
export default function DeferredSection({
  minHeight,
  id,
  children,
}: {
  minHeight: number;
  /** Anchor id the placeholder carries from first render, so nav and
   *  footer jumps to this section (#pricing, #pipeline, #calculator)
   *  find a target before the section mounts — the mounted content
   *  carries the same id on its own root, so the id never duplicates:
   *  the placeholder unmounts in the same commit the content mounts.
   *  Scrolling to the placeholder also brings it inside the observer's
   *  rootMargin, which is what mounts the real section in place. */
  id?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el) return;
    if (!('IntersectionObserver' in window)) {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  if (!shown)
    return (
      <div
        ref={ref}
        id={id}
        className={id ? 'scroll-mt-24' : undefined}
        style={{ minHeight }}
        aria-hidden="true"
      />
    );
  return <>{children}</>;
}
