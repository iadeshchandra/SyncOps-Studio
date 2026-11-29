import { Component, type ReactNode } from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Last-resort guard for the public site and the portal: if any page
 * crashes while rendering, the visitor sees a calm studio-branded
 * fallback instead of a blank screen, and the crash is logged to the
 * `clientErrors` collection so the studio can see it in the console
 * Overview (Batch 3 of the 2026-11-29 deep audit — before this, a
 * visitor-facing crash was invisible to us).
 *
 * The log write is best-effort and fire-and-forget: it dynamically
 * imports Firebase so a failure inside Firebase itself can never turn
 * the fallback into a second crash, and it fires at most once per
 * mount. Fields are capped to the sizes the Firestore rules allow.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };
  private logged = false;

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    if (this.logged) return;
    this.logged = true;
    void (async () => {
      try {
        const { getDb } = await import('../lib/firebase');
        const liveDb = await getDb();
        if (!liveDb) return;
        const { collection, addDoc, serverTimestamp } = await import('firebase/firestore');
        await addDoc(collection(liveDb, 'clientErrors'), {
          message: String(error?.message ?? error).slice(0, 500),
          stack: String(error?.stack ?? '').slice(0, 2000),
          path: window.location.pathname.slice(0, 200),
          ua: navigator.userAgent.slice(0, 300),
          createdAt: serverTimestamp(),
        });
      } catch {
        /* Logging must never break the fallback. */
      }
    })();
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
        <div className="glass w-full max-w-md rounded-lg p-8 text-center">
          <p className="eyebrow">SyncOps Studio</p>
          <h1 className="h-display mt-3 text-2xl">Something went wrong on this page</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            Sorry — this page hit an error while loading. The studio has been notified automatically. Reloading
            usually fixes it; if it keeps happening, please write to us from the contact page.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center rounded-md bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              Reload the page
            </button>
            <a
              href="/"
              className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500"
            >
              Back to the homepage
            </a>
          </div>
        </div>
      </div>
    );
  }
}
