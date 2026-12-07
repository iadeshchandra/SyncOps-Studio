import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  Github,
  KeyRound,
  Loader2,
  LogIn,
  Mail,
  Puzzle,
  ShieldCheck,
  Store,
  Tag,
  X,
} from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ExtensionCard, {
  ExtensionIcon,
  storeChipLabel,
  storeChipStyle,
} from '../components/ExtensionCard';
import { useJsonLd, usePageMeta } from '../lib/meta';
import { usePublicExtensions } from '../lib/extensions';
import { usePublicExtMonetization } from '../lib/extMonetization';
import { useAuth } from '../lib/auth';
import {
  createPurchase,
  myLicenses,
  myPurchases,
  submitClaim,
  type ExtPurchase,
} from '../lib/extCommerce';
import { displayStatus, type ExtensionLicense } from '../lib/licenses';
import { getPaymentSettings, type PaymentSettings } from '../lib/payments';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle } from '../lib/leads';
import { pingLeadAlert } from '../lib/leadAlert';
import { cx } from '../lib/format';
import type { ExtensionRecord, ExtensionScreenshot } from '../data/extensions';
import type { ExtPlan, ExtPlansDoc, ExtFeaturesDoc } from '../data/extMonetization';

/**
 * The single public page for one extension — /extensions/<slug> —
 * rendered entirely from its record. The layout follows the Chrome
 * Web Store's single-item anatomy — identity header card, screenshot
 * gallery, two-column body with a store sidebar (the two install
 * doors, additional information, privacy practices, support) — while
 * every word still comes from the record and the honesty laws hold:
 * no ratings, no user counts, nothing the record cannot prove.
 *
 * Install honesty law (from the content pack): while the record's
 * store_status is not 'live', the words "Add to Chrome" appear
 * nowhere; the store route shows the record's non-clickable state
 * chip; the ZIP route leads only when a verified zip_url exists —
 * a null zip_url renders no download button at all. The download is
 * never gated behind an email; the optional updates capture sits
 * beside it.
 */

const ORIGIN = 'https://syncopsstudio.web.app';

/** Desktop Chrome detection for the browser-aware install section.
 *  Chrome/Chromium on a non-mobile device only; Edge/Opera/Samsung
 *  tokens excluded (their UA also carries "Chrome/"). */
