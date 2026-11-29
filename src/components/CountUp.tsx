import { useEffect, useRef, useState } from 'react';

/**
 * Animated counter (Phase B, 2026-11-30): counts the leading number of a
 * stat value up from zero when it first scrolls into view — "240+",
 * "4.9/5", "323" all keep their suffix and formatting. Reduced-motion
 * users (and anyone with JS observers unavailable) get the final value
 * immediately.
 */
export default function CountUp({ value }: { value: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const m = value.match(/^([\d,]+(?:\.\d+)?)(.*)$/);
    if (!m) {
      setDisplay(value);
      return;
    }
    const target = parseFloat(m[1].replace(/,/g, ''));
    const suffix = m[2];
    const decimals = m[1].includes('.') ? m[1].split('.')[1].length : 0;
    const grouped = m[1].includes(',');
    const format = (n: number) => {
      const fixed = n.toFixed(decimals);
      const num = grouped
        ? Number(fixed).toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : fixed;
      return num + suffix;
    };
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      typeof IntersectionObserver === 'undefined'
    ) {
      setDisplay(format(target));
      return;
    }
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const start = performance.now();
        const dur = 1200;
        const step = (now: number) => {
          const t = Math.min(1, (now - start) / dur);
          const eased = 1 - Math.pow(1 - t, 3);
          setDisplay(format(target * eased));
          if (t < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  return <span ref={ref}>{display}</span>;
}
