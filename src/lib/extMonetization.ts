import { useEffect, useState } from 'react';
import { firestoreSdk, getDb, isDemoMode } from './firebase';
import {
  defaultExtFeatures,
  defaultExtPlans,
  type ExtFeaturesDoc,
  type ExtPlan,
  type ExtPlansDoc,
} from '../data/extMonetization';

export type { ExtFeaturesDoc, ExtPlan, ExtPlansDoc } from '../data/extMonetization';
export { buildExtConfig } from '../data/extMonetization';

/**
 * Extension monetization data layer (CONSOLE-SYSTEM-SPEC §1).
 *
 * Resolution order (same philosophy as lib/extensions.ts):
 *   1. Firestore `ext_plans/{slug}` / `ext_features/{slug}`
 *      (owner-saved via the Studio Console — the ONLY source of truth)
 *   2. localStorage mirror (demo edits + offline)
 *   3. Code defaults (src/data/extMonetization.ts — the shipped state:
 *      no plans, enforcement off, nothing published)
 *
 * This system is fully separate from services data (spec §0): it never
 * reads or writes orders, leads, quotes or client records.
 *
 * Rules posture (firestore.rules): single-doc GET on ext_plans /
 * ext_features is public (the docs carry nothing private — the same
 * content the public config JSON publishes, minus prices on the site
 * page only); list + write are owner-only.
 */

const PLANS_COLLECTION = 'ext_plans';
const FEATURES_COLLECTION = 'ext_features';
const EVENTS_COLLECTION = 'ext_events';
const PLANS_LOCAL_KEY = 'syncops_ext_plans';
const FEATURES_LOCAL_KEY = 'syncops_ext_features';

/* ------------------------------ normalise ------------------------------ */

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function cleanPlan(raw: unknown): ExtPlan | null {
  if (!isPlainObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!id) return null;
  const name = typeof raw.name === 'string' ? raw.name : '';
  return {
    id,
    name,
    price: typeof raw.price === 'number' && Number.isFinite(raw.price) ? raw.price : 0,
    currency: typeof raw.currency === 'string' && raw.currency ? raw.currency : 'USD',
    period: raw.period === 'monthly' || raw.period === 'yearly' ? raw.period : 'once',
    checkoutUrl: typeof raw.checkoutUrl === 'string' ? raw.checkoutUrl : '',
    active: raw.active === true,
    // Fraud-control plan fields: docs saved before they existed (or
    // by hand) fall back to the sensible defaults — 3 devices, 7
    // grace days — rather than breaking the plan.
    deviceLimit:
      typeof raw.deviceLimit === 'number' && Number.isFinite(raw.deviceLimit)
        ? raw.deviceLimit
        : 3,
    graceDays:
      typeof raw.graceDays === 'number' && Number.isFinite(raw.graceDays) ? raw.graceDays : 7,
  };
}

export function normalizeExtPlans(raw: unknown): ExtPlansDoc {
  const base = defaultExtPlans();
  if (!isPlainObject(raw)) return base;
  const plans = Array.isArray(raw.plans)
    ? raw.plans.map(cleanPlan).filter((p): p is ExtPlan => p !== null)
    : [];
  const ids = new Set(plans.map((p) => p.id));
  const matrix: Record<string, string[]> = {};
  if (isPlainObject(raw.featureMatrix)) {
    for (const [planId, list] of Object.entries(raw.featureMatrix)) {
      if (!ids.has(planId) || !Array.isArray(list)) continue;
      matrix[planId] = [...new Set(list.filter((x): x is string => typeof x === 'string'))];
    }
  }
  return {
    plans,
    defaultPlanId:
      typeof raw.defaultPlanId === 'string' && ids.has(raw.defaultPlanId)
        ? raw.defaultPlanId
        : null,
    enforcement: raw.enforcement === true,
    plansPublished: raw.plansPublished === true,
    featureMatrix: matrix,
  };
}

export function normalizeExtFeatures(raw: unknown): ExtFeaturesDoc {
  if (!isPlainObject(raw)) return { features: [], registryVersion: '' };
  const seen = new Set<string>();
  const features = Array.isArray(raw.features)
    ? raw.features
        .map((f) => {
          if (!isPlainObject(f)) return null;
          const id = typeof f.id === 'string' ? f.id.trim() : '';
          const label = typeof f.label === 'string' ? f.label : '';
          if (!id || seen.has(id)) return null;
          seen.add(id);
          return { id, label };
        })
        .filter((f): f is { id: string; label: string } => f !== null)
    : [];
  return {
    features,
    registryVersion: typeof raw.registryVersion === 'string' ? raw.registryVersion : '',
  };
}

/* ------------------------------ local mirror ------------------------------ */

function readLocal<T>(key: string): Record<string, T> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (isPlainObject(parsed)) return parsed as Record<string, T>;
    }
  } catch {
    /* storage unavailable — Firestore / defaults remain */
  }
  return {};
}

