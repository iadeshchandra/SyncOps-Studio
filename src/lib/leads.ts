import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';

/** The structured shape a Get-a-Quote request carries (source 'quote').
 *  The visitor states it; nothing here is measured or scored by us, so a
 *  quote lead's score/grade stay 0/'—' (no assessment was ever made). */
export interface QuoteFacts {
  serviceLineId: string;
  platforms: string[];
  adSpendBand: string;
  storeCount: string;
  problem?: string;
  whatsapp?: string;
}

/** The quote form has a name field, but the rules lock the `quote`
 *  facts map to a fixed key list with no `name` key (firestore.rules)
 *  — and the lead's top-level shape is locked too. So the name rides
 *  inside `problem`, the form's notes field, with a `Name: … — ` marker
 *  the readers below split back out. The marker is the contract:
 *  Quote.tsx writes it, LeadsTab and the brief read it. The stored
 *  string is capped at the rules' 1200-char `problem` limit — the name
 *  is kept whole and the problem tail gives way, never the reverse. */
export const QUOTE_PROBLEM_MAX = 1200;

export function buildQuoteProblem(name: string, problem: string): string | undefined {
  const n = name.trim().slice(0, 80);
  const p = problem.trim();
  if (!n && !p) return undefined;
  if (!n) return p.slice(0, QUOTE_PROBLEM_MAX);
  if (!p) return `Name: ${n}`;
  const prefix = `Name: ${n} — `;
  return `${prefix}${p.slice(0, Math.max(0, QUOTE_PROBLEM_MAX - prefix.length))}`;
}

/** The visitor's name from a stored quote `problem`, or null when the
 *  form was submitted without one (or the lead predates the field). */
export function quoteName(q: QuoteFacts): string | null {
  if (!q.problem || !q.problem.startsWith('Name: ')) return null;
  const rest = q.problem.slice('Name: '.length);
  const sep = rest.indexOf(' — ');
  return sep === -1 ? rest : rest.slice(0, sep);
}

/** The problem text with the `Name: … — ` marker stripped — what the
 *  brief quotes and the console shows as the problem. Null when the
 *  stored problem carried only a name. */
export function quoteProblemBody(q: QuoteFacts): string | null {
  if (!q.problem) return null;
  if (!q.problem.startsWith('Name: ')) return q.problem;
  const rest = q.problem.slice('Name: '.length);
  const sep = rest.indexOf(' — ');
  return sep === -1 ? null : rest.slice(sep + 3);
}

/** The lead's lifecycle stage (Phase 1, owner-set from the console
 *  only — the public create is shape-locked without it, so a lead is
 *  always born stageless, which every reader treats as 'new'). The
 *  brief respects it: 'won' / 'lost' close the lead (no further
 *  follow-ups or nudges) and 'do-not-contact' makes it invisible to
 *  every brief branch. */
export type LeadStage =  | 'new'
  | 'contacted'
  | 'conversation'
  | 'won'
  | 'lost'
  | 'do-not-contact';

export interface Lead {
  id: string;
  email: string;
  domain: string;
  score: number;
  grade: string;
  createdAt: number;
  read?: boolean;
  /** Owner-set lifecycle stage; absent = 'new'. See LeadStage. */
  stage?: LeadStage;
  /** Which magnet captured this lead: 'auditor' | 'tracking-checker' |
   *  'signal-leakage-estimator' | 'quote' | 'pixel-auditor-launch' |
   *  'pixel-auditor-scan' | 'lost-conversions' | 'utm-builder' |
   *  'datalayer-validator' | 'consent-mode-checker' |
   *  'sgtm-cost-estimator' | 'og-preview-generator' | 'image-compressor' |
   *  'robots-sitemap-generator' | 'drive-download-generator' |
   *  'qr-generator'.
   *  Absent on leads captured before source tracking (2026-11-30).
   *  Estimator leads follow the quote precedent: score 0 / grade '—'
   *  (a model is not an assessment), with `domain` carrying the inputs
   *  label. Launch-list leads follow it too: score 0 / grade '—' (no
   *  assessment was made), with `domain` carrying the visitor's site
   *  when they gave one, else the launch-list label. Scan leads
   *  ('pixel-auditor-scan') follow the same precedent — a source read
   *  is never scored — with `domain` carrying the scan label built by
   *  scanLeadLabel() in lib/pixelScan.ts (host · counts · top missing),
   *  which the brief parses back into plain words. Unlike launch-list
   *  leads, scan leads ARE ordinary sendable tool leads: the visitor
   *  scanned their own site and asked for the summary by email. */
  source?: string;
  /** First path the visitor's browser session landed on (e.g.
   *  '/notes/deduplication-explained') — the entry-page attribution
   *  behind the blog analytics' "blog-driven leads" count. Path only,
   *  never a query string. Absent on leads captured before 2026-12-02,
   *  when entry-page recording shipped. */
  entryPage?: string;
  /** Present only on source 'quote' leads: the shape the visitor stated
   *  on the quote form. For those leads `domain` carries the requested
   *  service line's name (the form's honest label for the record). */
  quote?: QuoteFacts;
  /** Owner-set fulfilment marker: the promised report/follow-up was sent.
   *  Never settable by the public create (rules) — owner update only. */
  reportSent?: boolean;
  /** When reportSent was marked (ms epoch; 0/absent = not sent). */
  reportSentAt?: number;
  /** Follow-up email state (Layers 2+3, written only by the console's
   *  relay send): when the last follow-up went, how many ever went, and
   *  the Brevo message id of the most recent one. */
  followUpSentAt?: number;
  followUpCount?: number;
  lastFollowUpMessageId?: string;
}

