import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useSiteConfig } from '../lib/siteConfig';
import { trackEvent } from '../lib/measurement';

/**
 * Light hire-modal shell (mobile-LCP batch): context, provider and
 * root only. The dialog itself (HireModalDialog — order form, PDF,
 * portal/pricing logic) is a separate chunk loaded on first open;
 * openHireModal() kicks the preload off in the same click, and the
 * Suspense fallback below covers the first-click load. Every
 * existing `useHireModal` import keeps working unchanged.
 */
const HireModalDialog = lazy(() => import('./HireModalDialog'));
const preloadHireModalDialog = () => {
  void import('./HireModalDialog');
};

export interface HirePrefill {
  packageId?: string;
  serviceLine?: string;
  adSpend?: number;
  roas?: number;
  recovery?: number;
}

interface HireModalState {
  open: boolean;
  nonce: number;
  prefill: HirePrefill;
}

interface HireModalContextValue {
  openHireModal: (prefill?: HirePrefill) => void;
  closeHireModal: () => void;
  modal: HireModalState;
}

const HireModalContext = createContext<HireModalContextValue | null>(null);

export function HireModalProvider({ children }: { children: ReactNode }) {
  const [modal, setModal] = useState<HireModalState>({ open: false, nonce: 0, prefill: {} });

  const openHireModal = useCallback((prefill: HirePrefill = {}) => {
    preloadHireModalDialog();
    trackEvent('hire_modal_open', {
      ...(prefill.packageId ? { package_id: prefill.packageId } : {}),
    });
    setModal((m) => ({ open: true, nonce: m.nonce + 1, prefill }));
  }, []);

  const closeHireModal = useCallback(() => {
    setModal((m) => ({ ...m, open: false }));
  }, []);

  const value = useMemo(
    () => ({ openHireModal, closeHireModal, modal }),
    [openHireModal, closeHireModal, modal]
  );

  return <HireModalContext.Provider value={value}>{children}</HireModalContext.Provider>;
}

export function useHireModal(): { openHireModal: (prefill?: HirePrefill) => void } {
  const ctx = useContext(HireModalContext);
  if (!ctx) throw new Error('useHireModal must be used within HireModalProvider');
  return { openHireModal: ctx.openHireModal };
}

export function HireModalRoot() {
  const ctx = useContext(HireModalContext);
  const { config } = useSiteConfig();
  if (!ctx || !ctx.modal.open) return null;
  // Feature flag, wired (nit 4): with intake off, the CTA opens an honest
  // paused panel instead of the order form.
  if (config.enableHireModal === false) {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
        <div className="glass w-full max-w-md rounded-lg p-6 text-center">
          <p className="eyebrow">intake_paused</p>
          <h3 className="h-display mt-2 text-xl">Project intake is briefly paused</h3>
          <p className="mt-3 text-sm leading-relaxed text-slate-400">
            The studio is at capacity and is not taking new orders through the site right
            now. For anything urgent, email{' '}
            <a href="mailto:iadeshchandra@gmail.com" className="font-semibold text-cyan-300">
              iadeshchandra@gmail.com
            </a>
            .
          </p>
          <button type="button" onClick={ctx.closeHireModal} className="btn-primary mt-5 px-5 py-2.5 text-sm">
            Back to site
          </button>
        </div>
      </div>
    );
  }
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm" aria-hidden="true">
          <div className="animate-pulse font-mono text-xs uppercase tracking-[0.3em] text-emerald-300/70">
            SyncOps Studio
          </div>
        </div>
      }
    >
      <HireModalDialog
        key={ctx.modal.nonce}
        prefill={ctx.modal.prefill}
        onClose={ctx.closeHireModal}
      />
    </Suspense>
  );
}
