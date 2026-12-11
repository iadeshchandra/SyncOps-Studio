import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { initMeasurement } from '../lib/measurement';
import { waitForPaintWindow } from '../lib/siteConfig';

/**
 * Loads Google Tag Manager everywhere except the owner's console —
 * the architect's own clicks are not client analytics. Pageviews
 * (including SPA route changes) are the container's job; the app
 * itself only pushes product events via trackEvent.
 *
 * Injection waits for the paint window: GTM + GA4 are ~150 KB of
 * third-party script, and on a slow connection they were competing
 * with the hero's fonts and re-stamping LCP seconds late. Events
 * pushed before injection queue in dataLayer and flush on load, so
 * nothing is lost — the container simply starts after first paint.
 */
export default function Measurement() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith('/ekanto')) return;
    let cancelled = false;
    void waitForPaintWindow().then(() => {
      if (!cancelled) initMeasurement();
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return null;
}
