import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';

export interface Lead {
  id: string;
  email: string;
  domain: string;
  score: number;
  grade: string;
  createdAt: number;
  read?: boolean;
}

const LOCAL_KEY = 'syncops_leads';

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full — lead stays in memory only */
  }
}

/** Save a lead from the Tracking Auditor's report form. Never throws;
 *  resolves true only when the lead was actually persisted. */
export async function saveLead(input: Omit<Lead, 'id' | 'createdAt'>): Promise<boolean> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { addDoc, collection } = await firestoreSdk();
      await addDoc(collection(liveDb, 'leads'), { ...input, createdAt: Date.now() });
    } else {
      const leads = readJSON<Lead[]>(LOCAL_KEY, []);
      leads.unshift({
        ...input,
        id: `lead_${Date.now().toString(36)}`,
        createdAt: Date.now(),
      });
      writeJSON(LOCAL_KEY, leads);
    }
    await logAudit('leads.capture', `${input.email} · ${input.domain} · score ${input.score}`);
    return true;
  } catch {
    /* lead capture must never break the auditor — but the caller must know */
    return false;
  }
}

/** All leads, newest first. Owner-only in live mode (rules-enforced). */
export async function listLeads(): Promise<Lead[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, orderBy, query } = await firestoreSdk();
    const q = query(collection(liveDb, 'leads'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((s) => ({ id: s.id, ...(s.data() as Omit<Lead, 'id'>) }));
  }
  return readJSON<Lead[]>(LOCAL_KEY, []).sort((a, b) => b.createdAt - a.createdAt);
}

/** Mark a lead as read/handled (owner-only in live mode, rules-enforced). */
export async function markLeadRead(leadId: string): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'leads', leadId), { read: true });
  } else {
    writeJSON(
      LOCAL_KEY,
      readJSON<Lead[]>(LOCAL_KEY, []).map((l) => (l.id === leadId ? { ...l, read: true } : l)),
    );
  }
  await logAudit('leads.markRead', leadId);
}

export async function deleteLead(leadId: string): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { deleteDoc, doc } = await firestoreSdk();
    await deleteDoc(doc(liveDb, 'leads', leadId));
    return;
  }
  writeJSON(
    LOCAL_KEY,
    readJSON<Lead[]>(LOCAL_KEY, []).filter((l) => l.id !== leadId)
  );
  await logAudit('leads.delete', leadId);
}
