import { useEffect, useSyncExternalStore } from 'react';
import { firebaseProjectId, firestoreSdk, getDb, isDemoMode } from './firebase';
import { isAppRoute } from './bootGate';
import { restDocument } from './firestoreRest';
import { logAudit } from './admin';
import {
  DEFAULT_EXTENSIONS,
  blankExtension,
  extensionStatus,
  isLiveExtension,
  slugifyExtension,
  type ExtensionRecord,
  type StoreStatus,
} from '../data/extensions';

export type { ExtensionRecord } from '../data/extensions';

/**
 * Studio extensions CMS layer.
 *
 * Resolution order (same philosophy as products.ts / articles.ts):
 *   1. Firestore `extensions/{slug}` (owner-published via Studio Console)
 *   2. localStorage mirror `syncops_extensions` (demo edits + offline)
 *   3. DEFAULT_EXTENSIONS (compiled-in fallbacks — the hub always renders)
 *
 * The public read gate lives in firestore.rules: a non-owner may read
 * a record only when it is live (visibility.visible == true &&
 * visibility.archived == false), so public loaders run the filtered
 * query the rules are written to prove; the owner session reads the
 * full shelf, hidden and archived included, for the console.
 */

const COLLECTION = 'extensions';
const LOCAL_KEY = 'syncops_extensions';

const STORE_STATUSES: StoreStatus[] = ['pre-store', 'in-review', 'live'];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Deep-merge a raw stored doc over the blank skeleton: blocks and
 *  fields that exist keep their stored values; anything missing or
 *  mistyped falls back to the skeleton, so a doc written by an older
 *  (or partial) editor still renders as a complete record. Arrays are
 *  taken as stored when they are arrays. */
function mergeOverSkeleton<T>(skeleton: T, raw: unknown): T {
  if (Array.isArray(skeleton)) {
    return (Array.isArray(raw) ? raw : skeleton) as T;
  }
  if (isPlainObject(skeleton)) {
    const out: Record<string, unknown> = {};
    const src = isPlainObject(raw) ? raw : {};
    for (const key of Object.keys(skeleton)) {
      out[key] = mergeOverSkeleton((skeleton as Record<string, unknown>)[key], src[key]);
    }
    return out as T;
  }
  // Scalars: accept the stored value only when its type matches.
  if (typeof skeleton === 'string') return (typeof raw === 'string' ? raw : skeleton) as T;
  if (typeof skeleton === 'number') {
    return (typeof raw === 'number' && Number.isFinite(raw) ? raw : skeleton) as T;
  }
  if (typeof skeleton === 'boolean') return (typeof raw === 'boolean' ? raw : skeleton) as T;
  if (skeleton === null) {
    return (typeof raw === 'string' ? raw : null) as T;
  }
  return skeleton;
}

/** Normalise a raw stored doc into a safe ExtensionRecord. */
export function normalizeExtension(raw: unknown): ExtensionRecord {
  const rec = mergeOverSkeleton(blankExtension(), raw);
  if (!STORE_STATUSES.includes(rec.distribution.store_status)) {
    rec.distribution.store_status = 'pre-store';
  }
  for (const key of ['store_url', 'zip_url', 'github_repo_url'] as const) {
    const v = rec.distribution[key];
    rec.distribution[key] = typeof v === 'string' && v.trim() ? v : null;
  }
  rec.identity.slug = slugifyExtension(rec.identity.slug || rec.identity.name);
  return rec;
}

interface LocalMirror {
  overrides: Record<string, ExtensionRecord>;
  deleted: string[];
}

interface StoreState {
  extensions: ExtensionRecord[]; // effective list, ALL records incl. hidden/archived, sorted
  booted: boolean;
}

let state: StoreState = { extensions: [...DEFAULT_EXTENSIONS], booted: false };
let inflight: Promise<ExtensionRecord[]> | null = null;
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

function sortExtensions(list: ExtensionRecord[]): ExtensionRecord[] {
  return [...list].sort(
    (a, b) =>
      a.visibility.order - b.visibility.order ||
      a.identity.slug.localeCompare(b.identity.slug),
  );
}

function readLocal(): LocalMirror {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalMirror>;
      return {
        overrides: parsed.overrides ?? {},
        deleted: parsed.deleted ?? [],
      };
    }
  } catch {
    /* corrupted or unavailable storage — fall through to empty mirror */
  }
  return { overrides: {}, deleted: [] };
}

function writeLocal(mirror: LocalMirror) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(mirror));
  } catch {
    /* storage unavailable — Firestore remains the source of truth */
  }
}

