/**
 * Follow-up sends via the Cloudflare relay (owner-approved 2026-11-30).
 *
 * The console never talks to the email API directly — provider APIs
 * forbid browser calls (no CORS, by their own documentation). Instead
 * the owner's signed-in console calls our single-purpose Cloudflare
 * Worker relay, which holds the Brevo API key as a server secret and
 * sends one approved follow-up to one lead.
 *
 * Relay configuration lives in the API Keys desk (platformConfig/apiKeys,
 * an owner-only document): two enabled entries whose names mention
 * "relay" — one holding the Worker URL (its value starts with https://),
 * one holding the relay token (its name also mentions "token"). The
 * public app can never read that document, so neither value can leak to
 * visitors; the token is still treated as a credential throughout.
 */
import { firestoreSdk, getDb, isDemoMode } from './firebase';

export interface RelayConfig {
  url: string;
  token: string;
}

interface KeyLike {
  name: string;
  value: string;
  enabled: boolean;
}

async function readDeskKeys(): Promise<KeyLike[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, getDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
    if (!snap.exists()) return [];
    return (snap.data() as { keys?: KeyLike[] }).keys ?? [];
  }
  try {
    const raw = localStorage.getItem('syncops_apikeys');
    const parsed = raw ? (JSON.parse(raw) as { keys?: KeyLike[] }) : {};
    return parsed.keys ?? [];
  } catch {
    return [];
  }
}

/** The relay URL + token from the API Keys desk, or null when the relay
 *  has not been set up yet. */
export async function loadRelayConfig(): Promise<RelayConfig | null> {
  try {
    const keys = (await readDeskKeys()).filter((k) => k.enabled && /relay/i.test(k.name));
    const url = keys.find((k) => /^https:\/\//i.test(k.value.trim()))?.value.trim();
    const token = keys.find(
      (k) => /token/i.test(k.name) && !/^https:\/\//i.test(k.value.trim()) && k.value.trim().length >= 8,
    )?.value.trim();
    if (!url || !token) return null;
    return { url, token };
  } catch {
    return null;
  }
}

/** Send one approved follow-up through the relay. Resolves with the
 *  Brevo message id; throws with the relay's / Brevo's own error text —
 *  a failed send is never reported as a success. */
export async function sendFollowUpViaRelay(
  cfg: RelayConfig,
  input: { to: string; subject: string; body: string; leadRef: string },
): Promise<{ messageId: string }> {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Relay-Token': cfg.token },
    body: JSON.stringify(input),
  });
  let data: { ok?: boolean; messageId?: string; error?: string } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    /* non-JSON — handled by the status check below */
  }
  if (!res.ok || !data.ok || !data.messageId) {
    throw new Error(data.error || `The relay answered HTTP ${res.status} without a confirmation.`);
  }
  return { messageId: data.messageId };
}
