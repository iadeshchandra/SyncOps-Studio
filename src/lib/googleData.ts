/**
 * Google data for the blog analytics (Layer 2) — GA4 views and Search
 * Console performance, pulled live into the console with the owner's
 * own Google sign-in (Google Identity Services token client). The
 * token proves "the owner, read-only" and nothing more:
 *
 *   - it lives in memory, mirrored to sessionStorage with its expiry
 *     so a console reload inside its ~1-hour life skips re-consent;
 *   - it is NEVER written to Firestore, localStorage, logs or the
 *     audit trail, and is sent only as a Bearer header to Google APIs;
 *   - there is no refresh token — expiry means one Reconnect click.
 *
 * Errors from Google are surfaced with Google's own message text,
 * verbatim. A page Google returns no row for is "no data" (null),
 * never a fabricated zero; a returned row worth 0 stays 0.
 */

/** Public identifier for the "SyncOps Console Web" OAuth client —
 *  designed to sit in web pages; the GIS flow never uses a secret. */
export const GOOGLE_CLIENT_ID =
  '1050105479864-ijn7kmggek7e1hfn692o22gs0ltvs714.apps.googleusercontent.com';

const GA4_PROPERTY_ID = '559441888';
const SITE_ORIGIN = 'https://syncopsstudio.web.app';
/** URL-prefix Search Console property, pre-encoded for the path. */
const GSC_SITE_URL_ENCODED = 'https%3A%2F%2Fsyncopsstudio.web.app%2F';
const SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
].join(' ');
const TOKEN_KEY = 'syncops_gtoken';
const GIS_SRC = 'https://accounts.google.com/gsi/client';

/* ------------------------- GIS minimal typing ------------------------ */

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}

interface GisOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    callback: (resp: GisTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GisTokenClient;
  revoke: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GisOAuth2 } };
  }
}

/* ------------------------------ token ------------------------------- */

interface StoredToken {
  token: string;
  expiresAt: number;
}

let memoryToken: StoredToken | null = null;

function readStoredToken(): StoredToken | null {
  if (memoryToken && memoryToken.expiresAt > Date.now()) return memoryToken;
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (
      typeof parsed.token === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      memoryToken = parsed;
      return parsed;
    }
  } catch {
    /* corrupted or unavailable storage — treat as signed out */
  }
  return null;
}

/** The current valid access token, or null when signed out / expired. */
export function getGoogleToken(): string | null {
  return readStoredToken()?.token ?? null;
}

function storeToken(token: string, expiresInSec: number): void {
  // Keep a 30-second safety margin so a token never dies mid-request.
  const stored: StoredToken = {
    token,
    expiresAt: Date.now() + Math.max(0, expiresInSec - 30) * 1000,
  };
  memoryToken = stored;
  try {
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(stored));
  } catch {
    /* memory copy still serves this page view */
  }
}

/** Forget the token everywhere it is kept locally. */
export function clearGoogleToken(): void {
  memoryToken = null;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* nothing to clear */
  }
}

/* --------------------------- GIS loading ---------------------------- */

let gisPromise: Promise<GisOAuth2> | null = null;

function loadGis(): Promise<GisOAuth2> {
  const existing = window.google?.accounts?.oauth2;
  if (existing) return Promise.resolve(existing);
  if (!gisPromise) {
    gisPromise = new Promise<GisOAuth2>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => {
        const oauth2 = window.google?.accounts?.oauth2;
        if (oauth2) resolve(oauth2);
        else
          reject(
            new Error(
              'Google Identity Services loaded without its OAuth2 client.',
            ),
          );
      };
      script.onerror = () => {
        gisPromise = null;
        reject(
          new Error(
            'Could not load Google Identity Services from accounts.google.com.',
          ),
        );
      };
      document.head.appendChild(script);
    });
  }
  return gisPromise;
}

/**
 * Run the Google consent flow and resolve with the access token. The
 * app is unverified by design (owner-only), so Google shows its
 * standard warning and the owner clicks through it — this promise
 * simply waits for the outcome.
 */
export async function connectGoogle(): Promise<string> {
  const oauth2 = await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description ||
                resp.error ||
                'Google did not return an access token.',
            ),
          );
          return;
        }
        storeToken(resp.access_token, resp.expires_in ?? 3600);
        resolve(resp.access_token);
      },
      error_callback: (err) =>
        reject(
          new Error(
            err.message || err.type || 'Google sign-in was closed or failed.',
          ),
        ),
    });
    client.requestAccessToken();
  });
}

/** Clear the token locally and ask Google to revoke it. */
export async function disconnectGoogle(): Promise<void> {
  const token = getGoogleToken();
  clearGoogleToken();
  if (token) {
    try {
      const oauth2 = await loadGis();
      oauth2.revoke(token);
    } catch {
      /* the local copy is already gone; revocation is best-effort */
    }
  }
}

