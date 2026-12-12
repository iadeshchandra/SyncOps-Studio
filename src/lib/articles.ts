import { useEffect, useSyncExternalStore } from 'react';
import { firebaseProjectId, firestoreSdk, getDb, isDemoMode } from './firebase';
import { isAppRoute, waitForPaintWindow } from './bootGate';
import { restDocument } from './firestoreRest';
import { logAudit } from './admin';
import {
  DEFAULT_ARTICLES,
  MAX_PROOF_IMAGES,
  proofImageDimensions,
  type Article,
  type ProofImage,
} from '../data/articles';
import { normalizePlanItems, type PlanItem } from './contentPlan';

export type { PlanItem } from './contentPlan';

export type { Article, ProofImage } from '../data/articles';

/**
 * Studio field-notes CMS layer.
 *
 * Resolution order (same philosophy as products.ts):
 *   1. Firestore `platformConfig/articles/items/{id}` (owner-published via Studio Console)
 *   2. localStorage mirror `syncops_articles` (demo edits + offline)
 *   3. DEFAULT_ARTICLES (compiled-in fallbacks — /notes always renders)
 *
 * Local overrides are stored as a full-article map plus a deleted-id list,
 * so demo edits survive reloads without a backend.
 */

const COLLECTION = 'platformConfig/articles/items';
const LOCAL_KEY = 'syncops_articles';

/* ------------------------------------------------------------------ */
/* Blog system v2 helpers                                              */
/* ------------------------------------------------------------------ */

/** YouTube video IDs are exactly 11 chars of [A-Za-z0-9_-]. */
export const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

export function isValidYoutubeId(id: string | undefined | null): id is string {
  return typeof id === 'string' && YOUTUBE_ID_PATTERN.test(id);
}

/**
 * Extract a YouTube video ID from anything an owner might paste: a bare
 * ID, a watch URL, a youtu.be short link, a /shorts/ or /embed/ URL.
 * Returns null when nothing valid can be found.
 */
