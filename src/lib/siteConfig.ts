import { useEffect, useSyncExternalStore } from 'react';
import { firebaseProjectId, firestoreSdk, getDb, isDemoMode } from './firebase';
import { isAppRoute, waitForPaintWindow } from './bootGate';
import { restFields } from './firestoreRest';
import { logAudit } from './admin';
import type { LinkItem, Package, PageWords, PageWordsKey, PipelineStep, ProofQuote, ProofStat, SeoEntry, SeoKey } from '../data/content';
import { PAGE_WORDS, withDefaultDeliverables } from '../data/content';
import { SERVICE_LINES, type ServiceLine } from '../data/services';
import type { ToolVisibilityMap } from '../data/tools';

/**
 * Studio-wide site configuration (the "GodMode-lite" layer).
 *
 * Resolution order (config-first with local fallback):
 *   1. Firestore `platformConfig/public` (owner-published via Studio Console)
 *   2. localStorage mirror `syncops_site_config` (demo edits + offline)
 *   3. DEFAULT_SITE_CONFIG (compiled-in fallbacks — the site always renders)
 *
 * `pricing` / `caseStudies` / `testimonials` / `services` are `null` by
 * default, which makes every consumer fall back to its compiled-in dataset.
 * `services` stores the Studio Console-edited service lines; the ServiceLine
 * shape is plain JSON (its `icon` is a lucide icon *name* string that
 * components map to a component), so it round-trips through Firestore as-is.
 */

export interface HeroStat {
  value: string;
  label: string;
}

export interface LoginTestimonial {
  quote: string;
  name: string;
  role: string;
}

/**
 * Shared content-shape aliases consumed by the Studio Console tabs.
 * PackageConfig mirrors the pricing dataset in data/content.ts;
 * ProofQuoteConfig mirrors the client-proof quotes (real Fiverr reviews);
 * TestimonialConfig is the console's canonical testimonial shape
 * (the login panel falls back to LoginTestimonial).
 */
export type PackageConfig = Package & { highlighted?: boolean };
export type ProofQuoteConfig = ProofQuote;
export interface TestimonialConfig {
  quote: string;
  author: string;
  role: string;
}