const LOCAL_KEY = 'syncops_leads';
const ENTRY_PAGE_KEY = 'syncops_entry_page';

/** Record the first path this browser session landed on (entry-page
 *  attribution). Set once per session — later in-app navigation never
 *  overwrites it. Path only: query and hash are never stored. Called
 *  from the app shell on first load; harmless on any route. */
export function recordEntryPage(): void {
  try {
    if (!window.sessionStorage.getItem(ENTRY_PAGE_KEY)) {
      window.sessionStorage.setItem(ENTRY_PAGE_KEY, window.location.pathname);
    }
  } catch {
    /* storage unavailable — attribution simply stays absent */
  }
}

/** The session's entry page, validated before it is trusted into a lead
 *  document: a string starting with '/', at most 200 chars, containing
 *  no whitespace. Anything else reads as undefined (field omitted). */
export function getEntryPage(): string | undefined {
  try {
    const raw = window.sessionStorage.getItem(ENTRY_PAGE_KEY);
    if (!raw) return undefined;
    if (raw.length > 200 || !raw.startsWith('/') || /\s/.test(raw)) return undefined;
    return raw;
  } catch {
    return undefined;
  }
}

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

/** Normalise a stored createdAt to ms epoch: live docs written since
 *  the rules hardening carry a server Timestamp (the create rule binds
 *  createdAt == request.time); older docs and the demo store carry a
 *  plain number. A just-written serverTimestamp can read back null
 *  until the server acknowledges it — "now" is the honest estimate. */
function createdAtMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const maybe = value as { toMillis?: () => number } | null;
  if (maybe && typeof maybe.toMillis === 'function') {
    try {
      return maybe.toMillis();
    } catch {
      /* fall through to now */
    }
  }
  return Date.now();
}

/** Spam layers shared by every public submit (no captcha, no keys, no
 *  new infrastructure). All three are invisible to a bot: a caught
 *  submit shows the normal success appearance and saves/sends nothing.
 *  - tooFastToBeHuman: a submit < 3s after the form first rendered is
 *    a script, not a person — humans read, pick and type first.
 *  - lead throttle: after one successful save, sessionStorage remembers
 *    this browser already sent one for that source; the form then
 *    renders in its done state and offers no second submit. It never
 *    blocks a tool's free functions (PDF download, copy, the tool
 *    itself) — only the submit that saves/sends something. */
export function tooFastToBeHuman(shownAtMs: number, minMs = 3000): boolean {
  return Date.now() - shownAtMs < minMs;
}

export function leadThrottleKey(source: string): string {
  return `lead:${source}`;
}

export function hasLeadThrottle(source: string): boolean {
  try {
    return window.sessionStorage.getItem(leadThrottleKey(source)) === '1';
  } catch {
    return false;
  }
}

export function setLeadThrottle(source: string): void {
  try {
    window.sessionStorage.setItem(leadThrottleKey(source), '1');
  } catch {
    /* storage unavailable — the throttle simply does not persist */
  }
}

/** The done-state note for a form this browser already submitted. */
export const ALREADY_SENT_NOTE =
  'Your details were already sent from this browser — the PDF is yours again any time.';