export function extractYoutubeId(input: string): string | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  if (YOUTUBE_ID_PATTERN.test(raw)) return raw;
  const patterns = [
    /[?&]v=([A-Za-z0-9_-]{11})(?:[&#]|$)/, // youtube.com/watch?v=…
    /youtu\.be\/([A-Za-z0-9_-]{11})(?:[?&#]|$)/, // youtu.be/…
    /\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:[?&#]|$)/, // /shorts/… /embed/…
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) return m[1];
  }
  return null;
}

/** Body → plain prose: links collapse to their labels, block markers go.
 * The single cleaning rule every word count in the app shares, so the
 * public byline, the console header and the SEO analysis never disagree. */
export function bodyPlainText(body: string): string {
  return (body ?? '')
    .replace(/^\[(video|cta|tool):[^\]]*\]$/gm, ' ')
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
    .replace(/^##\s+/gm, '')
    .replace(/^- /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Word count of a body text — reader-visible words only. */
export function countWords(text: string): number {
  return bodyPlainText(text).split(/\s+/).filter(Boolean).length;
}

/** Reading time in whole minutes, minimum 1 — ~200 words per minute. */
export function readingTimeMinutes(body: string): number {
  return Math.max(1, Math.round(countWords(body) / 200));
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined;
}

/**
 * Normalise a raw stored doc into a safe Article: core fields get sane
 * defaults when missing or mistyped, and the optional v2 fields pass
 * through only when they hold usable values. Docs written before the
 * v2 fields existed load cleanly and render exactly as before.
 */
export function normalizeArticle(raw: Partial<Article> & { id: string }): Article {
  const a: Article = {
    id: String(raw.id ?? ''),
    title: typeof raw.title === 'string' ? raw.title : '',
    excerpt: typeof raw.excerpt === 'string' ? raw.excerpt : '',
    body: typeof raw.body === 'string' ? raw.body : '',
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === 'string')
      : [],
    published: raw.published === true,
    publishedAt:
      typeof raw.publishedAt === 'string' && raw.publishedAt ? raw.publishedAt : todayIso(),
    order: typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0,
  };
  const cover = asString(raw.coverDataUrl);
  if (cover) a.coverDataUrl = cover;
  for (const key of ['client', 'problem', 'fix', 'result'] as const) {
    const v = asString(raw[key]);
    if (v) a[key] = v;
  }
  const seoTitle = asString(raw.seoTitle);
  if (seoTitle) a.seoTitle = seoTitle;
  const metaDescription = asString(raw.metaDescription);
  if (metaDescription) a.metaDescription = metaDescription;
  const focusKeyword = asString(raw.focusKeyword);
  if (focusKeyword) a.focusKeyword = focusKeyword;
  const relatedKeyphrases = asString(raw.relatedKeyphrases);
  if (relatedKeyphrases) a.relatedKeyphrases = relatedKeyphrases;
  if (raw.cornerstone === true) a.cornerstone = true;
  if (Array.isArray(raw.previousSlugs)) {
    const slugs = raw.previousSlugs.filter(
      (s): s is string => typeof s === 'string' && s.trim().length > 0,
    );
    if (slugs.length) a.previousSlugs = slugs;
  }
  const category = asString(raw.category);
  if (category) a.category = category;
  if (isValidYoutubeId(raw.videoYoutubeId)) a.videoYoutubeId = raw.videoYoutubeId;
  const videoTitle = asString(raw.videoTitle);
  if (videoTitle) a.videoTitle = videoTitle;
  const updatedAt = asString(raw.updatedAt);
  if (updatedAt) a.updatedAt = updatedAt;
  if (Array.isArray(raw.proofImages)) {
    const proof = raw.proofImages
      .filter(
        (p): p is ProofImage =>
          !!p &&
          typeof p === 'object' &&
          typeof (p as ProofImage).src === 'string' &&
          (p as ProofImage).src.trim().length > 0,
      )
      .map((p) => {
        const dims =
          typeof p.width === 'number' && p.width > 0 && typeof p.height === 'number' && p.height > 0
            ? { width: p.width, height: p.height }
            : proofImageDimensions(p.src);
        return {
          src: p.src,
          caption: typeof p.caption === 'string' ? p.caption : '',
          ...(dims ?? {}),
        };
      })
      .slice(0, MAX_PROOF_IMAGES);
    if (proof.length) a.proofImages = proof;
  }
  return a;
}

interface LocalMirror {
  overrides: Record<string, Article>;
  deleted: string[];
}

interface StoreState {
  articles: Article[]; // effective list, ALL articles incl. unpublished, sorted by order
  booted: boolean;
}

let state: StoreState = { articles: [...DEFAULT_ARTICLES], booted: false };
let inflight: Promise<Article[]> | null = null;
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

function sortArticles(list: Article[]): Article[] {
  return [...list].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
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
function mergeAll(firestoreDocs: Article[]): Article[] {
  const local = readLocal();
  const byId = new Map<string, Article>();
  for (const a of DEFAULT_ARTICLES) byId.set(a.id, a);
  for (const id of Object.keys(local.overrides)) {
    const o = local.overrides[id];
    if (o) byId.set(id, normalizeArticle({ ...o, id }));
  }
  for (const a of firestoreDocs) byId.set(a.id, normalizeArticle(a));
  // Tombstones apply only in demo mode: in live mode Firestore is the
  // truth, and one browser's stale local deleted-list must never hide a
  // live item that another session restored (nit 3).
  if (isDemoMode) {
    for (const id of local.deleted) byId.delete(id);
  }
  return sortArticles([...byId.values()]);
}

/**
 * Card fields for the list read — everything the list consumers
 * render (Notes cards + search, CaseStudiesPage, RelatedNotes, the
 * NoteDetail related rail) and nothing they don't. Excluded on
 * purpose: `body` and the SEO/video fields (detail-only, fetched
 * whole by getArticleDoc) and `proofImages` (1.26 MB of base64
 * across the shelf; ProofStrip fetches its named notes masked, see
 * loadProofImages). `coverDataUrl` stays: ArticleCover renders it
 * on every card, so dropping it would silently replace the owner's
 * uploaded covers with generated ones. Measured live 2026-12-12:
 * full list 1,651,563 B → masked ≈314 KB.
 */
const LIST_FIELDS = [
  'title',
  'excerpt',
  'tags',
  'published',
  'publishedAt',
  'order',
  'category',
  'cornerstone',
  'client',
  'problem',
  'fix',
  'result',
  'coverDataUrl',
  'previousSlugs',
  'updatedAt',
] as const;

/**
 * Marketing-route articles read: one unauthenticated REST runQuery for
 * published docs instead of the Firestore SDK (~560 KB chunk + Listen
 * channel) competing with the hero on slow connections. The rules
 * limit non-owner reads to published docs — an unfiltered REST list
 * is denied (403, verified live), so the query carries the same
 * published==true filter the SDK fallback below uses. The select
 * mask keeps the response to card fields (LIST_FIELDS); a note's
 * full body arrives via getArticleDoc on the detail page. Returns
 * null on any failure; the caller falls through to mirror/defaults
 * exactly as the SDK path does. App routes never take this path.
 */
async function fetchPublishedArticlesRest(): Promise<Article[] | null> {
  if (isDemoMode || !firebaseProjectId) return null;
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/platformConfig/articles:runQuery`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            select: { fields: LIST_FIELDS.map((fieldPath) => ({ fieldPath })) },
            from: [{ collectionId: 'items' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'published' },
                op: 'EQUAL',
                value: { booleanValue: true },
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
      .map((r) => restDocument(r.document!) as unknown as Article);
  } catch {
    return null;
  }
}

/** True when the cached load came from the published-only REST read. */
let loadedViaRest = false;

/** Load every article (published + drafts). Public components filter via loadArticles(). */
export async function loadAllArticles(): Promise<Article[]> {
  const onAppRoute =
    typeof window !== 'undefined' && isAppRoute(window.location.pathname);
  // A marketing-route REST load holds published docs only; if the
  // owner then SPA-navigates into the console, its ArticlesTab must
  // reload through the SDK or drafts would be missing from the shelf.
  if (inflight && !(onAppRoute && loadedViaRest)) return inflight;
  if (onAppRoute && loadedViaRest) inflight = null;
  inflight = (async () => {
    let firestoreDocs: Article[] = [];
    // The homepage ProofStrip mounts useArticles() eagerly. On `/`
    // only, wait for the paint window (the strip is below the fold
    // and renders nothing while loading) so even the REST response
    // stays out of the hero's download window. Everywhere else
    // articles ARE the page content (/notes, note pages, console
    // ArticlesTab) and load immediately as before.
    if (typeof window !== 'undefined' && window.location.pathname === '/') {
      await waitForPaintWindow();
    }
    if (!onAppRoute) {
      const remote = await fetchPublishedArticlesRest();
      if (remote) {
        firestoreDocs = remote;
        loadedViaRest = true;
      }
      const articles = mergeAll(firestoreDocs);
      setState({ articles, booted: true });
      return articles;
    }
    loadedViaRest = false;
    const liveDb = await getDb();
    if (liveDb) {
      try {
        const { collection, getDocs, query, where } = await firestoreSdk();
        try {
          const snap = await getDocs(collection(liveDb, COLLECTION));
          firestoreDocs = snap.docs.map((d) => ({ ...(d.data() as Article), id: d.id }));
        } catch {
          // The rules limit non-owner list reads to published docs, so
          // a public visitor's unfiltered list is denied by design
          // (SEC-1). Fall back to the published-only query the rules
          // are written to prove; the owner session above keeps the
          // full shelf, drafts included, for the console.
          const snap = await getDocs(
            query(collection(liveDb, COLLECTION), where('published', '==', true)),
          );
          firestoreDocs = snap.docs.map((d) => ({ ...(d.data() as Article), id: d.id }));
        }
      } catch {
        /* offline or permission-denied — fall through to local/defaults */
      }
    }
    const articles = mergeAll(firestoreDocs);
    setState({ articles, booted: true });
    return articles;
  })();
  return inflight;
}

/** Public surface: published articles only, sorted by `order`. */
export async function loadArticles(): Promise<Article[]> {
  const all = await loadAllArticles();
  return all.filter((a) => a.published);
}

/** Persist an article (create or update). Owner-gated by Firestore rules. */
export async function saveArticle(a: Article, actor?: string): Promise<void> {
  // Every save stamps the last-edited date (blog system v2).
  const stamped: Article = { ...a, updatedAt: todayIso() };
  const mirror = readLocal();
  mirror.overrides[stamped.id] = stamped;
  mirror.deleted = mirror.deleted.filter((id) => id !== stamped.id);
  writeLocal(mirror);
  const next = sortArticles([...state.articles.filter((x) => x.id !== stamped.id), stamped]);
  setState({ articles: next, booted: true });
  const liveDb = await getDb();
  if (liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(
      doc(liveDb, COLLECTION, stamped.id),
      JSON.parse(JSON.stringify(stamped)) as Article,
    );
  }
  await logAudit('articles.save', stamped.id, actor);
}

/** Delete an article by id. Owner-gated by Firestore rules. */
export async function deleteArticle(id: string, actor?: string): Promise<void> {
  const mirror = readLocal();
  delete mirror.overrides[id];
  if (!mirror.deleted.includes(id)) mirror.deleted.push(id);
  writeLocal(mirror);
  setState({ articles: state.articles.filter((x) => x.id !== id), booted: true });
  const liveDb = await getDb();
  if (liveDb) {
    const { deleteDoc, doc } = await firestoreSdk();
    await deleteDoc(doc(liveDb, COLLECTION, id));
  }
  await logAudit('articles.delete', id, actor);
}

/* ------------------------------------------------------------------ */
/* AI content plan (stored beside the shelf, not in it)                */
/* ------------------------------------------------------------------ */

/**
 * The Assistant's weekly content plan lives in the `plan` array of
 * the `platformConfig/articles` DOCUMENT — the parent doc of the
 * items subcollection. The generic platformConfig rule covers it: no
 * hasOnly field lock (owner create/update, owner read since the doc
 * is neither 'public' nor 'payment'), so no rules change is needed.
 * Demo mode (and a failed live read) falls back to a localStorage
 * mirror, the same philosophy as the shelf itself.
 */
const PLAN_DOC_ID = 'articles';
const PLAN_LOCAL_KEY = 'syncops_articles_plan';

let planCache: PlanItem[] | null = null;

function readLocalPlan(): PlanItem[] {
  try {
    const raw = localStorage.getItem(PLAN_LOCAL_KEY);
    return raw ? normalizePlanItems(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function writeLocalPlan(items: PlanItem[]) {
  try {
    localStorage.setItem(PLAN_LOCAL_KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable — Firestore remains the source of truth */
  }
}

/** Load the stored content plan (suggested + accepted + dismissed). */
export async function loadContentPlan(): Promise<PlanItem[]> {
  if (planCache) return planCache;
  let items: PlanItem[] | null = null;
  const liveDb = await getDb();
  if (liveDb && !isDemoMode) {
    try {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', PLAN_DOC_ID));
      if (snap.exists()) {
        items = normalizePlanItems(
          (snap.data() as { plan?: unknown } | undefined)?.plan,
        );
      }
    } catch {
      /* offline or permission-denied — fall through to the mirror */
    }
  }
  if (items === null) items = readLocalPlan();
  planCache = items;
  return items;
}

/** Persist the whole plan array (owner-gated by Firestore rules). */
export async function saveContentPlan(items: PlanItem[], actor?: string): Promise<void> {
  planCache = items;
  writeLocalPlan(items);
  const liveDb = await getDb();
  if (liveDb && !isDemoMode) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(
      doc(liveDb, 'platformConfig', PLAN_DOC_ID),
      { plan: JSON.parse(JSON.stringify(items)) as PlanItem[] },
      { merge: true },
    );
  }
  await logAudit('articles.plan.save', `${items.length} item(s)`, actor);
}

/* ------------------------------------------------------------------ */
/* Blog reporter snapshots (stored beside the plan, not in it)         */
/* ------------------------------------------------------------------ */

/**
 * The Blog Reporter's memory: one small snapshot of the shelf's vital
 * signs, taken each time a report is generated, so the next report
 * can print movement ("published +1 · words +348 · problems −2")
 * instead of bare numbers. It rides the SAME `platformConfig/articles`
 * document as the content plan, under a `reportSnapshot` field —
 * merge-written, so plan and snapshot never overwrite each other, and
 * the generic platformConfig rule already covers it (no rules change,
 * no new collection). Demo mode / failed reads fall back to a
 * localStorage mirror, the same philosophy as the plan.
 */
export interface BlogReportSnapshot {
  /** ms epoch — when the report that took this snapshot was generated. */
  at: number;
  published: number;
  words: number;
  problems: number;
}

const REPORT_LOCAL_KEY = 'syncops_articles_report';

let reportSnapshotCache: BlogReportSnapshot | null | undefined;

/** Defensive load shape: all four numbers finite, or the snapshot is
 *  treated as absent (a first report), never as a crash. */
export function normalizeBlogReportSnapshot(raw: unknown): BlogReportSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const at = num(r.at);
  const published = num(r.published);
  const words = num(r.words);
  const problems = num(r.problems);
  if (at === null || published === null || words === null || problems === null) {
    return null;
  }
  return { at, published, words, problems };
}

function readLocalReportSnapshot(): BlogReportSnapshot | null {
  try {
    const raw = localStorage.getItem(REPORT_LOCAL_KEY);
    return raw ? normalizeBlogReportSnapshot(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeLocalReportSnapshot(snap: BlogReportSnapshot) {
  try {
    localStorage.setItem(REPORT_LOCAL_KEY, JSON.stringify(snap));
  } catch {
    /* storage unavailable — Firestore remains the source of truth */
  }
}

/** Load the last report snapshot, or null when no report exists yet. */
export async function loadBlogReportSnapshot(): Promise<BlogReportSnapshot | null> {
  if (reportSnapshotCache !== undefined) return reportSnapshotCache;
  let snap: BlogReportSnapshot | null = null;
  let readLive = false;
  const liveDb = await getDb();
  if (liveDb && !isDemoMode) {
    try {
      const { doc, getDoc } = await firestoreSdk();
      const docSnap = await getDoc(doc(liveDb, 'platformConfig', PLAN_DOC_ID));
      if (docSnap.exists()) {
        snap = normalizeBlogReportSnapshot(
          (docSnap.data() as { reportSnapshot?: unknown } | undefined)
            ?.reportSnapshot,
        );
        readLive = true;
      }
    } catch {
      /* offline or permission-denied — fall through to the mirror */
    }
  }
  if (!readLive) snap = readLocalReportSnapshot();
  reportSnapshotCache = snap;
  return snap;
}

/** Persist the snapshot a just-generated report computed. */
export async function saveBlogReportSnapshot(
  snap: BlogReportSnapshot,
  actor?: string,
): Promise<void> {
  reportSnapshotCache = snap;
  writeLocalReportSnapshot(snap);
  const liveDb = await getDb();
  if (liveDb && !isDemoMode) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(
      doc(liveDb, 'platformConfig', PLAN_DOC_ID),
      { reportSnapshot: { ...snap } },
      { merge: true },
    );
  }
  await logAudit('articles.report.snapshot', `published ${snap.published}`, actor);
}

/** Single article by id (any publish state). Null when unknown. */
export async function getArticle(id: string): Promise<Article | null> {
  const all = await loadAllArticles();
  return all.find((a) => a.id === id) ?? null;
}

/** Warm a single Firestore doc without listing the collection (detail pages). */
export async function getArticleDoc(id: string): Promise<Article | null> {
  // Marketing routes: single-doc REST GET (rules allow public read of
  // published docs; a draft id is denied and falls through to the
  // merged state, same as the SDK catch below) — no SDK download on
  // note pages. App routes keep the SDK path.
  if (
    typeof window !== 'undefined' &&
    !isAppRoute(window.location.pathname) &&
    !isDemoMode &&
    firebaseProjectId
  ) {
    try {
      const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/${COLLECTION}/${encodeURIComponent(id)}`,
      );
      if (res.ok) {
        const doc = (await res.json()) as {
          name?: string;
          fields?: Record<string, Record<string, unknown>>;
        };
        if (doc.fields) {
          return normalizeArticle(restDocument(doc) as Partial<Article> & { id: string });
        }
      }
    } catch {
      /* fall through to merged state */
    }
    return getArticle(id);
  }
  const liveDb = await getDb();
  if (liveDb) {
    try {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, COLLECTION, id));
      if (snap.exists())
        return normalizeArticle({ ...(snap.data() as Partial<Article>), id: snap.id });
    } catch {
      /* fall through to merged state */
    }
  }
  return getArticle(id);
}