export interface SiteConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  contactEmail: string;
  responseSla: string;
  heroStats: HeroStat[];
  tickerItems: string[];
  heroEyebrow?: string;
  heroTitle?: string;
  heroHighlight?: string;
  /** Studio tagline — the one line the studio is known by. Shown under
   *  the hero headline on the home page and carried into the prerender
   *  snapshot so search engines see it too. */
  studioTagline?: string;
  heroSubtitle?: string;
  pipelineSteps?: PipelineStep[] | null;
  proofStats?: ProofStat[] | null;
  faqs?: { q: string; a: string }[] | null;
  faqsExtra?: { q: string; a: string }[] | null;
  pageWords?: Partial<Record<PageWordsKey, PageWords>> | null;
  seo?: Partial<Record<SeoKey, SeoEntry>> | null;
  navLinks?: LinkItem[] | null;
  footerLinks?: LinkItem[] | null;
  /** Footer "Services" / "Resources" columns (console Content tab).
   *  Absent/null = code defaults; entries starting with '#' are
   *  homepage section jumps. Added 2026-12-12 — older saved docs
   *  simply lack the keys and keep rendering the defaults. */
  footerServiceLinks?: LinkItem[] | null;
  footerResourceLinks?: LinkItem[] | null;
  /** Retired in Batch 6: prices live on the service lines now. Kept only for the one-time bridge in useServiceLines. */
  pricing: PackageConfig[] | null;
  proofQuotes: ProofQuote[] | null;
  testimonials: TestimonialConfig[] | null;
  services: ServiceLine[] | null;
  enableLabs?: boolean;
  enableHireModal?: boolean;
  /**
   * Console-set tool visibility overrides (Studio Console → Tools tab).
   * Sparse map: slug → 'live' | 'soon' | 'hidden'. A saved entry wins
   * for its slug; an absent slug keeps its code default from
   * data/tools.ts; an unknown slug is ignored. Empty = code defaults
   * everywhere. Saved via saveSiteConfig like every other console
   * field — no new collection, no rules change. Public surfaces read
   * it through usePublicTools() (src/lib/tools.ts).
   */
  toolVisibility?: ToolVisibilityMap;
  /** IFTTT Webhooks key for lead alerts. Deliberately in the PUBLIC config:
   *  anonymous visitors' browsers send the ping, so the key must be
   *  client-readable. Blast radius is notification spam only (see
   *  src/lib/leadAlert.ts). Rotated from the console's API Keys desk. */
  leadAlertKey?: string;
  /** Brevo public form endpoint for the lead auto-reply. Public by
   *  Brevo's own design (the sibforms serve URL); stored in the public
   *  config so the owner rotates it from the API Keys desk (see
   *  src/lib/brevo.ts). */
  brevoFormUrl?: string;
  /** Brevo public form endpoint for the SEPARATE quote-requests list
   *  (Phase 1). That list carries NO automation — quote leads are
   *  stored, never auto-emailed, because the main list's acknowledgment
   *  promises a report, which is not what a quote requester asked for.
   *  Same public-by-design slot pattern as brevoFormUrl; empty = quote
   *  leads stay Firestore-only, silently. */
  brevoQuoteFormUrl?: string;
}

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  maintenanceMode: false,
  maintenanceMessage:
    'SyncOps Studio is undergoing scheduled infrastructure maintenance. Live telemetry remains available on the status page.',
  contactEmail: 'iadeshchandra@gmail.com',
  responseSla: '≤ 4h business SLA',
  heroStats: [
    { value: '240+', label: 'businesses served' },
    { value: '4.9/5', label: 'average client rating' },
    { value: '323', label: 'verified Fiverr reviews' },
  ],
  tickerItems: [
    'SERVER-SIDE TRACKING',
    'META CAPI',
    'TIKTOK EVENTS API',
    'GOOGLE ENHANCED CONVERSIONS',
    '240+ BUSINESSES SERVED',
    '4.9/5 CLIENT RATING',
  ],
  heroEyebrow: 'Server-side tracking, done for you',
  heroTitle: 'Reclaim the 30% of ad signal Safari, iOS and ad blockers steal.',
  heroHighlight: '30%',
  /** The one line the studio is known by — visible under the hero
   *  headline on the home page, and in the prerender snapshot. */
  studioTagline: 'Work that proves itself.',
  heroSubtitle:
    'SyncOps Studio builds server-side tracking for growing stores and brands — the server-side setup that carries your sales past Safari, iOS and ad blockers to Meta, Google and TikTok, matched to real people with Event Match Quality tuned toward 9.0+, so your ads optimise on the truth.',
  pipelineSteps: null,
  proofStats: null,
  faqs: null,
  faqsExtra: null,
  pageWords: null,
  seo: null,
  navLinks: null,
  footerLinks: null,
  footerServiceLinks: null,
  footerResourceLinks: null,
  pricing: null,
  proofQuotes: null,
  testimonials: null,
  services: null,
  toolVisibility: {},
};

const LOCAL_KEY = 'syncops_site_config';

interface StoreState {
  config: SiteConfig;
  booted: boolean;
}