function detectDesktopChrome(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent ?? '';
  const uaData = (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile) return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (/Edg\/|OPR\/|SamsungBrowser\//i.test(ua)) return false;
  return /Chrome\/|Chromium\/|CriOS\//.test(ua);
}

function Shot({ shot, className }: { shot: ExtensionScreenshot; className?: string }) {
  if (!shot.url) return null;
  return (
    <figure className={className}>
      <img
        src={shot.url}
        alt={shot.alt}
        className="w-full rounded-lg border border-slate-800 object-cover"
        loading="lazy"
      />
      <figcaption className="mt-2 text-xs leading-relaxed text-slate-500">
        {shot.caption}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Updates-list capture — beside the download, never in front of it.   */
/* The lead source is slug-derived ('<slug>-launch'), which for the    */
/* first record is exactly the existing 'pixel-auditor-launch' list:   */
/* the promise made to that list is the promise this block makes.      */
/* ------------------------------------------------------------------ */

function UpdatesCapture({ rec }: { rec: ExtensionRecord }) {
  const source = `${rec.identity.slug}-launch`;
  const [email, setEmail] = useState('');
  // Honeypot, same pattern as the tool gates: a field no human ever
  // sees or fills. A value here means a bot — the form then behaves
  // exactly as normal (same thank-you) but saves nothing.
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(source) ? 'done' : 'idle',
  );
  const [note, setNote] = useState(() =>
    hasLeadThrottle(source) ? 'You are already on the updates list from this browser.' : '',
  );
  const shownAt = useRef(Date.now());
  const live = rec.distribution.store_status === 'live';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setNote('Enter a valid email — that is all this needs.');
      return;
    }
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped, or submitted faster than a person could read
      // the form: normal success appearance, save nothing.
      setState('done');
      setNote(
        live
          ? 'You are on the updates list. One email when a new version is released — nothing else.'
          : 'You are on the list. Install help, one email per new version, and one when the one-click Store listing goes live — nothing else.',
      );
      return;
    }
    if (hasLeadThrottle(source)) {
      // Already sent from this browser — show the done state, save nothing twice.
      setState('done');
      setNote('You are already on the updates list from this browser.');
      return;
    }
    setState('saving');
    const saved = await saveLead({
      email: value,
      domain: `${rec.identity.name} updates list`,
      score: 0,
      grade: '—',
      source,
    });
    if (saved) setLeadThrottle(source);
    if (saved) {
      pingLeadAlert(
        `${rec.identity.name} updates list`,
        rec.identity.slug,
        'Wants install help + update alerts',
      );
      setState('done');
      setNote(
        live
          ? 'You are on the updates list. One email when a new version is released — nothing else.'
          : 'You are on the list. Install help, one email per new version, and one when the one-click Store listing goes live — nothing else.',
      );
    } else {
      setState('idle');
      setNote('That did not save — please try again in a moment.');
    }
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Mail className="h-4 w-4 text-emerald-300" />
        {live ? 'Want update alerts?' : 'Want a hand, and a heads-up when this gets easier?'}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">
        {live
          ? `Leave your email and we'll send one email when a new version of ${rec.identity.name} is released. That's all — no newsletter, no sequence. (Store installs update automatically; alerts matter most if you installed the direct download.)`
          : "Leave your email and we'll send the install steps in writing, plus one email when a new version is released and one when the one-click Chrome Web Store listing goes live. That's all — no newsletter, no sequence."}
      </p>
      {state === 'done' ? (
        <p className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> {note}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-2 sm:flex-row">
          {/* Honeypot: off-screen, invisible to people and screen readers.
              A filled trap means a bot — handled in submit, never stored. */}
          <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden">
            <label htmlFor={`updates-website-${rec.identity.slug}`}>Website</label>
            <input
              id={`updates-website-${rec.identity.slug}`}
              name="website"
              type="text"
              autoComplete="off"
              tabIndex={-1}
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
            />
          </div>
          <label className="sr-only" htmlFor={`updates-email-${rec.identity.slug}`}>
            Email for install help + update alerts
          </label>
          <input
            id={`updates-email-${rec.identity.slug}`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="input-dark flex-1"
          />
          <button type="submit" className="btn-ghost whitespace-normal min-[420px]:whitespace-nowrap" disabled={state === 'saving'}>
            {state === 'saving' && <Loader2 className="h-4 w-4 animate-spin" />}
            Email me install help + update alerts
          </button>
        </form>
      )}
      {state !== 'done' && note && <p className="mt-2 text-xs text-rose-300">{note}</p>}
      <p className="mt-3 text-xs text-slate-500">
        Optional, and beside the download — never in front of it. The download above needs
        no email at all.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pricing + the built-in purchase flow.                               */
/*                                                                     */
/* A plan with a checkoutUrl keeps the external checkout — it always  */
/* wins. Every other plan sells through the built-in flow (the ext    */
/* universe only, lib/extCommerce): one account for services and      */
/* extensions alike, so a signed-out visitor is sent to /login with   */
/* a return path to this page and the flow resumes; a signed-in       */
/* buyer starts a purchase at the PLAN RECORD's price (never a typed  */
/* amount), pays the studio directly through the published payment   */
/* methods, submits the transaction ID, and the owner verifies and    */
/* approves from the console — approval issues the license, and the   */
/* buyer generates their own key in their dashboard.                  */
/* ------------------------------------------------------------------ */

function PaymentInstructions({
  settings,
  amountLabel,
}: {
  settings: PaymentSettings | null;
  amountLabel: string;
}) {
  if (!settings) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the studio&apos;s payment details…
      </p>
    );
  }
  const methods = settings.methods.filter((m) => m.enabled);
  return (
    <div>
      <p className="text-sm leading-relaxed text-slate-300">
        Pay exactly <strong className="text-white">{amountLabel}</strong> using any method
        below, then submit the transaction ID from your payment app. The studio verifies it
        by hand — your license is issued the moment it is approved.
      </p>
      {methods.length === 0 && !settings.bkashNumber && (
        <p className="mt-3 text-sm text-slate-400">
          The studio has not published payment details here yet — email{' '}
          <a href="mailto:iadeshchandra@gmail.com" className="text-emerald-300 underline-offset-4 hover:underline">
            iadeshchandra@gmail.com
          </a>{' '}
          and we will send them.
        </p>
      )}
      <div className="mt-4 space-y-4">
        {methods.map((m) => (
          <div key={m.id} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <p className="text-sm font-semibold text-slate-100">{m.label}</p>
            {m.number && (
              <p className="mt-1 break-all font-mono text-sm text-emerald-200">{m.number}</p>
            )}
            {m.details && (
              <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-300">{m.details}</p>
            )}
            {m.qrDataUrl && (
              <img
                src={m.qrDataUrl}
                alt={`${m.label} QR code`}
                className="mt-3 w-44 rounded-md border border-slate-800 bg-white p-1.5"
                loading="lazy"
              />
            )}
            {m.link && (
              <p className="mt-2">
                <a
                  href={m.link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-300 underline-offset-4 hover:underline"
                >
                  Pay via link <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </p>
            )}
            {m.instructions.length > 0 && (
              <ol className="mt-2.5 list-decimal space-y-1 pl-5 text-sm text-slate-400">
                {m.instructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            )}
          </div>
        ))}
        {methods.length === 0 && settings.bkashNumber && (
          <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <p className="text-sm font-semibold text-slate-100">bKash (Send Money)</p>
            <p className="mt-1 font-mono text-sm text-emerald-200">{settings.bkashNumber}</p>
            {settings.bkashQrDataUrl && (
              <img
                src={settings.bkashQrDataUrl}
                alt="bKash QR code"
                className="mt-3 w-44 rounded-md border border-slate-800 bg-white p-1.5"
                loading="lazy"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ExtensionPricing({
  rec,
  plansDoc,
  featuresDoc,
}: {
  rec: ExtensionRecord;
  plansDoc: ExtPlansDoc;
  featuresDoc: ExtFeaturesDoc;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const slug = rec.identity.slug;
  const [purchases, setPurchases] = useState<ExtPurchase[]>([]);
  const [licenses, setLicenses] = useState<ExtensionLicense[]>([]);
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  const [txn, setTxn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!user) {
      setPurchases([]);
      setLicenses([]);
      return;
    }
    try {
      const [p, l] = await Promise.all([myPurchases(user.uid), myLicenses(user.uid)]);
      setPurchases(p.filter((x) => x.extensionSlug === slug));
      setLicenses(l.filter((x) => x.extensionSlug === slug));
    } catch {
      /* keep whatever is already shown — the dashboard is the record */
    }
  }, [user, slug]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    getPaymentSettings()
      .then((s) => {
        if (!cancelled) setSettings(s);
      })
      .catch(() => {
        /* the panel explains the fallback when settings stay null */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const ownedFor = (planId: string): ExtensionLicense | null =>
    licenses.find((l) => l.planId === planId && displayStatus(l) === 'active') ?? null;
  // myPurchases returns newest first, so the first match is the live one.
  const purchaseFor = (planId: string): ExtPurchase | null =>
    purchases.find((p) => p.planId === planId) ?? null;

  const startBuy = async (plan: ExtPlan) => {
    if (!user) {
      navigate('/login', { state: { from: `/extensions/${slug}` } });
      return;
    }
    setError('');
    setBusy(true);
    try {
      const purchase = await createPurchase({
        slug,
        plan,
        buyerUid: user.uid,
        buyerEmail: user.email,
      });
      setPurchases((prev) => [purchase, ...prev]);
      setTxn('');
      setOpenPlanId(plan.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The purchase could not be started — try again.');
    } finally {
      setBusy(false);
    }
  };

  const claim = async (purchase: ExtPurchase) => {
    setError('');
    setBusy(true);
    try {
      const updated = await submitClaim(purchase, txn);
      setPurchases((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setTxn('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The claim could not be submitted — try again.');
    } finally {
      setBusy(false);
    }
  };

  const priceLine = (plan: ExtPlan) => (
    <>
      {plan.price > 0 ? `${plan.currency} ${plan.price}` : 'Free'}
      {plan.price > 0 && (
        <span className="ml-1 text-sm font-medium text-slate-400">
          {plan.period === 'monthly' ? '/ month' : plan.period === 'yearly' ? '/ year' : 'one-time'}
        </span>
      )}
    </>
  );

  const openPlan = plansDoc.plans.find((p) => p.id === openPlanId) ?? null;
  const openPurchase = openPlan ? purchaseFor(openPlan.id) : null;
  const openOwned = openPlan ? ownedFor(openPlan.id) : null;

  return (
    <section aria-label="Pricing" className="mt-16">
      <h2 className="flex items-center gap-2 text-xl font-bold text-white">
        <Tag className="h-5 w-5 text-emerald-300" /> Pricing
      </h2>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {plansDoc.plans.map((plan) => {
          if (!plan.active) return null;
          const owned = ownedFor(plan.id);
          const purchase = purchaseFor(plan.id);
          return (
            <div
              key={plan.id}
              className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-white">{plan.name}</h3>
                {plansDoc.defaultPlanId === plan.id && (
                  <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    Default plan
                  </span>
                )}
              </div>
              <p className="mt-3 text-2xl font-bold text-white">{priceLine(plan)}</p>
              <ul className="mt-4 flex-1 space-y-2">
                {(plansDoc.featureMatrix[plan.id] ?? []).map((fid) => (
                  <li key={fid} className="flex gap-2 text-sm text-slate-300">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                    {featuresDoc.features.find((f) => f.id === fid)?.label ?? fid}
                  </li>
                ))}
              </ul>
              {plan.checkoutUrl ? (
                <a
                  href={plan.checkoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary mt-5 w-full text-center"
                >
                  Get {plan.name}
                </a>
              ) : owned ? (
                <div className="mt-5 rounded-md border border-emerald-800/60 bg-emerald-950/40 px-3.5 py-3">
                  <p className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                    <KeyRound className="h-4 w-4" /> You own this plan
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {owned.expiresAt
                      ? `Active until ${owned.expiresAt}.`
                      : 'Active — lifetime, no expiry.'}{' '}
                    Your license and key live in{' '}
                    <Link to="/client/dashboard" className="text-emerald-300 underline-offset-4 hover:underline">
                      your dashboard
                    </Link>
                    .
                  </p>
                </div>
              ) : purchase?.status === 'claim-submitted' ? (
                <p className="mt-5 rounded-md border border-amber-700/50 bg-amber-950/30 px-3.5 py-3 text-sm leading-relaxed text-amber-200">
                  Payment claimed — the studio is verifying your transaction ID. Your
                  license appears in your dashboard the moment it is approved.
                </p>
              ) : purchase?.status === 'awaiting-payment' ? (
                <button
                  type="button"
                  className="btn-primary mt-5 w-full"
                  onClick={() => {
                    setError('');
                    setTxn('');
                    setOpenPlanId(openPlanId === plan.id ? null : plan.id);
                  }}
                >
                  <CreditCard className="h-4 w-4" /> Payment steps &amp; claim
                </button>
              ) : (
                <>
                  {purchase?.status === 'rejected' && (
                    <p className="mt-5 rounded-md border border-rose-800/60 bg-rose-950/30 px-3.5 py-3 text-sm leading-relaxed text-rose-200">
                      The last payment claim could not be verified.
                      {purchase.decisionNote && <> Studio note: {purchase.decisionNote}</>}
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn-primary mt-5 w-full"
                    disabled={busy}
                    onClick={() => void startBuy(plan)}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : user ? (
                      <CreditCard className="h-4 w-4" />
                    ) : (
                      <LogIn className="h-4 w-4" />
                    )}
                    {user
                      ? purchase?.status === 'rejected'
                        ? `Buy ${plan.name} again`
                        : `Buy ${plan.name}`
                      : 'Sign in to buy'}
                  </button>
                  {!user && (
                    <p className="mt-2 text-center text-xs text-slate-500">
                      One account for services and extensions — sign in or create one
                      and you land right back here.
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      {openPlan && !openPlan.checkoutUrl && (
        <div className="mt-5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-white">
              {openPlan.name} — {openPurchase ? `${openPurchase.currency} ${openPurchase.price}` : priceLine(openPlan)}
            </h3>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
              onClick={() => setOpenPlanId(null)}
            >
              <X className="h-3.5 w-3.5" /> Close
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
          {openOwned ? (
            <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              Approved — you own this plan. Manage your license and generate your key in{' '}
              <Link to="/client/dashboard" className="font-semibold underline underline-offset-4">
                your dashboard
              </Link>
              .
            </p>
          ) : openPurchase?.status === 'awaiting-payment' ? (
            <div className="mt-4">
              <PaymentInstructions
                settings={settings}
                amountLabel={`${openPurchase.currency} ${openPurchase.price}`}
              />
              <form
                className="mt-5 flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void claim(openPurchase);
                }}
              >
                <label className="sr-only" htmlFor="ext-claim-txn">
                  Transaction ID from your payment app
                </label>
                <input
                  id="ext-claim-txn"
                  className="input-dark flex-1"
                  placeholder="Transaction ID (e.g. bKash TrxID)"
                  value={txn}
                  onChange={(e) => setTxn(e.target.value)}
                />
                <button type="submit" className="btn-primary whitespace-nowrap" disabled={busy || !txn.trim()}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  I&apos;ve paid — submit claim
                </button>
              </form>
              <p className="mt-2 text-xs text-slate-500">
                Nothing is charged by this page — you pay the studio directly, and the
                claim only tells the studio where to look.
              </p>
            </div>
          ) : openPurchase?.status === 'claim-submitted' ? (
            <p className="mt-3 text-sm leading-relaxed text-amber-200">
              Claim submitted (transaction ID {openPurchase.txnId}). The studio verifies
              payments by hand — when yours is approved, your license appears in your
              dashboard and this card flips to “You own this plan”.
            </p>
          ) : openPurchase?.status === 'rejected' ? (
            <p className="mt-3 text-sm leading-relaxed text-rose-200">
              This claim could not be verified.
              {openPurchase.decisionNote && <> Studio note: {openPurchase.decisionNote}</>}{' '}
              You can start a fresh purchase from the plan card above.
            </p>
          ) : (
            <p className="mt-3 text-sm text-slate-400">
              Use the Buy button on the plan card to start — the payment steps appear here.
            </p>
          )}
        </div>
      )}
      {error && !openPlan && <p className="mt-3 text-sm text-rose-300">{error}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

export default function ExtensionDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { extensions, loading } = usePublicExtensions();
  const rec = extensions.find((e) => e.identity.slug === slug) ?? null;
  const { plans: extPlans, features: extFeatures } = usePublicExtMonetization(rec?.identity.slug);
  const [desktopChrome] = useState<boolean>(detectDesktopChrome);
  const [lightbox, setLightbox] = useState<ExtensionScreenshot | null>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const [showBar, setShowBar] = useState(false);
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => setShowBar(!e.isIntersecting), {
      threshold: 0,
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [rec]);

  usePageMeta(
    rec?.seo.title || 'Extension — SyncOps Studio',
    rec?.seo.metaDescription ||
      'A SyncOps Studio Chrome extension — free, local-first, and honest about what it can and cannot see.',
  );

  const softwareLd = useMemo(() => {
    if (!rec) return null;
    const d = rec.distribution;
    const ld: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: rec.identity.name,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Chrome',
      softwareVersion: d.current_version,
      description: rec.identity.shortDescription,
      url: `${ORIGIN}/extensions/${rec.identity.slug}`,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@type': 'Organization', name: 'SyncOps Studio' },
    };
    // downloadUrl exists only when a verified ZIP does; while the
    // store status is not 'live', no store URL appears anywhere in
    // the structured data — there is none.
    if (d.zip_url) ld.downloadUrl = d.zip_url;
    return ld;
  }, [rec]);
  useJsonLd('extension-software', softwareLd ?? {});

  const crumbsLd = useMemo(() => {
    if (!rec) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Extensions', item: `${ORIGIN}/extensions` },
        {
          '@type': 'ListItem',
          position: 3,
          name: rec.identity.name.replace(/^SyncOps /, ''),
          item: `${ORIGIN}/extensions/${rec.identity.slug}`,
        },
      ],
    };
  }, [rec]);
  useJsonLd('extension-crumbs', crumbsLd ?? {});

  const faqLd = useMemo(() => {
    if (!rec || rec.seo.faq.length === 0) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: rec.seo.faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    };
  }, [rec]);
  useJsonLd('extension-faq', faqLd ?? {});

  if (!rec) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-16 text-center sm:px-6">
          <Puzzle className="mx-auto h-10 w-10 text-slate-600" />
          <h1 className="h-display mt-5 text-2xl">
            {loading ? 'Loading…' : "This extension isn't published here"}
          </h1>
          <p className="mt-3 leading-relaxed text-slate-400">
            {loading
              ? 'One moment.'
              : 'It may be hidden, archived, or not built yet. The hub lists every extension that is live.'}
          </p>
          {!loading && (
            <Link to="/extensions" className="btn-primary mt-6 inline-flex">
              See all SyncOps extensions <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </main>
        <Footer />
      </div>
    );
  }

  const d = rec.distribution;
  const pc = rec.pageContent;
  const storeLive = d.store_status === 'live' && !!d.store_url;
  const shotRank = (ref: string) =>
    ref.startsWith('H-') ? 0 : ref.startsWith('U-') ? 1 : ref.startsWith('I-') ? 2 : 3;
  const galleryShots = pc.screenshots
    .filter((s) => s.url)
    .sort((a, b) => shotRank(a.ref) - shotRank(b.ref) || a.ref.localeCompare(b.ref));
  const latestEntry = d.changelog[0] ?? null;
  const others = extensions.filter((e) => e.identity.slug !== rec.identity.slug);
  const shotForStep = (ref?: string) =>
    ref ? pc.screenshots.find((s) => s.ref === ref && s.url) : undefined;
  const privacyUrl = rec.storeListingMirror.privacyPolicyUrl;

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-6xl px-4 pb-20 pt-12 sm:px-6">
        {/* ---- Sticky install bar (appears once the header card scrolls away) ---- */}
        {showBar && (
          <div className="sticky top-16 z-30 -mx-4 border-b border-slate-800 bg-slate-950/92 px-4 py-2.5 backdrop-blur-xl sm:-mx-6 sm:px-6">
            <div className="flex items-center gap-3">
              <ExtensionIcon rec={rec} className="h-8 w-8 shrink-0" />
              <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-100">
                {rec.identity.name}
                <span className="telemetry ml-2 text-slate-500">v{d.current_version}</span>
              </p>
              {storeLive ? (
                <a
                  href={d.store_url as string}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary !px-3.5 !py-2.5 text-sm"
                >
                  Add to Chrome
                </a>
              ) : d.zip_url ? (
                <a href={d.zip_url} className="btn-primary !px-3.5 !py-2.5 text-sm" download>
                  <Download className="h-4 w-4" /> Download
                </a>
              ) : (
                <span
                  className={cx('telemetry inline-block rounded px-2 py-1', storeChipStyle(rec))}
                >
                  {storeChipLabel(rec)}
                </span>
              )}
            </div>
          </div>
        )}

        {/* ---- Store header card — identity first, like a store listing ---- */}
        <div ref={heroRef} className="glass mt-6 rounded-xl p-6 sm:p-8">
          <p className="eyebrow">
            <Link to="/extensions" className="transition-colors hover:text-emerald-300">
              extensions
            </Link>{' '}
            · {rec.identity.category}
          </p>
          <div className="mt-5 flex flex-col gap-6 lg:flex-row lg:items-start">
            <div className="flex min-w-0 flex-1 items-start gap-5">
              <ExtensionIcon
                rec={rec}
                className="h-24 w-24 shrink-0 sm:h-28 sm:w-28"
              />
              <div className="min-w-0">
                <h1 className="h-display text-3xl leading-tight sm:text-4xl">
                  {rec.identity.name}
                </h1>
                <p className="mt-2 text-lg leading-snug text-slate-300">
                  {rec.identity.tagline}
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  by <span className="font-semibold text-slate-200">SyncOps Studio</span>
                </p>
                <div className="telemetry mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-slate-400">
                  <span className="text-emerald-300">{rec.identity.priceLabel}</span>
                  <span>{rec.identity.browsers.join(' · ')}</span>
                  <span>{rec.identity.category}</span>
                  <span>v{d.current_version}</span>
                  {latestEntry?.date && <span>Updated {latestEntry.date}</span>}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-stretch gap-2.5 lg:w-60">
              {storeLive ? (
                <a
                  href={d.store_url as string}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary justify-center"
                >
                  Add to Chrome
                </a>
              ) : d.zip_url ? (
                <a href={d.zip_url} className="btn-primary justify-center" download>
                  <Download className="h-4 w-4" /> {d.download_label}
                </a>
              ) : null}
              {d.github_repo_url && (
                <a
                  href={d.github_repo_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-ghost justify-center"
                >
                  <Github className="h-4 w-4" /> View on GitHub
                </a>
              )}
              {!storeLive && (
                <span
                  className={cx(
                    'telemetry inline-block rounded px-2 py-1 text-center',
                    storeChipStyle(rec),
                  )}
                  aria-label={`Store status: ${storeChipLabel(rec)}`}
                >
                  {storeChipLabel(rec)}
                </span>
              )}
              {/* True only while the extension is free-only: the day a
                  paid plan is published, buying needs an account, and
                  this line must not promise otherwise. */}
              {!(extPlans.plansPublished && extPlans.plans.some((plan) => plan.active)) && (
                <p className="text-center text-xs leading-relaxed text-slate-500">
                  No account, no sign-up, nothing collected.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* ---- Screenshot gallery ---- */}
        {galleryShots.length > 0 && (
          <section aria-label="Screenshots" className="mt-10">
            <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3">
              {galleryShots.map((s) => (
                <figure key={s.ref} className="shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => setLightbox(s)}
                    className="block cursor-zoom-in"
                    aria-label={`Enlarge screenshot: ${s.alt}`}
                  >
                    <img
                      src={s.url}
                      alt={s.alt}
                      className="h-52 w-auto max-w-[82vw] rounded-lg border border-slate-800 object-cover sm:h-64"
                      loading="lazy"
                    />
                  </button>
                  <figcaption className="mt-2 max-w-[82vw] text-xs leading-relaxed text-slate-500">
                    {s.caption}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* ---- Body: main column + store sidebar ---- */}
        <div className="mt-12 grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="min-w-0">
            {/* Overview */}
            <section aria-label="Overview">
              <h2 className="h-display text-2xl">Overview</h2>
              <p className="mt-4 text-lg font-medium leading-relaxed text-slate-100">
                {pc.hero.headline}
              </p>
              <p className="mt-3 leading-relaxed text-slate-300">{pc.hero.subline}</p>
              {pc.hero.coverageSummary && (
                <p className="mt-4 text-sm leading-relaxed text-slate-400">
                  {pc.hero.coverageSummary}
                </p>
              )}
              <h3 className="h-display mt-10 text-xl">
                Use it — in {pc.useSteps.length || 3} steps
              </h3>
              <ol className="mt-5 space-y-5">
                {pc.useSteps.map((step) => (
                  <li key={step.n}>
                    <p className="font-semibold text-slate-100">
                      {step.n}. {step.title}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-400">{step.body}</p>
                  </li>
                ))}
              </ol>
              {pc.funnelWalk && (
                <div className="glass mt-8 rounded-lg p-6">
                  <h3 className="h-display text-lg">The funnel walk</h3>
                  <p className="mt-2 leading-relaxed text-slate-400">{pc.funnelWalk}</p>
                </div>
              )}
            </section>

            {/* Install */}
            <section id="install" aria-label="Install" className="mt-16 scroll-mt-32">
              <h2 className="h-display text-2xl">Install {rec.identity.name}</h2>
              <p className="mt-3 leading-relaxed text-slate-400">
                There are two ways to install this extension. Both install the{' '}
                <strong className="text-slate-200">same extension</strong> — the difference
                is only how it gets into Chrome, and how it updates.
              </p>
              <p className="mt-3 leading-relaxed text-slate-400">
                <strong className="text-slate-200">Chrome Web Store</strong> — the automatic
                route. One-click install, and Chrome updates the extension automatically.{' '}
                <strong className="text-slate-200">Direct download from GitHub</strong> —
                the manual route that works today. You download a .zip file and load it
                using Chrome&apos;s Developer mode. It takes about a minute, the steps are
                below, and updates are manual. This stays available after the Store listing
                opens, as the beta / direct route.
              </p>

              {!desktopChrome ? (
                <div className="mt-8 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-6">
                  <p className="leading-relaxed text-slate-200">
                    <strong>
                      Open this page in Chrome on a computer to install — Chrome extensions
                      don&apos;t run on phones.
                    </strong>
                  </p>
                  <p className="mt-2 leading-relaxed text-slate-400">
                    {rec.identity.name} is a Chrome extension, and Chrome extensions only
                    run in Chrome on a computer (Windows, Mac, Linux, Chromebook). If
                    you&apos;re reading this on a phone or in another browser, open this
                    same page in desktop Chrome when you&apos;re at a computer — installing
                    takes about a minute from there.
                  </p>
                  {d.zip_url && (
                    <p className="mt-3 text-sm text-slate-400">
                      Fetching the file for a computer later?{' '}
                      <a
                        href={d.zip_url}
                        className="font-medium text-cyan-300 underline"
                        download
                      >
                        Download the extension (.zip)
                      </a>{' '}
                      — it can only be installed from desktop Chrome.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  {/* Store route */}
                  <div className="glass mt-8 rounded-lg p-6">
                    <h3 className="h-display flex items-center gap-2 text-lg">
                      <Store className="h-5 w-5 text-emerald-300" /> Chrome Web Store —
                      automatic
                    </h3>
                    {storeLive ? (
                      <>
                        <div className="mt-4">
                          <a
                            href={d.store_url as string}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-primary"
                          >
                            Add to Chrome
                          </a>
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-slate-400">
                          One click, straight from the Chrome Web Store — and Chrome keeps
                          this install updated automatically.
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="mt-4">
                          <span
                            className={cx(
                              'telemetry inline-block rounded px-2 py-1',
                              storeChipStyle(rec),
                            )}
                            aria-label={`Store status: ${storeChipLabel(rec)}`}
                          >
                            {storeChipLabel(rec)}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-relaxed text-slate-400">
                          {d.store_status === 'in-review'
                            ? 'The listing has been submitted to Google and is awaiting approval. When it goes live, this is where the one-click Add to Chrome button will appear. Until then, the direct download below is the way in, and it works today.'
                            : "The Web Store listing is being prepared. When it is approved, this is where the one-click Add to Chrome button will appear — we won't show you a button that isn't real. Until then, the direct download below is the way in, and it works today."}
                        </p>
                      </>
                    )}
                  </div>

                  {/* Direct route */}
                  <div className="glass mt-6 rounded-lg p-6">
                    <h3 className="h-display flex items-center gap-2 text-lg">
                      <Github className="h-5 w-5 text-emerald-300" />
                      {storeLive
                        ? 'Direct download from GitHub — the beta / direct route'
                        : 'Direct download from GitHub — install it today, in about a minute'}
                    </h3>
                    {storeLive && (
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">
                        Prefer not to use the Store, or testing a build? The same extension
                        is available as a direct download. Installing it uses Chrome&apos;s
                        Developer mode — five steps, about a minute — and updates are
                        manual.
                      </p>
                    )}
                    {d.zip_url ? (
                      <>
                        <div className="mt-4">
                          <a href={d.zip_url} className="btn-primary" download>
                            <Download className="h-4 w-4" /> {d.download_label}
                          </a>
                          <span className="telemetry ml-3 text-slate-500">
                            v{d.current_version} · {rec.identity.priceLabel} ·{' '}
                            {rec.identity.browsers.join(' · ')}
                          </span>
                        </div>
                        <p className="mt-3 text-sm text-slate-400">
                          No email needed, no account — the download starts when you click.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          This is the same file as the GitHub Release for v
                          {d.current_version} — one canonical ZIP, served from both places.
                        </p>
                      </>
                    ) : (
                      <p className="mt-3 text-sm leading-relaxed text-slate-400">
                        The download button appears here the moment the verified release
                        file is published — we never link a file we have not verified, and
                        a button to a missing file is worse than no button. When it opens,
                        installing is exactly the steps below.
                      </p>
                    )}

                    <ol className="mt-6 space-y-5">
                      {pc.installSteps.map((step) => {
                        const shot = shotForStep(step.screenshotRef);
                        return (
                          <li key={step.n} className="grid gap-4 sm:grid-cols-[1fr_240px]">
                            <div>
                              <p className="font-semibold text-slate-100">
                                {step.n}. {step.title}
                              </p>
                              <p className="mt-1 text-sm leading-relaxed text-slate-400">
                                {step.body}
                              </p>
                            </div>
                            {shot && <Shot shot={shot} />}
                          </li>
                        );
                      })}
                    </ol>

                    <div className="mt-8">
                      <UpdatesCapture rec={rec} />
                    </div>
                  </div>
                </>
              )}
              {!desktopChrome && (
                <div className="mt-6">
                  <UpdatesCapture rec={rec} />
                </div>
              )}
            </section>

            {/* Pricing — rendered only when the owner publishes plans
                for this extension (console → Extensions → Monetization
                → Plans). The data lives in ext_plans / ext_features,
                fully separate from this record: plan names, prices and
                feature lists are the owner's console words, and the
                section vanishes the moment publishing is switched off.
                Plans with a checkoutUrl keep the external checkout;
                the rest sell through the built-in purchase flow. */}
            {extPlans.plansPublished && extPlans.plans.some((plan) => plan.active) && (
              <ExtensionPricing rec={rec} plansDoc={extPlans} featuresDoc={extFeatures} />
            )}

            {/* What's new */}
            <section aria-label="What's new and version history" className="mt-16">
              <h2 className="h-display text-2xl">What&apos;s new</h2>
              <p className="telemetry mt-3 text-emerald-300">
                Current version: v{d.current_version}
              </p>
              {pc.updateNote && (
                <p className="mt-3 leading-relaxed text-slate-400">{pc.updateNote}</p>
              )}
              {latestEntry && (
                <div className="mt-6 rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-5">
                  <p className="flex flex-wrap items-baseline gap-3">
                    <span className="font-semibold text-slate-100">
                      v{latestEntry.version}
                    </span>
                    <span className="telemetry text-slate-400">
                      {latestEntry.date ?? 'release date pending'}
                    </span>
                    <span className="telemetry rounded bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
                      latest
                    </span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    {latestEntry.notes}
                  </p>
                </div>
              )}
              {d.changelog.length > 1 && (
                <div className="mt-4 space-y-3">
                  {d.changelog.slice(1).map((entry) => (
                    <div
                      key={entry.version}
                      className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                    >
                      <p className="flex flex-wrap items-baseline gap-3">
                        <span className="font-semibold text-slate-100">
                          v{entry.version}
                        </span>
                        <span className="telemetry text-slate-500">
                          {entry.date ?? 'release date pending'}
                        </span>
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">
                        {entry.notes}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <h3 className="h-display mt-10 text-xl">Removing it</h3>
              <p className="mt-2 leading-relaxed text-slate-400">{pc.removeLine}</p>
            </section>

            {/* Troubleshooting */}
            {pc.troubleshooting.length > 0 && (
              <section aria-label="Troubleshooting" className="mt-16">
                <h2 className="h-display text-2xl">Troubleshooting</h2>
                <div className="mt-6 space-y-4">
                  {pc.troubleshooting.map((t, i) => (
                    <div
                      key={i}
                      className="rounded-md border border-slate-800 bg-slate-950/60 p-5"
                    >
                      <h3 className="font-semibold text-slate-100">
                        {i + 1}. {t.problem}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">{t.fix}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Honest limits + privacy + permissions + code */}
            <section aria-label="Honest limits and privacy" className="mt-16">
              <h2 className="h-display text-2xl">What this audit can and cannot see</h2>
              <div className="mt-4 space-y-3 leading-relaxed text-slate-400">
                {pc.honesty.limits.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              <h3 className="h-display mt-10 flex items-center gap-2 text-xl">
                <ShieldCheck className="h-5 w-5 text-emerald-300" /> Private by design
              </h3>
              <div className="mt-3 space-y-3 leading-relaxed text-slate-400">
                {pc.honesty.privacy.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              {privacyUrl && (
                <p className="mt-4">
                  <Link
                    to={privacyUrl}
                    className="inline-flex items-center gap-1.5 font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    Read the full privacy policy <ArrowRight className="h-4 w-4" />
                  </Link>
                </p>
              )}

              {rec.storeListingMirror.permissionJustifications.length > 0 && (
                <>
                  <h3 className="h-display mt-10 text-xl">Permissions, plainly</h3>
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[480px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-300">
                          <th className="py-2 pr-4 font-semibold">Permission</th>
                          <th className="py-2 font-semibold">Why the extension needs it</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rec.storeListingMirror.permissionJustifications.map((p) => (
                          <tr
                            key={p.permission}
                            className="border-b border-slate-800/60 align-top"
                          >
                            <td className="py-3 pr-4 font-mono text-[13px] text-slate-200">
                              {p.permission}
                            </td>
                            <td className="py-3 leading-relaxed text-slate-400">
                              {p.justification}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {d.github_repo_url && (
                <div className="mt-10">
                  <h3 className="h-display text-xl">Read the code yourself</h3>
                  <p className="mt-2 leading-relaxed text-slate-400">
                    Don&apos;t take our word for any of this — the extension&apos;s full
                    source is public. Every line that runs in your browser ships inside the
                    download — there is no remote code. The same repository carries the
                    release this page&apos;s download serves.
                  </p>
                  <a
                    href={d.github_repo_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-ghost mt-4 inline-flex"
                  >
                    <Github className="h-4 w-4" /> {rec.identity.name} on GitHub
                  </a>
                </div>
              )}
            </section>

            {/* FAQ */}
            {rec.seo.faq.length > 0 && (
              <section aria-label="Frequently asked questions" className="mt-16">
                <h2 className="h-display text-2xl">Questions, answered straight</h2>
                <div className="mt-6 space-y-4">
                  {rec.seo.faq.map((f) => (
                    <div
                      key={f.q}
                      className="rounded-md border border-slate-800 bg-slate-950/60 p-5"
                    >
                      <h3 className="font-semibold text-slate-100">{f.q}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.a}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* ---- Sidebar ---- */}
          <aside className="space-y-6 lg:sticky lg:top-32">
            {/* The two doors */}
            <div className="glass rounded-xl p-5">
              <h2 className="h-display text-lg">Get {rec.identity.name.replace(/^SyncOps /, '')}</h2>
              <div className="mt-4 border-t border-slate-800 pt-4">
                <p className="telemetry flex items-center gap-1.5 text-slate-300">
                  <Store className="h-3.5 w-3.5 text-emerald-300" /> Automatic — Web Store
                </p>
                {storeLive ? (
                  <>
                    <a
                      href={d.store_url as string}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-primary mt-3 w-full justify-center"
                    >
                      Add to Chrome
                    </a>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500">
                      One click — and Chrome updates it automatically.
                    </p>
                  </>
                ) : (
                  <>
                    <span
                      className={cx(
                        'telemetry mt-3 inline-block rounded px-2 py-1',
                        storeChipStyle(rec),
                      )}
                    >
                      {storeChipLabel(rec)}
                    </span>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500">
                      One-click install and automatic updates, the day the listing opens.
                      We never show a button that isn&apos;t real.
                    </p>
                  </>
                )}
              </div>
              <div className="mt-5 border-t border-slate-800 pt-4">
                <p className="telemetry flex items-center gap-1.5 text-slate-300">
                  <Github className="h-3.5 w-3.5 text-emerald-300" /> Manual — GitHub
                </p>
                {d.zip_url ? (
                  <a href={d.zip_url} className="btn-ghost mt-3 w-full justify-center" download>
                    <Download className="h-4 w-4" /> {d.download_label}
                  </a>
                ) : (
                  <p className="mt-2 text-xs leading-relaxed text-slate-500">
                    The verified download appears here the moment the release file is
                    published.
                  </p>
                )}
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  Load it once with Chrome&apos;s Developer mode; updates are manual.{' '}
                  <a href="#install" className="font-medium text-cyan-300 underline">
                    See the 5 steps
                  </a>
                </p>
                {d.github_repo_url && (
                  <a
                    href={d.github_repo_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    <Github className="h-4 w-4" /> Source code on GitHub
                  </a>
                )}
              </div>
            </div>

            {/* Additional information */}
            <div className="glass rounded-xl p-5">
              <h2 className="h-display text-lg">Additional information</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-slate-500">Version</dt>
                  <dd className="font-medium text-slate-200">v{d.current_version}</dd>
                </div>
                {latestEntry?.date && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500">Updated</dt>
                    <dd className="font-medium text-slate-200">{latestEntry.date}</dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-slate-500">Category</dt>
                  <dd className="text-right font-medium text-slate-200">
                    {rec.identity.category}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-slate-500">Offered by</dt>
                  <dd className="font-medium text-slate-200">SyncOps Studio</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-slate-500">Price</dt>
                  <dd className="font-medium text-slate-200">{rec.identity.priceLabel}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-slate-500">Works on</dt>
                  <dd className="font-medium text-slate-200">
                    {rec.identity.browsers.join(', ')}
                  </dd>
                </div>
                {rec.storeListingMirror.language && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500">Language</dt>
                    <dd className="font-medium text-slate-200">
                      {rec.storeListingMirror.language}
                    </dd>
                  </div>
                )}
                {privacyUrl && (
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-slate-500">Privacy policy</dt>
                    <dd>
                      <Link
                        to={privacyUrl}
                        className="font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                      >
                        Read it
                      </Link>
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Privacy practices */}
            <div className="glass rounded-xl p-5">
              <h2 className="h-display flex items-center gap-2 text-lg">
                <ShieldCheck className="h-5 w-5 text-emerald-300" /> Privacy practices
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                {rec.storeListingMirror.privacyDeclarations.summary}
              </p>
              <ul className="mt-4 space-y-2.5 text-sm">
                <li className="flex items-baseline justify-between gap-4">
                  <span className="text-slate-500">Collects user data</span>
                  <span className="font-medium text-slate-200">
                    {rec.storeListingMirror.privacyDeclarations.collectsUserData ? 'Yes' : 'No'}
                  </span>
                </li>
                <li className="flex items-baseline justify-between gap-4">
                  <span className="text-slate-500">Sells data to third parties</span>
                  <span className="font-medium text-slate-200">
                    {rec.storeListingMirror.privacyDeclarations.dataSoldToThirdParties
                      ? 'Yes'
                      : 'No'}
                  </span>
                </li>
                <li className="flex items-baseline justify-between gap-4">
                  <span className="text-slate-500">Transfers data to third parties</span>
                  <span className="font-medium text-slate-200">
                    {rec.storeListingMirror.privacyDeclarations.dataTransferredToThirdParties
                      ? 'Yes'
                      : 'No'}
                  </span>
                </li>
                <li className="flex items-baseline justify-between gap-4">
                  <span className="text-slate-500">Used for unrelated purposes</span>
                  <span className="font-medium text-slate-200">
                    {rec.storeListingMirror.privacyDeclarations.dataUsedForUnrelatedPurposes
                      ? 'Yes'
                      : 'No'}
                  </span>
                </li>
                <li className="flex items-baseline justify-between gap-4">
                  <span className="text-slate-500">Used for creditworthiness / lending</span>
                  <span className="font-medium text-slate-200">
                    {rec.storeListingMirror.privacyDeclarations
                      .dataUsedForCreditworthinessOrLending
                      ? 'Yes'
                      : 'No'}
                  </span>
                </li>
              </ul>
            </div>

            {/* Support */}
            <div className="glass rounded-xl p-5">
              <h2 className="h-display text-lg">Support</h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Stuck on an install step, or something looks wrong? The troubleshooting
                section on this page covers the common cases — and the studio answers
                messages personally.
              </p>
              <Link to="/contact" className="btn-ghost mt-4 w-full justify-center">
                Talk to the studio
              </Link>
            </div>
          </aside>
        </div>

        {/* ---- Order door ---- */}
        {pc.orderDoor.headline && (
          <section
            aria-label="Order the server-side check"
            className="mt-16 rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-6"
          >
            <h2 className="h-display text-2xl">{pc.orderDoor.headline}</h2>
            <p className="mt-3 max-w-3xl leading-relaxed text-slate-300">{pc.orderDoor.body}</p>
            <Link to={pc.orderDoor.url || '/services/deep-test'} className="btn-primary mt-5 inline-flex">
              {pc.orderDoor.ctaLabel} <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}

        {/* ---- More from the studio ---- */}
        {others.length > 0 && (
          <section aria-label="More from SyncOps Studio" className="mt-16">
            <h2 className="h-display text-2xl">More from SyncOps Studio</h2>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              {others.map((o) => (
                <ExtensionCard key={o.identity.slug} rec={o} />
              ))}
            </div>
          </section>
        )}

        {/* ---- Screenshot lightbox ---- */}
        {lightbox && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-label={lightbox.alt}
            onClick={() => setLightbox(null)}
          >
            <button
              type="button"
              className="btn-ghost absolute right-4 top-4 !px-3 !py-2"
              onClick={() => setLightbox(null)}
              aria-label="Close screenshot view"
            >
              <X className="h-5 w-5" />
            </button>
            <figure className="max-w-5xl" onClick={(e) => e.stopPropagation()}>
              <img
                src={lightbox.url}
                alt={lightbox.alt}
                className="max-h-[82vh] max-w-[92vw] w-auto rounded-lg border border-slate-700 object-contain"
              />
              <figcaption className="mt-3 text-center text-sm leading-relaxed text-slate-400">
                {lightbox.caption}
              </figcaption>
            </figure>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