const proofCache = new Map<string, Promise<ProofImage[]>>();

/**
 * Proof gallery for ONE named note (ProofStrip on selling pages).
 * The list read no longer carries proofImages (1.26 MB of base64
 * across the shelf), so the strip fetches only its named notes,
 * masked to the gallery field. Marketing routes: single-doc REST
 * GET with a field mask. A server answer that is not a published
 * doc (403 draft/missing, or a doc with no gallery) yields [] —
 * the owner's console state wins, exactly as the old merged-shelf
 * read behaved. Only a network failure falls back to the compiled
 * default's gallery, the same offline philosophy as the shelf.
 * App routes / demo mode read through getArticleDoc.
 */
export function loadProofImages(slug: string): Promise<ProofImage[]> {
  const cached = proofCache.get(slug);
  if (cached) return cached;
  const promise = (async (): Promise<ProofImage[]> => {
    const fallback = (): ProofImage[] =>
      DEFAULT_ARTICLES.find((a) => a.id === slug)?.proofImages ?? [];
    if (
      typeof window !== 'undefined' &&
      !isAppRoute(window.location.pathname) &&
      !isDemoMode &&
      firebaseProjectId
    ) {
      let res: Response;
      try {
        res = await fetch(
          `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/${COLLECTION}/${encodeURIComponent(slug)}?mask.fieldPaths=proofImages&mask.fieldPaths=published`,
        );
      } catch {
        return fallback();
      }
      if (!res.ok) return [];
      try {
        const doc = (await res.json()) as {
          name?: string;
          fields?: Record<string, Record<string, unknown>>;
        };
        const raw = restDocument(doc) as Partial<Article> & { id: string };
        if (raw.published !== true) return [];
        return normalizeArticle(raw).proofImages ?? [];
      } catch {
        return fallback();
      }
    }
    const article = await getArticleDoc(slug);
    if (article) return article.published ? article.proofImages ?? [] : [];
    return fallback();
  })();
  proofCache.set(slug, promise);
  return promise;
}

/** Reactive published-article list for public pages. Safe to call anywhere — no provider needed. */
export function useArticles(): {
  articles: Article[];
  loading: boolean;
  refresh: () => Promise<Article[]>;
} {
  const { articles, booted } = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    void loadAllArticles();
  }, []);
  return {
    articles: articles.filter((a) => a.published),
    loading: !booted,
    refresh: () => {
      inflight = null;
      return loadArticles();
    },
  };
}

/** Reactive full list (incl. drafts) — for the Studio Console Articles tab. */
export function useAllArticles(): {
  articles: Article[];
  loading: boolean;
  refresh: () => Promise<Article[]>;
} {
  const { articles, booted } = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    void loadAllArticles();
  }, []);
  return {
    articles,
    loading: !booted,
    refresh: () => {
      inflight = null;
      return loadAllArticles();
    },
  };
}

/** '2026-11-10' → '10 Nov 2026'. Falls back to the raw string when unparseable. */
export function formatArticleDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