/** Save a lead from a public capture form (Auditor / Tracking Checker / Quote). Never throws;
 *  resolves true only when the lead was actually persisted. */
/**
 * Saves a lead and resolves with the created document's id (the local
 * demo id in demo mode), or null when the save failed. Callers that show
 * the visitor a reference (the quote flow) use this; everyone else keeps
 * using saveLead's boolean.
 */
export async function saveLeadWithId(input: Omit<Lead, 'id' | 'createdAt'>): Promise<string | null> {
  try {
    // Entry-page attribution: stamped here, in the single funnel every
    // capture point passes through, and only when a valid entry page
    // was recorded — otherwise the field stays absent and the document
    // keeps the exact pre-attribution shape.
    const entryPage = getEntryPage();
    const stamped = {
      ...input,
      ...(entryPage ? { entryPage } : {}),
    };
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { addDoc, collection, serverTimestamp } = await firestoreSdk();
      // The create rule binds createdAt == request.time, so the live
      // write must carry a server timestamp, never a client clock.
      const ref = await addDoc(collection(liveDb, 'leads'), { ...stamped, createdAt: serverTimestamp() });
      await logAudit('leads.capture', `${input.email} · ${input.domain} · score ${input.score}`);
      return ref.id;
    }
    const localId = `lead_${Date.now().toString(36)}`;
    const leads = readJSON<Lead[]>(LOCAL_KEY, []);
    leads.unshift({
      ...stamped,
      createdAt: Date.now(),
      id: localId,
    });
    writeJSON(LOCAL_KEY, leads);
    await logAudit('leads.capture', `${input.email} · ${input.domain} · score ${input.score}`);
    return localId;
  } catch {
    /* lead capture must never break the caller — but the caller must know */
    return null;
  }
}

export async function saveLead(input: Omit<Lead, 'id' | 'createdAt'>): Promise<boolean> {
  return (await saveLeadWithId(input)) !== null;
}

/** All leads, newest first. Owner-only in live mode (rules-enforced). */
export async function listLeads(): Promise<Lead[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, orderBy, query } = await firestoreSdk();
    const q = query(collection(liveDb, 'leads'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((s) => {
      const d = s.data() as Omit<Lead, 'id'>;
      return { ...d, id: s.id, createdAt: createdAtMs(d.createdAt) };
    });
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

/** Set a lead's lifecycle stage (owner-only in live mode, rules-enforced
 *  via the owner update grant — no create-time field, no rules change). */
export async function setLeadStage(leadId: string, stage: LeadStage): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'leads', leadId), { stage });
  } else {
    writeJSON(
      LOCAL_KEY,
      readJSON<Lead[]>(LOCAL_KEY, []).map((l) => (l.id === leadId ? { ...l, stage } : l)),
    );
  }
  await logAudit('leads.stage', `${leadId} → ${stage}`);
}

export async function setLeadReportSent(leadId: string, sent: boolean): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'leads', leadId), {
      reportSent: sent,
      reportSentAt: sent ? Date.now() : 0,
    });
  } else {
    writeJSON(
      LOCAL_KEY,
      readJSON<Lead[]>(LOCAL_KEY, []).map((l) =>
        l.id === leadId ? { ...l, reportSent: sent, reportSentAt: sent ? Date.now() : 0 } : l,
      ),
    );
  }
  await logAudit(sent ? 'leads.reportSent' : 'leads.reportUnsent', leadId);
}

/** Record a relay-sent follow-up on the lead: stamps the time, counts it,
 *  keeps the Brevo message id, and marks the lead read (it has been
 *  answered). Called by the brief only after Brevo confirms the send. */
export async function markLeadFollowUpSent(leadId: string, messageId: string): Promise<void> {
  const now = Date.now();
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, getDoc, updateDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'leads', leadId));
    const prev = snap.exists() ? ((snap.data() as Lead).followUpCount ?? 0) : 0;
    await updateDoc(doc(liveDb, 'leads', leadId), {
      followUpSentAt: now,
      followUpCount: prev + 1,
      lastFollowUpMessageId: messageId,
      read: true,
    });
  } else {
    writeJSON(
      LOCAL_KEY,
      readJSON<Lead[]>(LOCAL_KEY, []).map((l) =>
        l.id === leadId
          ? {
              ...l,
              followUpSentAt: now,
              followUpCount: (l.followUpCount ?? 0) + 1,
              lastFollowUpMessageId: messageId,
              read: true,
            }
          : l,
      ),
    );
  }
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
