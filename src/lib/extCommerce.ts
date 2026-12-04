import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logExtEvent } from './extMonetization';
import {
  issueSaleLicense,
  licenseDocId,
  loadLicenses,
  type ExtensionLicense,
} from './licenses';
import type { ExtPlan, ExtPlanPeriod } from '../data/extMonetization';

/**
 * Extension commerce — the built-in checkout for extension plans
 * (collection `ext_purchases`), fully separate from services data
 * (CONSOLE-SYSTEM-SPEC §0): this module never reads or writes orders,
 * leads, quotes or clients. A services client and an extension buyer
 * are the same person under one Firebase Auth uid — no linking step
 * exists or is needed.
 *
 * The flow (payments are coordination, never custody — the same law
 * as services claims):
 *   1. A signed-in buyer taps Buy on the extension page. The purchase
 *      is born 'awaiting-payment' with the amount copied from the
 *      PLAN RECORD — the buyer never types a price.
 *   2. The page shows the studio's payment methods (platform payment
 *      config, read-only) and the buyer pays the studio directly,
 *      then submits their transaction ID → 'claim-submitted'.
 *   3. The owner verifies the payment in their own app and approves
 *      or rejects from the console Sales queue. Approval issues the
 *      license (source 'sale'); the buyer then generates their OWN
 *      key in their dashboard and binds only its hash (the key
 *      ceremony — see bindLicenseKey).
 *
 * A plan whose checkoutUrl is set never reaches this module: the
 * external checkout wins, exactly as before.
 *
 * Every transition appends a 'purchase' entry to ext_events with
 * counts and plan facts only — never a buyer email (spec §5's
 * privacy law applied to the audit trail).
 */

export type ExtPurchaseStatus =
  | 'awaiting-payment'
  | 'claim-submitted'
  | 'approved'
  | 'rejected';

export interface ExtPurchase {
  /** Firestore document ID (auto). */
  id: string;
  extensionSlug: string;
  planId: string;
  /** Denormalised at purchase time — the record keeps the plan's
   *  name and price as they were when the buyer committed. */
  planName: string;
  price: number;
  currency: string;
  buyerUid: string;
  buyerEmail: string;
  status: ExtPurchaseStatus;
  /** The buyer's payment transaction ID, '' until they claim. */
  txnId: string;
  /** ISO timestamp the purchase was created. */
  createdAt: string;
  /** ISO timestamp of the owner's decision, or null. */
  decidedAt: string | null;
  /** The license this purchase issued: the ext_licenses document id
   *  (which for a sale license is the purchase id — the doc is
   *  addressed by it until the buyer binds their key into its
   *  keyHash field). '' until approved. */
  licenseKeyHash: string;
  /** The owner's note on a rejection, shown to the buyer. */
  decisionNote: string;
}

const PURCHASES_COLLECTION = 'ext_purchases';
const LICENSES_COLLECTION = 'ext_licenses';
const PURCHASES_LOCAL_KEY = 'syncops_ext_purchases';
const SALE_LICENSES_LOCAL_KEY = 'syncops_ext_sale_licenses';

/* ------------------------------ demo shelf ------------------------------ */

function readLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, rows: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    /* storage unavailable — session-only demo */
  }
}

function randomId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ------------------------------ mapping ------------------------------ */

function mapPurchase(id: string, d: Record<string, unknown>): ExtPurchase {
  const status = d.status;
  return {
    id,
    extensionSlug: typeof d.extensionSlug === 'string' ? d.extensionSlug : '',
    planId: typeof d.planId === 'string' ? d.planId : '',
    planName: typeof d.planName === 'string' ? d.planName : '',
    price: typeof d.price === 'number' && Number.isFinite(d.price) ? d.price : 0,
    currency: typeof d.currency === 'string' && d.currency ? d.currency : 'USD',
    buyerUid: typeof d.buyerUid === 'string' ? d.buyerUid : '',
    buyerEmail: typeof d.buyerEmail === 'string' ? d.buyerEmail : '',
    status:
      status === 'claim-submitted' || status === 'approved' || status === 'rejected'
        ? status
        : 'awaiting-payment',
    txnId: typeof d.txnId === 'string' ? d.txnId : '',
    createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
    decidedAt: typeof d.decidedAt === 'string' ? d.decidedAt : null,
    licenseKeyHash: typeof d.licenseKeyHash === 'string' ? d.licenseKeyHash : '',
    decisionNote: typeof d.decisionNote === 'string' ? d.decisionNote : '',
  };
}

