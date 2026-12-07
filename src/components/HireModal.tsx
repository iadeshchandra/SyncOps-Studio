import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, ChevronLeft, ChevronRight, Check, AlertCircle, Loader2, Satellite, Radar, AppWindow, Bot, ScanSearch, ShieldCheck, ArrowRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { firestoreSdk, getDb, isDemoMode } from '../lib/firebase';
import { makeOrderRef, deliveryDaysForPackage } from '../lib/portal';
import { useSiteConfig } from '../lib/siteConfig';
import { displayPrice, VERIFICATION_GUARANTEE } from '../data/services';
import type { ServiceLine } from '../data/services';
import { usePublicServiceLines } from '../lib/siteConfig';
import { cx, fmtUSD } from '../lib/format';
import { trackEvent } from '../lib/measurement';
import { pingOrderAlert } from '../lib/leadAlert';
import { sendOrderWelcome } from '../lib/welcome';
import { buildOrderSummaryPdfBase64, downloadOrderSummaryPdf, type OrderSummary } from '../lib/orderPdf';
import { useAuth } from '../lib/auth';
import { tooFastToBeHuman } from '../lib/leads';
import { priceForPackageIn } from '../lib/pricing';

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
    <HireModal
      key={ctx.modal.nonce}
      prefill={ctx.modal.prefill}
      onClose={ctx.closeHireModal}
    />
  );
}

const STEPS = ['Package', 'Scope', 'Brand', 'Contact'];

const SCOPES = [
  'Shopify Plus',
  'Headless / Custom stack',
  'Meta CAPI',
  'TikTok CAPI',
  'Google Ads Enhanced Conversions',
  'Pinterest CAPI',
];

/** Scope options per service line, in each line's own vocabulary — a
 *  Deep Test client is not asked about "architecture", and an app client
 *  is not asked which CAPI to install. The CAPI list is unchanged. */
const SCOPES_BY_LINE: Record<string, { heading: string; options: string[] }> = {
  capi: { heading: 'Architecture scope — select all that apply', options: SCOPES },
  analytics: {
    heading: 'Platforms & tools — select all that apply',
    options: [
      'Meta Pixel',
      'TikTok Pixel',
      'GA4 & Google Tag Manager',
      'Google Ads conversions',
      'Pinterest Tag',
      'Server-side events',
    ],
  },
  'deep-test': {
    heading: 'What should we test — select all that apply',
    options: [
      'Meta (Facebook & Instagram)',
      'TikTok',
      'Google / GA4',
      'Pinterest',
      'Consent & privacy behaviour',
      'Checkout & purchase flow',
    ],
  },
  appdev: {
    heading: 'What are we building — select all that apply',
    options: [
      'Web app',
      'Mobile app (iOS / Android)',
      'Internal tool or dashboard',
      'Customer portal',
      'AI feature or assistant',
      'Not sure yet — advise me',
    ],
  },
  'chatgpt-ads': {
    heading: 'Feed & measurement — select all that apply',
    options: [
      'Product feed setup',
      'Conversion measurement',
      'ChatGPT / AI shopping surfaces',
      'Catalogue cleanup',
      'Ongoing feed care',
    ],
  },
  assurance: {
    heading: 'Platforms to watch — select all that apply',
    options: ['Meta', 'TikTok', 'Google / GA4', 'Pinterest', 'Snapchat', 'Consent mode'],
  },
};

/** The URL field adapts to the line: an app engagement may have no site
 *  yet (optional), a Deep Test is OF a site (labelled so), everything
 *  else keeps the store URL the CAPI flow always asked for. */
const URL_FIELD_BY_LINE: Record<
  string,
  { label: string; summaryLabel: string; required: boolean; missingMsg: string }
