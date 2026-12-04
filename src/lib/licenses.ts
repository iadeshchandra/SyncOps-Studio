import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logExtEvent } from './extMonetization';

/**
 * Extension license keys (CONSOLE-SYSTEM-SPEC §1, collection
 * `ext_licenses`) — fully separate from services data (spec §0):
 * buyer emails live ONLY here, never in leads/orders/clients.
 *
 * Security laws (spec §5):
 *  - The raw key is shown ONCE, at issue time. Only its SHA-256 hash
 *    is stored — as the document ID — so presenting a key is itself
 *    what unlocks a single-document read of its own entitlement
 *    (the verify pattern: the extension POSTs the key to the verify
 *    endpoint, which hashes it and reads this doc).
 *  - Keys are SOPA- + 18 crypto-random chars in three groups of six
 *    (25 chars total, from crypto.getRandomValues).
 *  - Nothing here runs automatically: v1 issuance is manual, by the
 *    owner, from this console (spec §3). A payment webhook may issue
 *    later; it will call the same shape with source 'sale'.
 *  - Every mutation appends to the ext_events audit log.
 */

export type LicenseStatus = 'active' | 'revoked' | 'expired';
export type LicenseSource = 'sale' | 'manual';

export interface ExtensionLicense {
  /** SHA-256 hex of the raw key — also the Firestore document ID. */
  keyHash: string;
  /** First 6 random chars of the key (the group after "SOPA-") —
   *  the human handle for lists and search. Never enough to use. */
  keyPrefix: string;
  extensionSlug: string;
  planId: string;
  /** Denormalised plan name at issue/move time — display + reports
   *  keep working even if the plan is later renamed or removed. */
  planName: string;
  buyerEmail: string;
  status: LicenseStatus;
  /** ISO timestamp the key was issued. */
  issuedAt: string;
  /** ISO date (YYYY-MM-DD) the entitlement ends, or null = lifetime. */
  expiresAt: string | null;
  source: LicenseSource;
  /** ISO timestamp of the last successful verify, or null. */
  lastVerifiedAt: string | null;
  verifyCount: number;
  notes: string;
}

const COLLECTION = 'ext_licenses';
const KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateLicenseKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]);
  const groups = [0, 6, 12].map((i) => chars.slice(i, i + 6).join(''));
  return `SOPA-${groups.join('-')}`;
}

export async function hashLicenseKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key.trim()));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function keyPrefixOf(key: string): string {
  return key.split('-')[1] ?? '';
}

/** The status a human should see: a stored 'active' key whose expiry
 *  date has passed IS expired, whether or not anything has swept the
 *  stored field yet. */
export function displayStatus(lic: ExtensionLicense): LicenseStatus {
  if (lic.status === 'revoked') return 'revoked';
  if (lic.status === 'expired') return 'expired';
  if (lic.expiresAt && lic.expiresAt < new Date().toISOString().slice(0, 10)) return 'expired';
  return 'active';
}

/* Demo mode keeps an in-memory shelf so the console stays exercisable
 * with no Firebase project; live mode is Firestore or nothing. */
let demoRows: ExtensionLicense[] = [];

export async function loadLicenses(slug?: string): Promise<ExtensionLicense[]> {
  if (isDemoMode) {
    return demoRows
      .filter((r) => !slug || r.extensionSlug === slug)
      .sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1));
  }
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, query, where, getDocs } = await firestoreSdk();
  const snap = slug
    ? await getDocs(query(collection(liveDb, COLLECTION), where('extensionSlug', '==', slug)))
    : await getDocs(collection(liveDb, COLLECTION));
  const rows: ExtensionLicense[] = [];
  snap.forEach((d) => rows.push(d.data() as ExtensionLicense));
  rows.sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1));
  return rows;
}

export async function issueLicense(input: {
  slug: string;
  planId: string;
  planName: string;
  buyerEmail: string;
  expiresAt: string | null;
  notes: string;
}): Promise<{ key: string; license: ExtensionLicense }> {
  const key = generateLicenseKey();
  const keyHash = await hashLicenseKey(key);
  const license: ExtensionLicense = {
    keyHash,
    keyPrefix: keyPrefixOf(key),
    extensionSlug: input.slug,
    planId: input.planId,
    planName: input.planName,
    buyerEmail: input.buyerEmail.trim(),
    status: 'active',
    issuedAt: new Date().toISOString(),
    expiresAt: input.expiresAt,
    source: 'manual',
    lastVerifiedAt: null,
    verifyCount: 0,
    notes: input.notes.trim(),
  };
  if (isDemoMode) {
    demoRows = [license, ...demoRows];
  } else {
    const liveDb = await getDb();
    if (liveDb) {
      const { doc, setDoc } = await firestoreSdk();
      await setDoc(doc(liveDb, COLLECTION, keyHash), license);
    }
  }
  await logExtEvent(
    'issue',
    input.slug,
    `Key ${license.keyPrefix}… issued to ${license.buyerEmail} on plan "${license.planName}" (manual).`,
  );
  return { key, license };
}

async function patchLicense(
  keyHash: string,
  patch: Partial<ExtensionLicense>,
): Promise<void> {
  if (isDemoMode) {
    demoRows = demoRows.map((r) => (r.keyHash === keyHash ? { ...r, ...patch } : r));
    return;
  }
  const liveDb = await getDb();
  if (!liveDb) return;
  const { doc, updateDoc } = await firestoreSdk();
  await updateDoc(doc(liveDb, COLLECTION, keyHash), patch as Record<string, any>);
}

export async function setLicenseStatus(
  lic: ExtensionLicense,
  status: 'active' | 'revoked',
): Promise<void> {
  await patchLicense(lic.keyHash, { status });
  await logExtEvent(
    status === 'revoked' ? 'revoke' : 'restore',
    lic.extensionSlug,
    `Key ${lic.keyPrefix}… (${lic.buyerEmail}) ${status === 'revoked' ? 'revoked' : 'restored to active'}.`,
  );
}

/** Extend by N days from the later of (today, current expiry) — or
 *  set lifetime (expiresAt null). Returns the new expiry. */
export async function extendLicense(
  lic: ExtensionLicense,
  days: number | 'lifetime',
): Promise<string | null> {
  if (days === 'lifetime') {
    await patchLicense(lic.keyHash, { expiresAt: null, status: 'active' });
    await logExtEvent(
      'extend',
      lic.extensionSlug,
      `Key ${lic.keyPrefix}… (${lic.buyerEmail}) extended to lifetime.`,
    );
    return null;
  }
  const base = lic.expiresAt ? new Date(`${lic.expiresAt}T00:00:00Z`) : new Date();
  const now = new Date();
  const from = base.getTime() > now.getTime() ? base : now;
  const next = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  const iso = next.toISOString().slice(0, 10);
  await patchLicense(lic.keyHash, { expiresAt: iso, status: 'active' });
  await logExtEvent(
    'extend',
    lic.extensionSlug,
    `Key ${lic.keyPrefix}… (${lic.buyerEmail}) extended by ${days} days, to ${iso}.`,
  );
  return iso;
}

export async function moveLicensePlan(
  lic: ExtensionLicense,
  planId: string,
  planName: string,
): Promise<void> {
  await patchLicense(lic.keyHash, { planId, planName });
  await logExtEvent(
    'move-plan',
    lic.extensionSlug,
    `Key ${lic.keyPrefix}… (${lic.buyerEmail}) moved to plan "${planName}".`,
  );
}