let state: StoreState = { config: DEFAULT_SITE_CONFIG, booted: false };
let inflight: Promise<SiteConfig> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function setState(patch: Partial<StoreState>) {
  state = { ...state, ...patch };
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getSnapshot(): StoreState {
  return state;
}

function mergeConfig(partial: Partial<SiteConfig>): SiteConfig {
  const merged = { ...DEFAULT_SITE_CONFIG, ...partial };
  // Empty-list guard (Batch 3, 2026-11-29 deep audit): an emptied
  // console list must not silently blank the section — for these two
  // lists an empty array means "not set", so the code defaults show.
  if (Array.isArray(merged.proofQuotes) && merged.proofQuotes.length === 0) merged.proofQuotes = null;
  if (Array.isArray(merged.testimonials) && merged.testimonials.length === 0) merged.testimonials = null;
  // Pipeline steps only: the console step editor has no deliverables
  // field, so console-saved steps never carry the per-stage lists the
  // code defaults (PIPELINE_STEPS in data/content.ts) define — without
  // this, saved steps replace the defaults wholesale and the lists
  // never render. Until the editor grows the field, a saved step with
  // no deliverables inherits the default list for its exact title;
  // title/desc/mono always come from the saved step. An empty saved
  // list stays empty (it maps to itself) — no wholesale fallback here.
  if (Array.isArray(merged.pipelineSteps)) {
    merged.pipelineSteps = withDefaultDeliverables(merged.pipelineSteps);
  }
  return merged;
}

function readLocal(): Partial<SiteConfig> {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return JSON.parse(raw) as Partial<SiteConfig>;
  } catch {
    /* corrupted or unavailable storage — fall through to defaults */
  }
  return {};
}


/** Re-exported for the existing callers (auth, Header, Tawk, Measurement);
 *  the implementation lives in lib/bootGate.ts so data layers that
 *  siteConfig depends on can share it without an import cycle. */
export { waitForPaintWindow } from './bootGate';

/**
 * Marketing-route config read: one unauthenticated REST GET of the
 * public doc (rules allow public read) instead of the Firestore SDK +
 * Listen channel (~560 KB chunk + ~1.15 MB channel traffic) competing
 * with the hero on slow connections. Returns null on any failure —
 * the caller falls through to local mirror / defaults exactly as the
 * SDK path does. Console/portal/login routes never take this path.
 */