/** Merge defaults ← local overrides ← Firestore docs. Firestore wins. */
function mergeAll(firestoreDocs: ExtensionRecord[]): ExtensionRecord[] {
  const local = readLocal();
  const bySlug = new Map<string, ExtensionRecord>();
  for (const e of DEFAULT_EXTENSIONS) bySlug.set(e.identity.slug, e);
  for (const slug of Object.keys(local.overrides)) {
    const o = local.overrides[slug];
    if (o) bySlug.set(slug, normalizeExtension(o));
  }
  for (const e of firestoreDocs) bySlug.set(e.identity.slug, normalizeExtension(e));
  // Tombstones apply only in demo mode: in live mode Firestore is the
  // truth, and one browser's stale local deleted-list must never hide a
  // live record another session restored (same law as products/articles).
  if (isDemoMode) {
    for (const slug of local.deleted) bySlug.delete(slug);
  }
  return sortExtensions([...bySlug.values()]);
}

/**
 * Marketing-route extensions read: one unauthenticated REST runQuery
 * for live records instead of the Firestore SDK (~560 KB chunk +
 * Listen channel) on the hub, detail and privacy pages. The rules
 * limit non-owner reads to live records (visible && !archived) — an
 * unfiltered REST list and a single-doc GET of a non-live record are
 * denied (403, verified live 2026-12-12), so the query carries both
 * filters, the same pair the SDK fallback below uses. Returns null
 * on any failure; the caller falls through to mirror/defaults
 * exactly as the SDK path does. App routes never take this path.
 */
