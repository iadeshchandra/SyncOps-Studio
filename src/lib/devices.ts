import { firestoreSdk, getDb, isDemoMode } from './firebase';

/**
 * Extension device bindings (FRAUD-DEVICE-CONTROL-DESIGN-2026-12-05,
 * collection `ext_devices`) — the device-binding half of fraud
 * control, fully separate from services data (spec §0).
 *
 * A "device" is one browser profile on one license. The document ID
 * is the SHA-256 hash of the extension install's random install ID —
 * the raw install ID is never stored, and presenting it is the
 * capability, exactly the discipline license keys use. Records carry
 * licensing data only: hashed install ID, OS family, country-level,
 * timestamps. NEVER page URLs, audits or browsing data.
 *
 * Who writes device docs: the activation endpoint (Worker) creates
 * them after validating a key. This module is the two human surfaces:
 *   - owner (console Licenses tab): list a license's devices,
 *     deactivate one, reset all — freeing slots the buyer manages.
 *   - buyer (client dashboard shelf): list their own licenses'
 *     devices and deactivate their own — the rules scope every buyer
 *     read/write through the license doc's buyerUid.
 *
 * Demo mode keeps a localStorage shelf so the surfaces stay
 * exercisable with no Firebase project; live mode is Firestore.
 */

export type ExtDeviceStatus = 'active' | 'deactivated';

export interface ExtDevice {
  /** Firestore document ID — runtime only; always === installIdHash. */
  id?: string;
  /** The ext_licenses document this device is bound to. */
  licenseRef: string;
  extensionSlug: string;
  /** SHA-256 hex of the install ID — also the document ID. */
  installIdHash: string;
  /** Coarse OS family only (e.g. "Windows"), never a fingerprint. */
  platform: string;
  /** 2-letter country from the edge, or '' when unknown. */
  country: string;
  firstSeen: string;
  lastSeen: string;
  status: ExtDeviceStatus;
}

const COLLECTION = 'ext_devices';
const DEVICES_LOCAL_KEY = 'syncops_ext_devices';

/* ------------------------------ demo shelf ------------------------------ */

function readLocal(): ExtDevice[] {
  try {
    const raw = localStorage.getItem(DEVICES_LOCAL_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as ExtDevice[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(rows: ExtDevice[]): void {
  try {
    localStorage.setItem(DEVICES_LOCAL_KEY, JSON.stringify(rows));
  } catch {
    /* storage unavailable — session-only demo */
  }
}

/* ------------------------------ mapping ------------------------------ */

function mapDevice(id: string, d: Record<string, unknown>): ExtDevice {
  return {
    id,
    licenseRef: typeof d.licenseRef === 'string' ? d.licenseRef : '',
    extensionSlug: typeof d.extensionSlug === 'string' ? d.extensionSlug : '',
    installIdHash: typeof d.installIdHash === 'string' ? d.installIdHash : id,
    platform: typeof d.platform === 'string' ? d.platform : '',
    country: typeof d.country === 'string' ? d.country : '',
    firstSeen: typeof d.firstSeen === 'string' ? d.firstSeen : '',
    lastSeen: typeof d.lastSeen === 'string' ? d.lastSeen : '',
    status: d.status === 'deactivated' ? 'deactivated' : 'active',
  };
}

function byFirstSeen(a: ExtDevice, b: ExtDevice): number {
  return a.firstSeen < b.firstSeen ? -1 : a.firstSeen > b.firstSeen ? 1 : 0;
}

async function queryByLicenseRefs(licenseRefs: string[]): Promise<ExtDevice[]> {
  const refs = [...new Set(licenseRefs.filter(Boolean))];
  if (refs.length === 0) return [];
  if (isDemoMode) {
    return readLocal()
      .filter((d) => refs.includes(d.licenseRef))
      .sort(byFirstSeen);
  }
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, query, where, getDocs } = await firestoreSdk();
  // One equality query per license: the counts involved (a plan's
  // device limit) are tiny, and this avoids composite-index demands.
  const perRef = await Promise.all(
    refs.map(async (ref) => {
      const snap = await getDocs(
        query(collection(liveDb, COLLECTION), where('licenseRef', '==', ref)),
      );
      const rows: ExtDevice[] = [];
      snap.forEach((d) => rows.push(mapDevice(d.id, d.data() as Record<string, unknown>)));
      return rows;
    }),
  );
  return perRef.flat().sort(byFirstSeen);
}

/* ------------------------------ reads ------------------------------ */

/** Owner read: every device bound to one license, oldest first. */
export function loadDevicesForLicense(licenseRef: string): Promise<ExtDevice[]> {
  return queryByLicenseRefs([licenseRef]);
}

/** Owner read across several licenses (console lists, reports). */
export function loadDevicesForLicenses(licenseRefs: string[]): Promise<ExtDevice[]> {
  return queryByLicenseRefs(licenseRefs);
}

/** Buyer read: the devices on the signed-in buyer's own licenses.
 *  The rules scope the underlying queries through each license doc's
 *  buyerUid — a ref that isn't theirs simply returns nothing. */
export function loadMyDevices(licenseRefs: string[]): Promise<ExtDevice[]> {
  return queryByLicenseRefs(licenseRefs);
}

/* ------------------------------ writes ------------------------------ */

async function patchDevice(docId: string, patch: Partial<ExtDevice>): Promise<void> {
  if (isDemoMode) {
    writeLocal(
      readLocal().map((d) =>
        (d.id ?? d.installIdHash) === docId ? { ...d, ...patch } : d,
      ),
    );
    return;
  }
  const liveDb = await getDb();
  if (!liveDb) throw new Error('Devices are unavailable right now — please try again in a moment.');
  const { doc, updateDoc } = await firestoreSdk();
  await updateDoc(doc(liveDb, COLLECTION, docId), patch as Record<string, any>);
}

/** Owner: deactivate one device, freeing its slot on the license. */
export async function deactivateDevice(docId: string): Promise<void> {
  await patchDevice(docId, { status: 'deactivated' });
}

/** Buyer: deactivate one of their own devices (the rules check the
 *  license's buyerUid). Same effect as the owner's button — the slot
 *  frees immediately; the profile needs a free slot to return. */
export async function buyerDeactivateDevice(docId: string): Promise<void> {
  await patchDevice(docId, { status: 'deactivated' });
}

/**
 * Owner: deactivate every active device on a license (the leak /
 * fresh-start playbook). Returns how many devices were deactivated.
 */
export async function resetDevicesForLicense(licenseRef: string): Promise<number> {
  const devices = await loadDevicesForLicense(licenseRef);
  const active = devices.filter((d) => d.status === 'active');
  for (const d of active) {
    await patchDevice(d.id ?? d.installIdHash, { status: 'deactivated' });
  }
  return active.length;
}

/** Active-device count for one license — the "n/limit" numerator. */
export function activeDeviceCount(devices: ExtDevice[]): number {
  return devices.filter((d) => d.status === 'active').length;
}