> = {
  capi: { label: 'Store URL', summaryLabel: 'Store', required: true, missingMsg: 'Enter your store URL, e.g. brand.com.' },
  analytics: { label: 'Store URL', summaryLabel: 'Store', required: true, missingMsg: 'Enter your store URL, e.g. brand.com.' },
  'deep-test': { label: 'Site to test', summaryLabel: 'Site to test', required: true, missingMsg: 'Enter the site to test, e.g. brand.com.' },
  appdev: { label: 'Website or app link (if one exists)', summaryLabel: 'Website / app link', required: false, missingMsg: '' },
  'chatgpt-ads': { label: 'Store URL', summaryLabel: 'Store', required: true, missingMsg: 'Enter your store URL, e.g. brand.com.' },
  assurance: { label: 'Store URL', summaryLabel: 'Store', required: true, missingMsg: 'Enter your store URL, e.g. brand.com.' },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const LINE_ICONS: Record<string, LucideIcon> = {
  Satellite,
  Radar,
  AppWindow,
  Bot,
  ScanSearch,
  ShieldCheck,
};

interface ModalPackage {
  id: string;
  name: string;
  tagline: string;
  priceLabel: string;
}

function lineIdForPackage(
  pkgId: string | undefined,
  lines: ServiceLine[]
): string | undefined {
  if (!pkgId) return undefined;
  return lines.find((l) => l.packages.some((p) => p.id === pkgId))?.id;
}

function HireModal({ prefill, onClose }: { prefill: HirePrefill; onClose: () => void }) {
  const navigate = useNavigate();
  const serviceLines = usePublicServiceLines();
  const [step, setStep] = useState(0);
  const [lineId, setLineId] = useState(
    prefill.serviceLine ?? lineIdForPackage(prefill.packageId, serviceLines) ?? 'capi'
  );
  const [packageId, setPackageId] = useState(prefill.packageId ?? '');
  const [scope, setScope] = useState<string[]>([]);
  const [storeUrl, setStoreUrl] = useState('');
  const [adSpend, setAdSpend] = useState(prefill.adSpend != null ? String(prefill.adSpend) : '');
  const [networks, setNetworks] = useState('');
  const [launchDate, setLaunchDate] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  // Guests retype their email once: a typo here orphans the order from
  // the account they later create with the correct address. Signed-in
  // clients skip it — their address comes from the account itself.
  const [confirmEmail, setConfirmEmail] = useState('');

  // A signed-in client should never re-type who they are: prefill the
  // contact step from their account (only into fields still empty, so
  // anything they typed themselves is never overwritten).
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    setName((n) => n || (user.name ?? ''));
    setEmail((e) => e || user.email);
  }, [user]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string>('');
  // Honeypot + time gate: a guest order is the one public write that
  // also buzzes the owner's phone, so a bot must never reach the save.
  // A fake confirmation (generated reference, nothing saved) is shown
  // instead — the portal button is hidden for that path, because there
  // is no order to open. No throttle here: a second order in one
  // session is a legitimate second purchase.
  const [trap, setTrap] = useState('');
  const [fakeSubmit, setFakeSubmit] = useState(false);
  // The just-saved order's summary, kept so a guest can download the
  // order-summary PDF from the confirmation (they have no verified
  // inbox to receive it at, and no portal until they sign in).
  const [summaryData, setSummaryData] = useState<OrderSummary | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfFailed, setPdfFailed] = useState(false);
  const shownAt = useRef(Date.now());
  const line = serviceLines.find((l) => l.id === lineId) ?? serviceLines[0];
  const scopeConfig = SCOPES_BY_LINE[lineId] ?? SCOPES_BY_LINE.capi;
  const urlField = URL_FIELD_BY_LINE[lineId] ?? URL_FIELD_BY_LINE.capi;

  // Single source of truth: packages come from useServiceLines()
  // (console-editable via the Services tab), so the modal can never quote
  // a price the services section doesn't show.
  const modalPackages: ModalPackage[] = useMemo(() => {
    return line.packages.map((p) => ({
      id: p.id,
      name: p.name,
      tagline: p.blurb,
      priceLabel: displayPrice(p),
    }));
  }, [line]);

  const selectLine = (id: string) => {
    if (id === lineId) return;
    setLineId(id);
    setPackageId('');
    // Scope options are per-line; selections from another line's list
    // would ride into the order as nonsense.
    setScope([]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const toggleScope = (s: string) =>
    setScope((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const validateStep = (s: number): string => {
    if (s === 0 && !packageId) return 'Select a package to continue.';
    if (s === 2) {
      const u = storeUrl.trim();
      if (urlField.required && (!u || !u.includes('.'))) return urlField.missingMsg;
      if (!urlField.required && u && !u.includes('.'))
        return 'That link doesn’t look complete — paste the full address, or leave it blank.';
    }
    if (s === 3 && name.trim().length < 2) return 'Enter your name.';
    if (s === 3 && !EMAIL_RE.test(email.trim())) return 'Enter a valid email address.';
    if (
      s === 3 &&
      !user &&
      confirmEmail.trim().toLowerCase() !== email.trim().toLowerCase()
    )
      return 'The confirmation email doesn’t match — retype the same address.';
    return '';
  };

  const next = () => {
    const msg = validateStep(step);
    if (msg) {
      setError(msg);
      return;
    }
    setError('');
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const back = () => {
    setError('');
    setStep((s) => Math.max(0, s - 1));
  };

  const submit = async () => {
    const msg = validateStep(3);
    if (msg) {
      setError(msg);
      return;
    }
    setError('');
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Bot: the normal confirmation with a generated reference, but
      // save nothing, buzz nobody, send no welcome email.
      const fakeNow = Date.now();
      setFakeSubmit(true);
      setSubmittedId(`order_${fakeNow.toString(36)}`);
      setSubmittedRef(makeOrderRef(fakeNow));
      return;
    }
    setSubmitting(true);

    const now = Date.now();
    const refCode = makeOrderRef(now);
    const payload = {
      clientName: name.trim(),
      clientEmail: email.trim().toLowerCase(),
      brandUrl: storeUrl.trim(),
      packageId,
      packageName,
      ref: refCode,
      serviceLine: lineId,
      scope,
      status: 'intake',
      stageIndex: 0,
      adSpend: Math.max(0, Number(adSpend) || 0),
      primaryNetworks: networks.trim(),
      targetLaunchDate: launchDate,
      notes: notes.trim(),
      createdAt: now,
      // The deadline comes from the promise the book itself makes for
      // this package (lib/portal DELIVERY_DAYS, each entry cited to its
      // source line) — never a flat 14 days for a 48-hour test or a
      // six-week build.
      deadlineAt: now + deliveryDaysForPackage(packageId) * 86400000,
      activity: [
        {
          kind: 'created',
          text: `Order placed — ${packageName}. The studio confirms scope and books the consultation next.`,
          at: now,
          by: 'client',
        },
      ],
      revisions: [] as string[],
      ...(prefill.roas != null ? { roas: prefill.roas } : {}),
      ...(prefill.recovery != null ? { projectedRecovery: prefill.recovery } : {}),
    };

    try {
      let id: string;
      const liveDb = await getDb();
      if (!isDemoMode && liveDb) {
        const { addDoc, collection } = await firestoreSdk();
        const ref = await addDoc(collection(liveDb, 'orders'), payload);
        id = ref.id;
      } else {
        id = `demo-${Date.now().toString(36)}`;
        const raw = localStorage.getItem('syncops_orders');
        const arr: unknown[] = raw ? (JSON.parse(raw) as unknown[]) : [];
        arr.push({ id, ...payload });
        localStorage.setItem('syncops_orders', JSON.stringify(arr));
      }
      // Keep the modal mounted so the "what happens next" confirmation renders;
      // the panel's own buttons close it (Back to site / Open your project portal).
      setSubmittedId(id);
      setSubmittedRef(refCode);
      const summary: OrderSummary = {
        ref: refCode,
        createdAt: now,
        clientName: payload.clientName,
        clientEmail: payload.clientEmail,
        packageName,
        brandUrl: payload.brandUrl || undefined,
        status: payload.status,
        priceLabel: selectedPackage?.priceLabel,
      };
      setSummaryData(summary);
      trackEvent('order_created', {
        package_id: packageId,
        order_ref: refCode,
        value: priceForPackageIn(serviceLines, packageId),
        currency: 'USD',
      });
      // Welcome Pack (owner-approved 2026-12-01) — fire-and-forget, and
      // only after the order is safely saved: the owner's phone buzzes
      // for EVERY order, and a signed-in client also gets the welcome
      // email with the order-summary PDF attached. Guests get the buzz
      // only — there is no verified address to send to. Nothing here
      // may disturb the confirmation the client is looking at.
      pingOrderAlert(line.name, packageName, selectedPackage?.priceLabel ?? '');
      if (user) {
        void (async () => {
          const pdf = await buildOrderSummaryPdfBase64(summary);
          await sendOrderWelcome(id, pdf);
        })().catch(() => {
          /* fire-and-forget — the order itself is already saved */
        });
      }
    } catch {      setError('Submission failed — nothing was saved. Please try again, or email iadeshchandra@gmail.com.');
    } finally {
      setSubmitting(false);
    }
  };

  const goToPortal = () => {
    const id = submittedId;
    onClose();
    if (id) navigate(`/client/portal/${id}`);
  };

  const selectedPackage = modalPackages.find((p) => p.id === packageId);
  const packageName = selectedPackage ? `${line.name} — ${selectedPackage.name}` : line.name;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Hire SyncOps Studio"
    >
      <div
        className="glass-strong flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-lg sm:rounded-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-6 py-4">
          <div>
            <p className="eyebrow !text-[10px]">Architecture Intake</p>
            <h2 className="h-display mt-1 text-lg">Hire SyncOps Studio</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-700 text-slate-400 transition-colors hover:border-slate-500 hover:text-slate-100"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Progress */}
        {!submittedId && (
          <div className="border-b border-slate-800/80 px-6 py-4">
            <div className="flex items-center">
              {STEPS.map((label, i) => (
                <div key={label} className="flex flex-1 items-center last:flex-none">
                  <div className="flex items-center gap-2">
                    <span
                      className={cx(
                        'flex h-7 w-7 items-center justify-center rounded-md border font-mono text-[11px]',
                        i < step
                          ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-300'
                          : i === step
                            ? 'border-emerald-400 bg-emerald-500 font-bold text-slate-950'
                            : 'border-slate-700 text-slate-500'
                      )}
                    >
                      {i < step ? <Check className="h-3.5 w-3.5" /> : i + 1}
                    </span>
                    <span
                      className={cx(
                        'hidden text-xs font-medium sm:inline',
                        i === step ? 'text-slate-100' : 'text-slate-500'
                      )}
                    >
                      {label}
                    </span>
                  </div>
                  {i < STEPS.length - 1 && <div className="mx-3 h-px flex-1 bg-slate-800" />}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Honeypot: off-screen, invisible to people and screen readers.
            A filled trap means a bot — handled in submit, never stored. */}
        <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden">
          <label htmlFor="hire-website">Website</label>
          <input
            id="hire-website"
            name="website"
            type="text"
            autoComplete="off"
            tabIndex={-1}
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {submittedId ? (
            <div className="py-4 text-center">
              <span className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full border border-emerald-500/60 bg-emerald-950/60">
                <Check className="h-7 w-7 text-emerald-300" />
              </span>
              <h3 className="h-display mt-5 text-2xl">Request received</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-slate-400">
                <span className="font-semibold text-slate-200">{packageName}</span> — your
                architecture intake is with us. Here is exactly what happens next:
              </p>
              <ol className="mx-auto mt-6 max-w-md space-y-4 text-left">
                {[
                  {
                    t: 'Statement of work within 4 business hours',
                    d: 'A fixed scope, fixed price and a start date — no discovery-call runaround.',
                  },
                  {
                    t: 'Written design summary to lock the build',
                    d: 'Your stack, event taxonomy and deduplication strategy — mapped in writing, on the record.',
                  },
                  {
                    t: 'Your project portal goes live',
                    d: 'Milestones, SLA countdown, encrypted architect channel and a shared file vault for your artifacts.',
                  },
                ].map((s, i) => (
                  <li key={s.t} className="flex gap-4">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-cyan-700/60 bg-cyan-950/50 font-mono text-xs font-bold text-cyan-300">
                      {i + 1}
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-slate-100">{s.t}</span>
                      <span className="mt-0.5 block text-sm text-slate-400">{s.d}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="telemetry mx-auto mt-6 max-w-md">
                Reference <span className="text-cyan-300">{submittedRef || submittedId}</span> — keep it for your
                records.
              </p>
              {!fakeSubmit && selectedPackage && (
                <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-slate-300">
                  Package price:{' '}
                  <span className="font-mono font-bold text-slate-100">
                    {selectedPackage.priceLabel}
                  </span>{' '}
                  — payable in your project portal, never on this page.
                </p>
              )}
              <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-slate-400">
                {VERIFICATION_GUARANTEE}
              </p>
              <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-slate-500">
                This order is covered by the{' '}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-400 underline decoration-cyan-800 underline-offset-2"
                >
                  Terms &amp; Refunds
                </a>
                .
              </p>
              {!fakeSubmit && (
                <div className="mx-auto mt-8 max-w-md text-left">
                  <p className="label-dark">To open your project</p>
                  <ol className="space-y-3">
                    {[
                      {
                        t: 'Create your account — or sign in — with this exact email',
                        d: `Use ${email.trim().toLowerCase()} — the address this order is filed under.`,
                      },
                      {
                        t: 'Verify your email',
                        d: 'Click the link sent to your inbox. Your project stays locked until you do — that lock protects it.',
                      },
                      {
                        t: 'Open your project',
                        d: 'Milestones, files, messages and your payment ledger all live in the portal.',
                      },
                      {
                        t: 'Pay the balance in the portal',
                        d: 'The payment details live only there — never trust payment details sent by email.',
                      },
                      {
                        t: 'Submit your payment claim',
                        d: 'Enter the transaction ID with your order reference, and the studio verifies it and credits your ledger.',
                      },
                    ].map((s, i) => (
                      <li key={s.t} className="flex gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 font-mono text-[11px] font-bold text-slate-300">
                          {i + 1}
                        </span>
                        <span>
                          <span className="block text-sm font-semibold text-slate-100">{s.t}</span>
                          <span className="mt-0.5 block text-sm text-slate-400">{s.d}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {!user && summaryData && (
                    <div className="mt-6 text-center">
                      <button
                        type="button"
                        disabled={pdfBusy}
                        onClick={async () => {
                          setPdfBusy(true);
                          setPdfFailed(false);
                          const ok = await downloadOrderSummaryPdf(summaryData);
                          setPdfBusy(false);
                          if (!ok) setPdfFailed(true);
                        }}
                        className="btn-ghost !px-4 !py-2.5 disabled:opacity-50"
                      >
                        {pdfBusy ? 'Preparing…' : 'Download order summary (PDF)'}
                      </button>
                      {pdfFailed && (
                        <p className="mt-2 text-xs leading-relaxed text-rose-300">
                          The PDF couldn&apos;t be built in this browser — your reference
                          above is the durable record; keep a note of it.
                        </p>
                      )}
                      <p className="mt-2 text-xs leading-relaxed text-slate-500">
                        No account yet — this PDF is your copy of the order until your
                        portal is open.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {error && (
            <p className="mb-5 flex items-center gap-2 rounded-md border border-rose-800/70 bg-rose-950/60 px-4 py-3 text-sm text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {step === 0 && (
            <div className="space-y-6">
              <div>
                <p className="label-dark">What do you need?</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {serviceLines.map((l) => {
                    const Icon = LINE_ICONS[l.icon] ?? Satellite;
                    const active = lineId === l.id;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => selectLine(l.id)}
                        className={cx(
                          'rounded-lg border p-4 text-left transition-all',
                          active
                            ? 'border-emerald-500/70 bg-emerald-950/40'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                        )}
                        aria-pressed={active}
                      >
                        <Icon
                          className={cx(
                            'h-5 w-5',
                            active ? 'text-emerald-300' : 'text-slate-500'
                          )}
                        />
                        <span className="mt-2 block text-sm font-bold text-slate-100">{l.name}</span>
                        <span className="mt-0.5 block text-xs leading-snug text-slate-400">
                          {l.tagline}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <p className="label-dark">Select your package <span className="text-rose-300" aria-hidden="true">*</span></p>
                {modalPackages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPackageId(p.id)}
                  className={cx(
                    'flex w-full items-center gap-4 rounded-lg border p-4 text-left transition-all',
                    packageId === p.id
                      ? 'border-emerald-500/70 bg-emerald-950/40'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                  )}
                  aria-pressed={packageId === p.id}
                >
                  <span
                    className={cx(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                      packageId === p.id ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600'
                    )}
                  >
                    {packageId === p.id && <Check className="h-3.5 w-3.5 text-slate-950" />}
                  </span>
                  <span className="flex-1">
                    <span className="block text-sm font-bold text-slate-100">{p.name}</span>
                    <span className="block text-xs text-slate-400">{p.tagline}</span>
                  </span>
                  <span className="font-mono text-sm font-bold text-emerald-300">
                    {p.priceLabel}
                  </span>
                </button>
                ))}
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <p className="label-dark">{scopeConfig.heading}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {scopeConfig.options.map((s) => {
                  const active = scope.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleScope(s)}
                      className={cx(
                        'flex items-center gap-3 rounded-lg border px-4 py-3.5 text-left text-sm font-medium transition-all',
                        active
                          ? 'border-emerald-400/70 bg-emerald-950/40 text-emerald-100'
                          : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                      )}
                      aria-pressed={active}
                    >
                      <span
                        className={cx(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                          active ? 'border-emerald-400 bg-emerald-400' : 'border-slate-600'
                        )}
                      >
                        {active && <Check className="h-3.5 w-3.5 text-slate-950" />}
                      </span>
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label htmlFor="hire-url" className="label-dark">
                  {urlField.label}
                  {urlField.required && (
                    <>
                      {' '}
                      <span className="text-rose-300" aria-hidden="true">*</span>
                    </>
                  )}
                </label>
                <input
                  id="hire-url"
                  type="text"
                  value={storeUrl}
                  onChange={(e) => setStoreUrl(e.target.value)}
                  placeholder={urlField.required ? 'brand.com' : 'Optional — leave blank if there isn’t one yet'}
                  className="input-dark font-mono"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <div>
                <label htmlFor="hire-spend" className="label-dark">
                  Monthly ad spend (USD)
                </label>
                <input
                  id="hire-spend"
                  type="number"
                  min={0}
                  value={adSpend}
                  onChange={(e) => setAdSpend(e.target.value)}
                  placeholder="120000"
                  className="input-dark font-mono"
                />
              </div>
              <div>
                <label htmlFor="hire-networks" className="label-dark">
                  Primary ad networks
                </label>
                <input
                  id="hire-networks"
                  type="text"
                  value={networks}
                  onChange={(e) => setNetworks(e.target.value)}
                  placeholder="Meta, Google, TikTok"
                  className="input-dark"
                />
              </div>
              <div>
                <label htmlFor="hire-launch" className="label-dark">
                  Target launch date
                </label>
                <input
                  id="hire-launch"
                  type="date"
                  value={launchDate}
                  onChange={(e) => setLaunchDate(e.target.value)}
                  className="input-dark font-mono"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                <p className="label-dark">Engagement summary</p>
                <div className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Service line</span>
                    <span className="font-semibold text-slate-100">{line.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Package</span>
                    <span className="font-semibold text-slate-100">
                      {selectedPackage ? selectedPackage.name : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Price</span>
                    <span className="font-mono font-bold text-emerald-300">
                      {selectedPackage ? selectedPackage.priceLabel : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="shrink-0 text-slate-500">{urlField.summaryLabel}</span>
                    <span className="min-w-0 truncate font-mono text-slate-200">{storeUrl.trim() || '—'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Monthly ad spend</span>
                    <span className="font-mono text-slate-200">
                      {adSpend ? fmtUSD(Number(adSpend) || 0) : '—'}
                    </span>
                  </div>
                  {scope.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                      {scope.map((s) => (
                        <span
                          key={s}
                          className="rounded-md border border-cyan-700/50 bg-cyan-950/40 px-2 py-0.5 font-mono text-[10px] text-cyan-200"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                  {prefill.recovery != null && (
                    <div className="flex justify-between border-t border-slate-800 pt-2">
                      <span className="text-slate-500">Projected monthly recovery</span>
                      <span className="font-mono font-bold text-emerald-300">
                        {fmtUSD(prefill.recovery)}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <p className="rounded-lg border border-emerald-800/50 bg-emerald-950/30 px-4 py-3 text-xs leading-relaxed text-emerald-100/90">
                <ShieldCheck className="mr-1.5 inline h-4 w-4 text-emerald-300" />
                {VERIFICATION_GUARANTEE}
              </p>

              <div>
                <label htmlFor="hire-name" className="label-dark">
                  Your name <span className="text-rose-300" aria-hidden="true">*</span>
                </label>
                <input
                  id="hire-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jordan Ellis"
                  className="input-dark"
                  autoComplete="name"
                />
              </div>
              <div>
                <label htmlFor="hire-email" className="label-dark">
                  Work email *
                </label>
                <input
                  id="hire-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jordan@brand.com"
                  className="input-dark"
                  autoComplete="email"
                />
              </div>
              {!user && (
                <div>
                  <label htmlFor="hire-email-confirm" className="label-dark">
                    Confirm email *
                  </label>
                  <input
                    id="hire-email-confirm"
                    type="email"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                    placeholder="Retype the same address"
                    className="input-dark"
                    autoComplete="email"
                  />
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                    Your project is keyed to this address — a typo here would lock you out
                    of the portal you open next.
                  </p>
                </div>
              )}
              <div>
                <label htmlFor="hire-notes" className="label-dark">
                  Anything we should know
                </label>
                <textarea
                  id="hire-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Current stack, blockers, timeline pressure…"
                  rows={3}
                  className="input-dark resize-none"
                />
              </div>
            </div>
          )}
            </>
          )}
        </div>

        {/* Footer */}
        {submittedId ? (
          <div className="border-t border-slate-800/80 px-6 py-4">
            {!fakeSubmit && (
              <p className="mb-3 text-sm leading-relaxed text-slate-300">
                Your portal opens after sign-in — use{' '}
                <span className="font-mono font-bold text-slate-100">{email.trim().toLowerCase()}</span>,
                the exact email on this order. New here? Create your account with that same
                address and your project will be waiting.
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={onClose} className="btn-ghost !px-4 !py-2.5">
              Back to site
            </button>
            {!fakeSubmit && (
              <button type="button" onClick={goToPortal} className="btn-primary !px-6 !py-2.5">
                Open your project portal <ArrowRight className="h-4 w-4" />
              </button>
            )}
            </div>
          </div>
        ) : (
        <div className="border-t border-slate-800/80">
          {step === STEPS.length - 1 && (
            <p className="px-6 pt-4 text-center text-xs leading-relaxed text-slate-400">
              Submitting places your project in intake — nothing is charged here. Payments are
              made directly to the studio and verified by hand; the{' '}
              <a href="/terms" target="_blank" rel="noreferrer" className="text-cyan-400 underline decoration-cyan-800 underline-offset-2">
                Terms &amp; Refunds
              </a>{' '}
              explain exactly how that works.
            </p>
          )}
          <div className="flex items-center justify-between gap-3 px-6 py-4">
          <button
            type="button"
            onClick={back}
            disabled={step === 0 || submitting}
            className="btn-ghost !px-4 !py-2.5 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" /> Back
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" onClick={next} className="btn-primary !px-6 !py-2.5">
              Continue <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={submitting}
              className="btn-primary !px-6 !py-2.5"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Submitting…
                </>
              ) : (
                <>
                  Submit order <Check className="h-4 w-4" />
                </>
              )}
            </button>
          )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
