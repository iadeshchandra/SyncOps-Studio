/**
 * Boot gating shared by the data layers.
 *
 * waitForPaintWindow holds heavyweight work (the Firestore SDK is
 * ~560 KB, GTM and Tawk are third-party payloads) until the first
 * paint is out of the way — page load + idle, hard-capped at 4s.
 * Code defaults / local mirrors render instantly in the meantime, so
 * nothing visible waits on this.
 *
 * isAppRoute marks the routes that need live auth/config state to
 * render at all (console, client portal, login, auth actions). They
 * keep the immediate SDK paths; marketing routes take the deferred /
 * REST paths. Same predicate as SiteGate in App.tsx and
 * AUTH_IMMEDIATE in lib/auth.tsx — keep the three in step.
 */
let paintGatePassed = false;

export function waitForPaintWindow(): Promise<void> {
  if (paintGatePassed) return Promise.resolve();
  return new Promise((resolve) => {
    const pass = () => {
      paintGatePassed = true;
      resolve();
    };
    const idle = () => {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback;
      if (ric) ric(pass, { timeout: 2500 });
      else setTimeout(pass, 1200);
    };
    if (typeof document !== 'undefined' && document.readyState === 'complete') idle();
    else if (typeof window !== 'undefined') window.addEventListener('load', idle, { once: true });
    setTimeout(pass, 4000);
  });
}

export function isAppRoute(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname.startsWith('/client') ||
    pathname.startsWith('/ekanto') ||
    pathname.startsWith('/auth')
  );
}
