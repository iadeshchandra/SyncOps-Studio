import { useEffect, useRef, useState } from 'react';

/**
 * Approach gate for below-the-fold data: returns a ref to attach to the
 * section's wrapper and a flag that flips true once, when the wrapper
 * comes within `rootMargin` of the viewport. Data fetches keyed on the
 * flag stay out of the hero's download window on slow connections and
 * start early enough (600px by default) that a real scroller never
 * reaches an empty section.
 *
 * Fallbacks, so content can never be stranded unloaded:
 * - No IntersectionObserver (old browser): approached immediately.
 * - Print: `beforeprint` flips the flag, so a printed page carries the
 *   section (the fetch may still race the print snapshot — same limit
 *   DeferredSection sections already have).
 * - Anchor jumps: landing on/near the section puts the wrapper inside
 *   the rootMargin, which fires the observer like any scroll approach.
 */
export function useApproach<T extends HTMLElement = HTMLDivElement>(
  rootMargin = '600px 0px',
): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [approached, setApproached] = useState(false);

  useEffect(() => {
    if (approached) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setApproached(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setApproached(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    const onPrint = () => setApproached(true);
    window.addEventListener('beforeprint', onPrint);
    return () => {
      io.disconnect();
      window.removeEventListener('beforeprint', onPrint);
    };
  }, [approached, rootMargin]);

  return [ref, approached];
}