/* ------------------------------ errors ------------------------------ */

/** A Google API failure, carrying Google's own message verbatim. */
export class GoogleDataError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GoogleDataError';
    this.status = status;
  }
}

async function googleFetch(
  url: string,
  token: string,
  body: unknown,
): Promise<unknown> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text;
    try {
      const parsed = JSON.parse(text) as {
        error?: { message?: unknown };
      };
      if (typeof parsed.error?.message === 'string') {
        message = parsed.error.message;
      }
    } catch {
      /* not JSON — the raw body is the message */
    }
    throw new GoogleDataError(res.status, message || `HTTP ${res.status}`);
  }
  return text ? (JSON.parse(text) as unknown) : {};
}

/* --------------------------- date windows --------------------------- */

export interface GoogleWindows {
  /** GA4 is asked for "28daysAgo" → "today"; these are those dates. */
  ga4Start: Date;
  ga4End: Date;
  /** Search Console lags ~2 days: end = today − 2, start = end − 27. */
  gscStart: string;
  gscEnd: string;
}

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

function isoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function googleWindows(now: Date = new Date()): GoogleWindows {
  const today = startOfDay(now);
  const gscEnd = addDays(today, -2);
  const gscStart = addDays(gscEnd, -27);
  return {
    ga4Start: addDays(today, -28),
    ga4End: today,
    gscStart: isoDate(gscStart),
    gscEnd: isoDate(gscEnd),
  };
}

/* ------------------------- row shapes ------------------------------- */

export interface Ga4NoteStats {
  views: number;
  sessions: number;
}