/* ------------------------------ buyer side ------------------------------ */

/**
 * Start a purchase for a signed-in buyer. The amount, currency and
 * plan name are copied from the plan record — money figures always
 * come from the record, never from buyer input.
 */
export async function createPurchase(input: {
  slug: string;
  plan: ExtPlan;
  buyerUid: string;
  buyerEmail: string;
}): Promise<ExtPurchase> {
  const draft: Omit<ExtPurchase, 'id'> = {
    extensionSlug: input.slug,
    planId: input.plan.id,
    planName: input.plan.name,
    price: input.plan.price,
    currency: input.plan.currency,
    buyerUid: input.buyerUid,
    buyerEmail: input.buyerEmail.trim(),
    status: 'awaiting-payment',
    txnId: '',
    createdAt: new Date().toISOString(),
    decidedAt: null,
    licenseKeyHash: '',
    decisionNote: '',
  };
  let id = '';
  if (isDemoMode) {
    id = randomId('extp');
    writeLocal(PURCHASES_LOCAL_KEY, [{ id, ...draft }, ...readLocal<ExtPurchase>(PURCHASES_LOCAL_KEY)]);
  } else {
    const liveDb = await getDb();
    if (!liveDb) throw new Error('Purchases are unavailable right now — please try again in a moment.');
    const { addDoc, collection } = await firestoreSdk();
    const ref = await addDoc(collection(liveDb, PURCHASES_COLLECTION), draft);
    id = ref.id;
  }
  await logExtEvent(
    'purchase',
    input.slug,
    `Purchase started — plan "${input.plan.name}", ${input.plan.currency} ${input.plan.price} (awaiting payment).`,
  );
  return { id, ...draft };
}

/** Every purchase belonging to one account, newest first. */
export async function myPurchases(uid: string): Promise<ExtPurchase[]> {
  if (!uid) return [];
  if (isDemoMode) {
    return readLocal<ExtPurchase>(PURCHASES_LOCAL_KEY)
      .filter((p) => p.buyerUid === uid)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, query, where, getDocs } = await firestoreSdk();
  const snap = await getDocs(
    query(collection(liveDb, PURCHASES_COLLECTION), where('buyerUid', '==', uid)),
  );
  const rows: ExtPurchase[] = [];
  snap.forEach((d) => rows.push(mapPurchase(d.id, d.data() as Record<string, unknown>)));
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return rows;
}

/**
 * The buyer's one move after creating a purchase: they paid, here is
 * the transaction ID. The rules allow exactly this transition
 * (awaiting-payment → claim-submitted, status + txnId only).
 */
export async function submitClaim(purchase: ExtPurchase, txnId: string): Promise<ExtPurchase> {
  const clean = txnId.trim();
  if (!clean) throw new Error('Enter the transaction ID from your payment app.');
  if (clean.length > 64) throw new Error('That transaction ID is too long — check it and try again.');
  if (purchase.status !== 'awaiting-payment') {
    throw new Error('This purchase is no longer waiting for a payment claim.');
  }
  if (isDemoMode) {
    const rows = readLocal<ExtPurchase>(PURCHASES_LOCAL_KEY).map((p) =>
      p.id === purchase.id ? { ...p, status: 'claim-submitted' as const, txnId: clean } : p,
    );
    writeLocal(PURCHASES_LOCAL_KEY, rows);
  } else {
    const liveDb = await getDb();
    if (!liveDb) throw new Error('Claims are unavailable right now — please try again in a moment.');
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, PURCHASES_COLLECTION, purchase.id), {
      status: 'claim-submitted',
      txnId: clean,
    });
  }
  await logExtEvent(
    'purchase',
    purchase.extensionSlug,
    `Payment claimed — plan "${purchase.planName}", ${purchase.currency} ${purchase.price} (awaiting the owner's verification).`,
  );
  return { ...purchase, status: 'claim-submitted', txnId: clean };
}

