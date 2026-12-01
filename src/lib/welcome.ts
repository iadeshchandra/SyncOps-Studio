/**
 * Welcome Pack sends (owner-approved 2026-12-01) — the studio stops
 * being silent at the two moments a stranger becomes a client:
 *
 *   - a signed-in client places an order  → /welcome/order
 *   - a visitor finishes signing up       → /welcome/signup
 *
 * Both go through the Cloudflare relay (Worker v2), but unlike the
 * console's follow-up sends they carry NO relay token — a client
 * browser can never hold it. Auth is the caller's own Firebase ID
 * token: the Worker verifies it against Google's signing keys and
 * sends only to the token's own email address (for orders, only after
 * reading the order back and matching its clientEmail). Nothing here
 * can be aimed at a stranger.
 *
 * Relay URL discovery mirrors followup.ts's desk read, with one honest
 * wrinkle: the apiKeys document is owner-only under the Firestore
 * rules, so the desk read succeeds in the owner's browser and is
 * denied in a client's. The fallback below is the Worker's public
 * address — public information, printed in the runbook and visible in
 * any network log; it is NOT a credential. The token is the auth, and
 * the token is never here. If the owner ever recreates the Worker
 * under a new name, the desk entry (readable in his own browser) still
 * wins wherever it can be read.
 *
 * FIRE-AND-FORGET throughout: every function resolves quietly, never
 * throws, and a failed welcome can never break ordering or signup —
 * the order record and the account are the source of truth.
 */
import { firestoreSdk, getAuth, getDb, isDemoMode } from './firebase';

const RELAY_URL_FALLBACK = 'https://syncops-relay.iadeshchandra.workers.dev';

interface KeyLike {
  name: string;
  value: string;
  scope?: string;
  enabled: boolean;
}

/** The client-safe relay URL from the API Keys desk, or null when the
 *  desk cannot be read (non-owner browser) or holds no URL yet. */
async function deskRelayUrl(): Promise<string | null> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
      if (!snap.exists()) return null;
      const keys = (snap.data() as { keys?: KeyLike[] }).keys ?? [];
      const hit = keys.find(
        (k) => k.enabled && k.name === 'brevoRelayUrl' && /^https:\/\//i.test(k.value.trim()),
      );
      return hit ? hit.value.trim() : null;
    }
    const raw = localStorage.getItem('syncops_apikeys');
    const parsed = raw ? (JSON.parse(raw) as { keys?: KeyLike[] }) : {};
    const hit = (parsed.keys ?? []).find(
      (k) => k.enabled && k.name === 'brevoRelayUrl' && /^https:\/\//i.test(k.value.trim()),
    );
    return hit ? hit.value.trim() : null;
  } catch {
    return null;
  }
}

async function relayBaseUrl(): Promise<string> {
  return (await deskRelayUrl()) ?? RELAY_URL_FALLBACK;
}

async function currentIdToken(): Promise<string | null> {
  try {
    const auth = await getAuth();
    const user = auth?.currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

/** POST one welcome call; resolves with the Brevo message id on a
 *  confirmed send, null on any failure. Never throws. */
async function postWelcome(path: string, body: Record<string, unknown>): Promise<string | null> {
  try {
    const token = await currentIdToken();
    if (!token) return null;
    const base = (await relayBaseUrl()).replace(/\/+$/, '');
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      messageId?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.messageId) return null;
    return data.messageId;
  } catch {
    return null;
  }
}

/** Best-effort audit trail for a confirmed send. Loaded dynamically:
 *  admin.ts already imports auth.tsx, so a static import from here
 *  would close an import cycle. A denied audit write (the rules judge
 *  it, not us) is swallowed by logAudit itself — never throws. */
async function auditWelcome(action: string, details: string): Promise<void> {
  try {
    const { logAudit } = await import('./admin');
    await logAudit(action, details, 'welcome');
  } catch {
    /* audit is a courtesy record — the Brevo send is the fact */
  }
}

/** The order welcome: email + optional PDF attachment, sent by the
 *  relay to the ordering account's own email. Call fire-and-forget
 *  after the order write succeeds. */
export async function sendOrderWelcome(orderId: string, pdfBase64?: string | null): Promise<void> {
  const messageId = await postWelcome('/welcome/order', {
    orderId,
    ...(pdfBase64 ? { pdfBase64 } : {}),
  });
  if (messageId) {
    await auditWelcome('welcome.order', `Order ${orderId} — welcome sent · Brevo message ${messageId}`);
  }
}

/** The registration welcome: call fire-and-forget right after a
 *  successful signup. The Worker enforces freshness (auth_time within
 *  the hour), so a stale session can never replay it. */
export async function sendSignupWelcome(): Promise<void> {
  const messageId = await postWelcome('/welcome/signup', {});
  if (messageId) {
    await auditWelcome('welcome.signup', `Registration welcome sent · Brevo message ${messageId}`);
  }
}