export interface GscNoteStats {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

function finiteOrZero(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** GA4 runReport rows → stats keyed by pagePath ("/notes/<id>"). */
export function parseGa4Rows(json: unknown): Map<string, Ga4NoteStats> {
  const out = new Map<string, Ga4NoteStats>();
  const rows = (json as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const r = row as {
      dimensionValues?: { value?: unknown }[];
      metricValues?: { value?: unknown }[];
    };
    const path = r.dimensionValues?.[0]?.value;
    if (typeof path !== 'string') continue;
    out.set(path, {
      views: finiteOrZero(r.metricValues?.[0]?.value),
      sessions: finiteOrZero(r.metricValues?.[1]?.value),
    });
  }
  return out;
}

/** Strip the site origin from an absolute URL, leaving the path. */
export function stripSiteOrigin(url: string): string {
  return url.startsWith(SITE_ORIGIN) ? url.slice(SITE_ORIGIN.length) : url;
}

/** Search Console rows → stats keyed by path (origin stripped). */
export function parseGscRows(json: unknown): Map<string, GscNoteStats> {
  const out = new Map<string, GscNoteStats>();
  const rows = (json as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const r = row as {
      keys?: unknown[];
      clicks?: unknown;
      impressions?: unknown;
      ctr?: unknown;
      position?: unknown;
    };
    const page = r.keys?.[0];
    if (typeof page !== 'string') continue;
    out.set(stripSiteOrigin(page), {
      clicks: finiteOrZero(r.clicks),
      impressions: finiteOrZero(r.impressions),
      ctr: finiteOrZero(r.ctr),
      position: finiteOrZero(r.position),
    });
  }
  return out;
}

/* ----------------------------- fetching ----------------------------- */

/** Views + sessions per note path, last 28 days, from GA4. */
export async function fetchGa4NoteStats(
  token: string,
): Promise<Map<string, Ga4NoteStats>> {
  const json = await googleFetch(
    `https://analyticsdata.googleapis.com/v1beta/properties/${GA4_PROPERTY_ID}:runReport`,
    token,
    {
      dateRanges: [{ startDate: '28daysAgo', endDate: 'today' }],
      dimensions: [{ name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }, { name: 'sessions' }],
      dimensionFilter: {
        filter: {
          fieldName: 'pagePath',
          stringFilter: { matchType: 'BEGINS_WITH', value: '/notes/' },
        },
      },
      limit: '250',
    },
  );
  return parseGa4Rows(json);
}

/** Clicks / impressions / CTR / position per page, from Search Console. */
export async function fetchGscNoteStats(
  token: string,
): Promise<Map<string, GscNoteStats>> {
  const w = googleWindows();
  const json = await googleFetch(
    `https://www.googleapis.com/webmasters/v3/sites/${GSC_SITE_URL_ENCODED}/searchAnalytics/query`,
    token,
    {
      startDate: w.gscStart,
      endDate: w.gscEnd,
      dimensions: ['page'],
      rowLimit: 250,
    },
  );
  return parseGscRows(json);
}

/* --------------------- query-level rows (evidence) -------------------- */

export interface GscQueryRow {
  /** Origin-stripped page path, e.g. "/notes/emq-explained". */
  page: string;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

/** Search Console page+query rows → flat evidence rows. */
export function parseGscQueryRows(json: unknown): GscQueryRow[] {
  const out: GscQueryRow[] = [];
  const rows = (json as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    const r = row as {
      keys?: unknown[];
      clicks?: unknown;
      impressions?: unknown;
      ctr?: unknown;
      position?: unknown;
    };
    const page = r.keys?.[0];
    const query = r.keys?.[1];
    if (typeof page !== 'string' || typeof query !== 'string') continue;
    out.push({
      page: stripSiteOrigin(page),
      query,
      clicks: finiteOrZero(r.clicks),
      impressions: finiteOrZero(r.impressions),
      ctr: finiteOrZero(r.ctr),
      position: finiteOrZero(r.position),
    });
  }
  return out;
}

/**
 * The Search Console window immediately before the current one — the
 * same 28-day length, ending the day before the current window starts.
 * Decay comparisons are only honest window-over-window like-for-like.
 */
export function googlePrevGscWindow(now: Date = new Date()): {
  gscStart: string;
  gscEnd: string;
} {
  const { gscStart } = googleWindows(now);
  const currStart = new Date(`${gscStart}T00:00:00`);
  const prevEnd = addDays(currStart, -1);
  const prevStart = addDays(prevEnd, -27);
  return { gscStart: isoDate(prevStart), gscEnd: isoDate(prevEnd) };
}

async function fetchGscQueriesInWindow(
  token: string,
  startDate: string,
  endDate: string,
): Promise<GscQueryRow[]> {
  const json = await googleFetch(
    `https://www.googleapis.com/webmasters/v3/sites/${GSC_SITE_URL_ENCODED}/searchAnalytics/query`,
    token,
    {
      startDate,
      endDate,
      dimensions: ['page', 'query'],
      rowLimit: 1000,
    },
  );
  return parseGscQueryRows(json);
}

/** Every page+query row Search Console reports for the current window. */
export async function fetchGscQueries(token: string): Promise<GscQueryRow[]> {
  const w = googleWindows();
  return fetchGscQueriesInWindow(token, w.gscStart, w.gscEnd);
}

/** The same rows for the previous 28-day window — the decay baseline. */
export async function fetchGscQueriesPrev(
  token: string,
): Promise<GscQueryRow[]> {
  const w = googlePrevGscWindow();
  return fetchGscQueriesInWindow(token, w.gscStart, w.gscEnd);
}

/* ------------------------------ merging ----------------------------- */

export interface MergedGoogleStats {
  views: number | null;
  sessions: number | null;
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  position: number | null;
}

/**
 * Join GA4 + Search Console rows onto post ids by "/notes/<id>".
 * A source with no row for a post leaves its fields null — absence is
 * "—" in the table, not zero. A null MAP (source not fetched / failed)
 * leaves every field from that source null.
 */
export function mergeGoogleStats(
  ids: string[],
  ga4: Map<string, Ga4NoteStats> | null,
  gsc: Map<string, GscNoteStats> | null,
): Map<string, MergedGoogleStats> {
  const out = new Map<string, MergedGoogleStats>();
  for (const id of ids) {
    const path = `/notes/${id}`;
    const g = ga4?.get(path);
    const s = gsc?.get(path);
    out.set(id, {
      views: g ? g.views : null,
      sessions: g ? g.sessions : null,
      clicks: s ? s.clicks : null,
      impressions: s ? s.impressions : null,
      ctr: s ? s.ctr : null,
      position: s ? s.position : null,
    });
  }
  return out;
}

export interface GoogleTotals {
  views: number | null;
  clicks: number | null;
  impressions: number | null;
}

/**
 * Totals across notes only, summed from rows Google actually returned.
 * The GA4 map is already filtered to /notes/ server-side; the Search
 * Console map holds every page, so only /notes/ keys are summed.
 * A null map (source unavailable) yields null totals for its fields.
 */
export function googleTotals(
  ga4: Map<string, Ga4NoteStats> | null,
  gsc: Map<string, GscNoteStats> | null,
): GoogleTotals {
  let views: number | null = null;
  if (ga4) {
    views = 0;
    for (const s of ga4.values()) views += s.views;
  }
  let clicks: number | null = null;
  let impressions: number | null = null;
  if (gsc) {
    clicks = 0;
    impressions = 0;
    for (const [path, s] of gsc) {
      if (!path.startsWith('/notes/')) continue;
      clicks += s.clicks;
      impressions += s.impressions;
    }
  }
  return { views, clicks, impressions };
}