/** Every license belonging to one account (any extension). */
export async function myLicenses(uid: string): Promise<ExtensionLicense[]> {
  if (!uid) return [];
  if (isDemoMode) {
    // Demo mode keeps sale licenses in two shelves (lib/licenses'
    // in-memory rows and this module's localStorage shelf, which is
    // where key bindings land). Merge by document id, shelf winning,
    // so a bound key is what the dashboard shows.
    const shelf = readLocal<ExtensionLicense>(SALE_LICENSES_LOCAL_KEY).filter(
      (l) => l.buyerUid === uid,
    );
    const shelfIds = new Set(shelf.map((l) => licenseDocId(l)));
    const rest = (await loadLicenses()).filter(
      (l) => l.buyerUid === uid && !shelfIds.has(licenseDocId(l)),
    );
    return [...shelf, ...rest].sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1));
  }
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, query, where, getDocs } = await firestoreSdk();
  const snap = await getDocs(
    query(collection(liveDb, LICENSES_COLLECTION), where('buyerUid', '==', uid)),
  );
  const rows: ExtensionLicense[] = [];
  snap.forEach((d) => rows.push({ ...(d.data() as ExtensionLicense), id: d.id }));
  rows.sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1));
  return rows;
}

/**
 * The key ceremony, binding half: the buyer generated a key ON THEIR
 * OWN DEVICE (lib/licenses generateLicenseKey) and sends ONLY its
 * SHA-256 hash + prefix. The rules allow the buyer to change exactly
 * these two fields on exactly their own license doc. Re-binding
 * (reissue) replaces the hash — the old key dies at its next verify.
 */
export async function bindLicenseKey(
  license: ExtensionLicense,
  keyHash: string,
  keyPrefix: string,
): Promise<void> {
  const docId = licenseDocId(license);
  if (isDemoMode) {
    const shelf = readLocal<ExtensionLicense>(SALE_LICENSES_LOCAL_KEY);
    const bound = { ...license, keyHash, keyPrefix };
    const next = shelf.some((l) => licenseDocId(l) === docId)
      ? shelf.map((l) => (licenseDocId(l) === docId ? bound : l))
      : [bound, ...shelf];
    writeLocal(SALE_LICENSES_LOCAL_KEY, next);
    return;
  }
  const liveDb = await getDb();
  if (!liveDb) throw new Error('Key binding is unavailable right now — please try again in a moment.');
  const { doc, updateDoc, setDoc, deleteDoc } = await firestoreSdk();
  const previousHash = license.keyHash;
  await updateDoc(doc(liveDb, LICENSES_COLLECTION, docId), { keyHash, keyPrefix });
  // Alias book: the verify endpoint resolves a key by its hash, so
  // the new hash points at this license doc from now on — and the
  // previous hash (on a reissue) stops resolving.
  await setDoc(doc(liveDb, 'ext_license_keys', keyHash), {
    licenseId: docId,
    extensionSlug: license.extensionSlug,
  });
  if (previousHash && previousHash !== keyHash) {
    await deleteDoc(doc(liveDb, 'ext_license_keys', previousHash));
  }
}

/* ------------------------------ owner side ------------------------------ */