function writeLocal<T>(key: string, slug: string, doc: T) {
  try {
    const all = readLocal<T>(key);
    all[slug] = doc;
    localStorage.setItem(key, JSON.stringify(all));
  } catch {
    /* storage unavailable — Firestore remains the source of truth */
  }
}

/* ------------------------------ load / save ------------------------------ */

async function loadDoc<T>(
  collection: string,
  localKey: string,
  slug: string,
  normalize: (raw: unknown) => T,
  fallback: () => T,
): Promise<T> {
  const liveDb = await getDb();
  if (liveDb) {
    try {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, collection, slug));
      if (snap.exists()) return normalize(snap.data());
    } catch {
      /* offline or denied — fall through to mirror / defaults */
    }
  }
  const local = readLocal<unknown>(localKey)[slug];
  if (local !== undefined) return normalize(local);
  return fallback();
}

async function saveDoc<T>(
  collection: string,
  localKey: string,
  slug: string,
  value: T,
): Promise<void> {
  writeLocal(localKey, slug, value);
  const liveDb = await getDb();
  if (liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(
      doc(liveDb, collection, slug),
      JSON.parse(JSON.stringify(value)) as Record<string, unknown>,
    );
  }
}

export function loadExtPlans(slug: string): Promise<ExtPlansDoc> {
  return loadDoc(PLANS_COLLECTION, PLANS_LOCAL_KEY, slug, normalizeExtPlans, defaultExtPlans);
}

export function saveExtPlans(slug: string, doc: ExtPlansDoc): Promise<void> {
  return saveDoc(PLANS_COLLECTION, PLANS_LOCAL_KEY, slug, normalizeExtPlans(doc));
}

export function loadExtFeatures(slug: string): Promise<ExtFeaturesDoc> {
  return loadDoc(
    FEATURES_COLLECTION,
    FEATURES_LOCAL_KEY,
    slug,
    normalizeExtFeatures,
    () => defaultExtFeatures(slug),
  );
}

export function saveExtFeatures(slug: string, doc: ExtFeaturesDoc): Promise<void> {
  return saveDoc(FEATURES_COLLECTION, FEATURES_LOCAL_KEY, slug, normalizeExtFeatures(doc));
}

/* ------------------------------ audit events ------------------------------ */

/**
 * Append one entry to the ext_events audit log (spec §1): issue,
 * revoke, extend, plan moves, config publishes. Owner context — the
 * console calls this after a successful mutation. Errors are
 * swallowed: the audit trail must never block the owner's action.
 */
export async function logExtEvent(
  type: string,
  extensionSlug: string,
  detail: string,
): Promise<void> {
  try {
    if (isDemoMode) return;
    const liveDb = await getDb();
    if (!liveDb) return;
    const { addDoc, collection } = await firestoreSdk();
    await addDoc(collection(liveDb, EVENTS_COLLECTION), {
      type,
      extensionSlug,
      at: new Date().toISOString(),
      detail,
    });
  } catch {
    /* audit is best-effort — never block the mutation it describes */
  }
}

export interface ExtEvent {
  type: string;
  extensionSlug: string;
  /** ISO timestamp string (the log writes ISO, so string order is
   *  chronological order). */
  at: string;
  detail: string;
}

/**
 * Read the newest ext_events entries (owner context — the rules make
 * the log owner-readable only). Powers the Proactive Brief's
 * verify-fail spike watcher. Demo mode has no shared log: [].
 */
export async function loadExtEvents(max = 100): Promise<ExtEvent[]> {
  if (isDemoMode) return [];
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, getDocs, limit, orderBy, query } = await firestoreSdk();
  const snap = await getDocs(
    query(collection(liveDb, EVENTS_COLLECTION), orderBy('at', 'desc'), limit(max)),
  );
  const rows: ExtEvent[] = [];
  snap.forEach((d) => {
    const data = d.data() as Partial<ExtEvent>;
    rows.push({
      type: typeof data.type === 'string' ? data.type : '',
      extensionSlug: typeof data.extensionSlug === 'string' ? data.extensionSlug : '',
      at: typeof data.at === 'string' ? data.at : '',
      detail: typeof data.detail === 'string' ? data.detail : '',
    });
  });
  return rows;
}

/* ------------------------------ public hook ------------------------------ */

/**
 * Public-surface loader for an extension page: the plans doc + the
 * registry mirror for one slug. Firestore single-doc GETs are public
 * by rule; anything that fails resolves to the code defaults, so the
 * page renders the shipped state (no pricing) rather than breaking.
 */
export function usePublicExtMonetization(slug: string | undefined): {
  plans: ExtPlansDoc;
  features: ExtFeaturesDoc;
  loading: boolean;
} {
  const [plans, setPlans] = useState<ExtPlansDoc>(() => defaultExtPlans());
  const [features, setFeatures] = useState<ExtFeaturesDoc>(() =>
    slug ? defaultExtFeatures(slug) : { features: [], registryVersion: '' },
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!slug) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const [p, f] = await Promise.all([loadExtPlans(slug), loadExtFeatures(slug)]);
      if (cancelled) return;
      setPlans(p);
      setFeatures(f);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return { plans, features, loading };
}