async function fetchPublicConfigRest(): Promise<Partial<SiteConfig> | null> {
  if (isDemoMode || !firebaseProjectId) return null;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/platformConfig/public`,
    );
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!doc.fields) return null;
    return restFields(doc.fields) as Partial<SiteConfig>;
  } catch {
    return null;
  }
}

/** Load the effective config (Firestore public doc wins, local mirror next, defaults last). */
export async function loadSiteConfig(): Promise<SiteConfig> {
  if (inflight) return inflight;
  inflight = (async () => {
    const local = readLocal();
    await waitForPaintWindow();
    // Marketing routes: REST read of the public doc, no SDK download.
    // App routes (console/portal/login/auth) keep the SDK path below —
    // they need realtime/auth anyway, and a console refresh() must read
    // through the owner's session. The route is read at fetch time, so
    // SPA navigation into the console + refresh takes the SDK path.
    if (typeof window !== 'undefined' && !isAppRoute(window.location.pathname)) {
      const remote = await fetchPublicConfigRest();
      if (remote) {
        const config = mergeConfig({ ...local, ...remote });
        setState({ config, booted: true });
        return config;
      }
      const config = mergeConfig(local);
      setState({ config, booted: true });
      return config;
    }
    const liveDb = await getDb();
    if (liveDb) {
      try {
        const { doc, getDoc } = await firestoreSdk();
        const snap = await getDoc(doc(liveDb, 'platformConfig', 'public'));
        if (snap.exists()) {
          const config = mergeConfig({ ...local, ...(snap.data() as Partial<SiteConfig>) });
          setState({ config, booted: true });
          return config;
        }
      } catch {
        /* offline or permission-denied — fall through to local/defaults */
      }
    }
    const config = mergeConfig(local);
    setState({ config, booted: true });
    return config;
  })();
  return inflight;
}

/**
 * Persist a config patch to Firestore `platformConfig/public`
 * (owner-gated by rules), THEN mirror to localStorage and apply
 * in-session. Write-first (2026-12-12 safety batch): the old order
 * applied the edit locally before the write confirmed, so a failed
 * save still looked live in the console and poisoned the local
 * mirror. Now a rejected write throws to the caller with nothing
 * applied — every console save surface shows its error state.
 * Demo mode (no live backend) keeps the local-only behaviour.
 */
export async function saveSiteConfig(patch: Partial<SiteConfig>, actor?: string): Promise<void> {
  const liveDb = await getDb();
  if (liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(doc(liveDb, 'platformConfig', 'public'), patch, { merge: true });
  }
  const config = mergeConfig({ ...state.config, ...patch });
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable — Firestore remains the source of truth */
  }
  setState({ config, booted: true });
  await logAudit('site-config.update', Object.keys(patch).sort().join(','), actor);
}

/**
 * Effective opening words for a page/section: console-saved fields
 * win per-field, blank saved values mean "not set" and fall back to
 * the code defaults in data/content.ts. Only fields present in the
 * default are ever returned as editable surface — a saved extra
 * field for a headline that stays in code is ignored, never
 * half-applied.
 */
export function usePageWords(key: PageWordsKey): PageWords {
  const { config } = useSiteConfig();
  const saved = config.pageWords?.[key];
  const defaults = PAGE_WORDS[key];
  const pick = (field: keyof PageWords): string | undefined => {
    if (defaults[field] === undefined) return undefined;
    const v = saved?.[field];
    return v && v.trim() ? v : defaults[field];
  };
  return { eyebrow: pick('eyebrow'), title: pick('title'), intro: pick('intro') };
}

/**
 * Effective service lines for the marketing site and hire flow: the
 * owner-published `config.services` when the Studio Console has saved an
 * override, otherwise the compiled-in SERVICE_LINES from data/services.ts.
 */
/** The storefront view of the service lines: only lines the owner has not
 * hidden in the console (active !== false). Public surfaces use this;
 * console surfaces keep useServiceLines() so hidden lines stay manageable
 * and existing orders keep resolving. */
export function usePublicServiceLines(): ServiceLine[] {
  return useServiceLines().filter((l) => l.active !== false);
}

export function useServiceLines(): ServiceLine[] {
  const { config } = useSiteConfig();
  // An empty saved array is treated as "no override" — consumers index
  // lines[0] and line.packages[0], so the effective list is never empty.
  if (config.services && config.services.length > 0) {
    // Saved lines win for their ids; lines added in code since the last
    // console save (e.g. a newly launched service) still appear live.
    const savedIds = new Set(config.services.map((l) => l.id));
    const additions = SERVICE_LINES.filter((l) => !savedIds.has(l.id));
    return additions.length > 0 ? [...config.services, ...additions] : config.services;
  }
  // One-time bridge (Batch 6): services never saved, but the retired pricing
  // tiers were — honour those numbers for matching package ids, so a price
  // the owner set in the old second home is never silently lost. Once the
  // Services tab is saved even once, this bridge never runs again.
  if (config.pricing && config.pricing.length > 0) {
    const legacy = new Map(config.pricing.map((p) => [p.id, p.price]));
    return SERVICE_LINES.map((line) => ({
      ...line,
      packages: line.packages.map((pkg) =>
        legacy.has(pkg.id) ? { ...pkg, priceUsd: legacy.get(pkg.id) ?? pkg.priceUsd } : pkg,
      ),
    }));
  }
  return SERVICE_LINES;
}

/** The saved IFTTT lead-alert key ('' when alerts are off). Read from the
 *  live store, so a key saved in the console takes effect immediately. */
export function getLeadAlertKey(): string {
  return state.config.leadAlertKey ?? '';
}

/** The saved Brevo form endpoint ('' when the auto-reply is off). */
export function getBrevoFormUrl(): string {
  return state.config.brevoFormUrl ?? '';
}

/** The saved Brevo QUOTE-list form endpoint ('' when quote leads are
 *  not mirrored to Brevo at all). */
export function getBrevoQuoteFormUrl(): string {
  return state.config.brevoQuoteFormUrl ?? '';
}

/** Shared reactive config for every component. Safe to call anywhere — no provider needed. */
export function useSiteConfig(): {
  config: SiteConfig;
  loading: boolean;
  refresh: () => Promise<SiteConfig>;
} {
  const { config, booted } = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    void loadSiteConfig();
  }, []);
  return {
    config,
    loading: !booted,
    refresh: () => {
      inflight = null;
      return loadSiteConfig();
    },
  };
}