/** Owner read: every purchase, or one extension's, newest first. */
export async function loadPurchases(slug?: string): Promise<ExtPurchase[]> {
  if (isDemoMode) {
    return readLocal<ExtPurchase>(PURCHASES_LOCAL_KEY)
      .filter((p) => !slug || p.extensionSlug === slug)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, query, where, getDocs } = await firestoreSdk();
  const snap = slug
    ? await getDocs(query(collection(liveDb, PURCHASES_COLLECTION), where('extensionSlug', '==', slug)))
    : await getDocs(collection(liveDb, PURCHASES_COLLECTION));
  const rows: ExtPurchase[] = [];
  snap.forEach((d) => rows.push(mapPurchase(d.id, d.data() as Record<string, unknown>)));
  rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return rows;
}

async function patchPurchase(id: string, patch: Partial<ExtPurchase>): Promise<void> {
  if (isDemoMode) {
    writeLocal(
      PURCHASES_LOCAL_KEY,
      readLocal<ExtPurchase>(PURCHASES_LOCAL_KEY).map((p) => (p.id === id ? { ...p, ...patch } : p)),
    );
    return;
  }
  const liveDb = await getDb();
  if (!liveDb) throw new Error('The decision could not be saved — try again.');
  const { doc, updateDoc } = await firestoreSdk();
  await updateDoc(doc(liveDb, PURCHASES_COLLECTION, id), patch as Record<string, any>);
}

/** Expiry for a freshly issued sale license, from the plan's period:
 *  one-time = lifetime, monthly = +30 days, yearly = +365 days. */
export function saleExpiry(period: ExtPlanPeriod, from = new Date()): string | null {
  if (period === 'once') return null;
  const days = period === 'monthly' ? 30 : 365;
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Approve a purchase: issue its license (source 'sale', addressed by
 * the purchase id, key fields empty — the buyer generates their own
 * key), then stamp the purchase approved with the license's address.
 * Guarded to undecided purchases so a double-tap can never issue
 * twice; issueSaleLicense's setDoc makes a retry idempotent anyway.
 */
export async function approvePurchase(
  purchase: ExtPurchase,
  period: ExtPlanPeriod,
): Promise<ExtensionLicense> {
  if (purchase.status === 'approved' || purchase.status === 'rejected') {
    throw new Error('This purchase was already decided — refresh the queue before deciding again.');
  }
  const license = await issueSaleLicense({
    purchaseId: purchase.id,
    slug: purchase.extensionSlug,
    planId: purchase.planId,
    planName: purchase.planName,
    buyerUid: purchase.buyerUid,
    buyerEmail: purchase.buyerEmail,
    expiresAt: saleExpiry(period),
  });
  if (isDemoMode) {
    const shelf = readLocal<ExtensionLicense>(SALE_LICENSES_LOCAL_KEY).filter(
      (l) => licenseDocId(l) !== purchase.id,
    );
    writeLocal(SALE_LICENSES_LOCAL_KEY, [license, ...shelf]);
  }
  await patchPurchase(purchase.id, {
    status: 'approved',
    decidedAt: new Date().toISOString(),
    licenseKeyHash: licenseDocId(license),
  });
  await logExtEvent(
    'purchase',
    purchase.extensionSlug,
    `Purchase approved — plan "${purchase.planName}", ${purchase.currency} ${purchase.price}. License issued; the buyer generates their key in their dashboard.`,
  );
  return license;
}

/** Reject a purchase, with the note the buyer will see. */
export async function rejectPurchase(purchase: ExtPurchase, note: string): Promise<void> {
  if (purchase.status === 'approved' || purchase.status === 'rejected') {
    throw new Error('This purchase was already decided — refresh the queue before deciding again.');
  }
  await patchPurchase(purchase.id, {
    status: 'rejected',
    decidedAt: new Date().toISOString(),
    decisionNote: note.trim(),
  });
  await logExtEvent(
    'purchase',
    purchase.extensionSlug,
    `Purchase rejected — plan "${purchase.planName}", ${purchase.currency} ${purchase.price}${note.trim() ? ' (a note was left for the buyer)' : ''}.`,
  );
}