async function fetchLiveExtensionsRest(): Promise<ExtensionRecord[] | null> {
  if (isDemoMode || !firebaseProjectId) return null;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents:runQuery`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: COLLECTION }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters: [
                  {
                    fieldFilter: {
                      field: { fieldPath: 'visibility.visible' },
                      op: 'EQUAL',
                      value: { booleanValue: true },
                    },
                  },
                  {
                    fieldFilter: {
                      field: { fieldPath: 'visibility.archived' },
                      op: 'EQUAL',
                      value: { booleanValue: false },
                    },
                  },
                ],
              },
            },
            limit: 100,
          },
        }),
      },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, Record<string, unknown>> };
    }>;
    if (!Array.isArray(rows)) return null;
    return rows
      .filter((r) => r.document)
      .map((r) => restDocument(r.document!) as unknown as ExtensionRecord);
  } catch {
    return null;
  }
}

/** True when the cached load came from the live-only REST read. */
let loadedViaRest = false;

/** Load every extension record (live + hidden + archived). Public
 *  components filter via loadExtensions(). */
export async function loadAllExtensions(): Promise<ExtensionRecord[]> {
  const onAppRoute =
    typeof window !== 'undefined' && isAppRoute(window.location.pathname);
  // A marketing-route REST load holds live records only; if the
  // owner then SPA-navigates into the console, its Extensions tab
  // must reload through the SDK or hidden/archived records would be
  // missing from the shelf (same guard as articles).
  if (inflight && !(onAppRoute && loadedViaRest)) return inflight;
  if (onAppRoute && loadedViaRest) inflight = null;
  inflight = (async () => {
    let firestoreDocs: ExtensionRecord[] = [];
    if (!onAppRoute) {
      const remote = await fetchLiveExtensionsRest();
      if (remote) {
        firestoreDocs = remote;
        loadedViaRest = true;
      }
      const extensions = mergeAll(firestoreDocs);
      setState({ extensions, booted: true });
      return extensions;
    }
    loadedViaRest = false;
    const liveDb = await getDb();
    if (liveDb) {
      try {
        const { collection, getDocs, query, where } = await firestoreSdk();
        try {
          const snap = await getDocs(collection(liveDb, COLLECTION));
          firestoreDocs = snap.docs.map((d) => d.data() as ExtensionRecord);
        } catch {
          // The rules limit non-owner list reads to live records, so a
          // public visitor's unfiltered list is denied by design. Fall
          // back to the live-only query the rules are written to prove;
          // the owner session above keeps the full shelf for the console.
          const snap = await getDocs(
            query(
              collection(liveDb, COLLECTION),
              where('visibility.visible', '==', true),
              where('visibility.archived', '==', false),
            ),
          );
          firestoreDocs = snap.docs.map((d) => d.data() as ExtensionRecord);
        }
      } catch {
        /* offline or permission-denied — fall through to local/defaults */
      }
    }
    const extensions = mergeAll(firestoreDocs);
    setState({ extensions, booted: true });
    return extensions;
  })();
  return inflight;
}

/** Public surface: live records only, sorted by hub order. */
export async function loadExtensions(): Promise<ExtensionRecord[]> {
  const all = await loadAllExtensions();
  return all.filter(isLiveExtension);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Persist a record (create or update). Owner-gated by Firestore rules.
 *  One save is the whole publish: version bumps, the store flip and
 *  changelog edits all ride this single write. When store_status
 *  changes versus the currently effective record, the change date is
 *  stamped here — the brief's in-review watcher reads that stamp, and
 *  no other clock for it exists. */
export async function saveExtension(rec: ExtensionRecord, actor?: string): Promise<void> {
  const clean = normalizeExtension(JSON.parse(JSON.stringify(rec)) as unknown);
  const previous = state.extensions.find((e) => e.identity.slug === clean.identity.slug);
  if (previous && previous.distribution.store_status !== clean.distribution.store_status) {
    clean.distribution.store_status_changed_at = todayIso();
  }
  const slug = clean.identity.slug;
  const mirror = readLocal();
  mirror.overrides[slug] = clean;
  mirror.deleted = mirror.deleted.filter((s) => s !== slug);
  writeLocal(mirror);
  const next = sortExtensions([...state.extensions.filter((e) => e.identity.slug !== slug), clean]);
  setState({ extensions: next, booted: true });
  const liveDb = await getDb();
  if (liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(doc(liveDb, COLLECTION, slug), JSON.parse(JSON.stringify(clean)) as ExtensionRecord);
  }
  await logAudit('extensions.save', slug, actor);
}

/** Archive a record: gone from every public surface, restorable in one
 *  save. This is what "delete" means in the console — hard delete is a
 *  separate, deliberate act (deleteExtension) offered only on archived
 *  records, because leads carry extension slugs as their source. */
export async function archiveExtension(slug: string, actor?: string): Promise<void> {
  const rec = state.extensions.find((e) => e.identity.slug === slug);
  if (!rec) return;
  await saveExtension(
    { ...rec, visibility: { ...rec.visibility, archived: true } },
    actor,
  );
  await logAudit('extensions.archive', slug, actor);
}

/** Restore an archived record (back to hidden until the owner shows it). */
export async function restoreExtension(slug: string, actor?: string): Promise<void> {
  const rec = state.extensions.find((e) => e.identity.slug === slug);
  if (!rec) return;
  await saveExtension(
    { ...rec, visibility: { ...rec.visibility, archived: false } },
    actor,
  );
  await logAudit('extensions.restore', slug, actor);
}

/** Hard delete — console offers this only on archived records, behind a
 *  typed confirmation naming the slug. Owner-gated by Firestore rules. */
export async function deleteExtension(slug: string, actor?: string): Promise<void> {
  const mirror = readLocal();
  delete mirror.overrides[slug];
  if (!mirror.deleted.includes(slug)) mirror.deleted.push(slug);
  writeLocal(mirror);
  setState({
    extensions: state.extensions.filter((e) => e.identity.slug !== slug),
    booted: true,
  });
  const liveDb = await getDb();
  if (liveDb) {
    const { deleteDoc, doc } = await firestoreSdk();
    await deleteDoc(doc(liveDb, COLLECTION, slug));
  }
  await logAudit('extensions.delete', slug, actor);
}

/** Single record by slug (any visibility state). Null when unknown. */
export async function getExtension(slug: string): Promise<ExtensionRecord | null> {
  const all = await loadAllExtensions();
  return all.find((e) => e.identity.slug === slug) ?? null;
}

/** Reactive live-only list for public surfaces (hub, pages, mega menu).
 *  Safe to call anywhere — no provider needed. */
export function usePublicExtensions(): {
  extensions: ExtensionRecord[];
  loading: boolean;
  refresh: () => Promise<ExtensionRecord[]>;
} {
  const { extensions, booted } = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    void loadAllExtensions();
  }, []);
  return {
    extensions: extensions.filter(isLiveExtension),
    loading: !booted,
    refresh: () => {
      inflight = null;
      return loadExtensions();
    },
  };
}

/** Reactive full list (incl. hidden + archived) — for the console tab. */
export function useAllExtensions(): {
  extensions: ExtensionRecord[];
  loading: boolean;
  refresh: () => Promise<ExtensionRecord[]>;
} {
  const { extensions, booted } = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    void loadAllExtensions();
  }, []);
  return {
    extensions,
    loading: !booted,
    refresh: () => {
      inflight = null;
      return loadAllExtensions();
    },
  };
}

export { extensionStatus };
