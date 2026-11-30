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
  children,
}: {
  minHeight: number;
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

  if (!shown) return <div ref={ref} style={{ minHeight }} aria-hidden="true" />;
  return <>{children}</>;
}
