import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { SERVICE_LINES } from '../data/services';

export interface ActivityEvent {
  kind: string;
  text: string;
  at: number;
  by: 'client' | 'architect' | 'system';
}

export interface Delivery {
  id: string;
  orderId: string;
  note: string;
  links: string[];
  createdAt: number;
  status: 'pending' | 'accepted' | 'revision';
  responseNote?: string;
  respondedAt?: number;
}

export interface PaymentEntry {
  amount: number;
  method: string;
  note?: string;
  at: number;
  /** Set when this entry was credited by approving a payment claim. */
  claimId?: string;
}

export type VerificationResult = 'verified' | 'issues' | 'not-firing';

/** One recorded test-log check behind the Verification Guarantee: an event
 * the architect actually fired and watched land (or not) in the platform's
 * own test tools. Recorded by the owner in the console; rendered into the
 * Verification Pack PDF the client can re-check row by row. */
export interface VerificationCheck {
  id: string;
  platform: string;
  event: string;
  result: VerificationResult;
  checkedAt: number;
  note?: string;
}

export const VERIFICATION_RESULT_LABELS: Record<VerificationResult, string> = {
  verified: 'Verified',
  issues: 'Firing with issues',
  'not-firing': 'Not firing',
};

export interface Order {
  id: string;
  clientName: string;
  clientEmail: string;
  brandUrl: string;
  packageId: string;
  packageName: string;
  /** Service line id (written at order creation; older orders may lack it —
   *  stagesForOrder falls back to deriving the line from the package). */
  serviceLine?: string;
  status: string;
  stageIndex: number;
  adSpend: number;
  createdAt: number;
  deadlineAt: number;
  ref?: string;
  activity?: ActivityEvent[];
  /** Agreed package price when recorded explicitly (owner-created orders). */
  price?: number;
  /** Payment ledger — amounts the studio has recorded as received. */
  payments?: PaymentEntry[];
  cancelReason?: string;
  /** Access checklist state: item id -> done. Written by the client. */
  checklist?: Record<string, boolean>;
  /** Recorded test-log verification rows (owner-written, console only). */
  verification?: VerificationCheck[];
}

function parsePayments(raw: unknown): PaymentEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PaymentEntry[] = [];
  for (const e of raw) {
    if (e && typeof e === 'object') {
      const r = e as Record<string, unknown>;
      out.push({
        amount: Number(r.amount ?? 0),
        method: String(r.method ?? 'other'),
        note: typeof r.note === 'string' ? r.note : undefined,
        at: Number(r.at ?? 0),
      });
    }
  }
  return out.length ? out : undefined;
}

function parseVerification(raw: unknown): VerificationCheck[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: VerificationCheck[] = [];
  for (const e of raw) {
    if (e && typeof e === 'object') {
      const r = e as Record<string, unknown>;
      out.push({
        id: String(r.id ?? ''),
        platform: String(r.platform ?? ''),
        event: String(r.event ?? ''),
        result:
          r.result === 'issues' || r.result === 'not-firing'
            ? r.result
            : ('verified' as VerificationResult),
        checkedAt: Number(r.checkedAt ?? 0),
        note: typeof r.note === 'string' ? r.note : undefined,
      });
    }
  }
  return out.length ? out : undefined;
}

export function paidTotal(o: { payments?: PaymentEntry[] }): number {
  return (o.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
}

/** Append an event to an order's activity timeline (capped, oldest first). */
export function appendActivity(
  order: { activity?: ActivityEvent[] },
  kind: string,
  text: string,
  by: ActivityEvent['by'],
): ActivityEvent[] {
  return [...(order.activity ?? []), { kind, text, at: Date.now(), by }].slice(-80);
}

function parseActivity(raw: unknown): ActivityEvent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ActivityEvent[] = [];
  for (const e of raw) {
    if (e && typeof e === 'object') {
      const r = e as Record<string, unknown>;
      out.push({
        kind: String(r.kind ?? 'note'),
        text: String(r.text ?? ''),
        at: Number(r.at ?? 0),
        by: r.by === 'client' || r.by === 'architect' ? r.by : 'system',
      });
    }
  }
  return out.length ? out : undefined;
}

const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function refDate(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/** Friendly client-facing order reference, e.g. SO-20261126-K7QX. */
export function makeOrderRef(createdAt: number): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += REF_ALPHABET[Math.floor(Math.random() * REF_ALPHABET.length)];
  return `SO-${refDate(new Date(createdAt))}-${code}`;
}

/** The reference a client quotes: the stored one, or a stable derivation for older orders. */
export function orderRef(o: { id: string; createdAt: number; ref?: string }): string {
  if (o.ref) return o.ref;
  return `SO-${refDate(new Date(o.createdAt))}-${o.id.slice(-4).toUpperCase()}`;
}

export interface OrderMessage {
  id: string;
  orderId: string;
  sender: 'client' | 'architect';
  body: string;
  createdAt: number;
}

export interface RevisionRequest {
  id: string;
  orderId: string;
  type: 'addition' | 'change' | 'revision';
  details: string;
  createdAt: number;
  status: 'pending' | 'approved' | 'declined';
}

export interface StageInfo {
  title: string;
  desc: string;
}

/** The CAPI line's stages — also the fallback set for any order whose
 *  line cannot be determined. */
export const STAGES: StageInfo[] = [
  {
    title: 'Written Scoping',
    desc: 'Scoping exchange opened in writing; full tracking audit locked to your store.',
  },
  {
    title: 'Architecture Design',
    desc: 'First-party proxy, event map and CAPI schema engineered for your stack.',
  },
  {
    title: 'Server Provisioning',
    desc: 'Cloud container, server GTM and DNS cutover deployed.',
  },
  {
    title: 'Event QA & Deduplication',
    desc: 'SHA-256 test logs, EMQ scoring and dedup verification pass.',
  },
  {
    title: 'Handover & SLA Active',
    desc: 'Credentials vault delivered; 99.99% SLA clock starts.',
  },
];

/** Milestone stages per service line — every set has five stages so a
 *  stored stageIndex means the same depth of progress on every line.
 *  Written in each line's own vocabulary: a Deep Test client should never
 *  watch a "Server Provisioning" stage, and an app client should never be
 *  asked for a store URL's worth of tracking stages. */
export const STAGES_BY_LINE: Record<string, StageInfo[]> = {
  capi: STAGES,
  analytics: [
    {
      title: 'Written Scoping',
      desc: 'Scoping exchange opened in writing; the platforms, properties and events to be measured are locked to your funnel.',
    },
    {
      title: 'Tag & Pixel Setup',
      desc: 'GTM container structured and every pixel placed — Meta, GA4 and your ad platforms, wired in funnel order.',
    },
    {
      title: 'Consent & Event Wiring',
      desc: 'Consent Mode wired to your banner, and every standard and custom event mapped and named consistently.',
    },
    {
      title: 'Event QA & Verification',
      desc: 'Every event fired in test mode and checked in each platform\u2019s own test tools before we call it done.',
    },
    {
      title: 'Handover & Support',
      desc: 'Container exports, event map and handover doc delivered; your support window starts.',
    },
  ],
  appdev: [
    {
      title: 'Written Scoping',
      desc: 'Scope, screens and the definition of done agreed in writing — fixed price, no open ends.',
    },
    {
      title: 'Design & Architecture',
      desc: 'User flows, data model and the build plan mapped before code starts.',
    },
    {
      title: 'Build',
      desc: 'Your app built in working increments — real software you can click, not mock-ups.',
    },
    {
      title: 'QA & Launch',
      desc: 'Full QA pass, deployment and launch support; your app live on your own accounts.',
    },
    {
      title: 'Handover & Fix Window',
      desc: 'Code, docs and credentials handed over — you own 100% of it; the post-launch fix window starts.',
    },
  ],
  'chatgpt-ads': [
    {
      title: 'Written Scoping',
      desc: 'Your ChatGPT Ads account, markets and conversion events agreed in writing.',
    },
    {
      title: 'Pixel & Events Setup',
      desc: 'Measurement Pixel placed via GTM and your standard events mapped to the funnel.',
    },
    {
      title: 'Conversions API & Dedup',
      desc: 'Server-side Conversions API wired and deduplicated against the pixel on one shared event_id.',
    },
    {
      title: 'Verification',
      desc: 'Events proven in test mode and on real transactions — duplicates counted once, matches checked.',
    },
    {
      title: 'Handover & Signal Health',
      desc: 'Event map and QA evidence delivered; reporting and signal-health monitoring begin.',
    },
  ],
  'deep-test': [
    {
      title: 'Test Scoping',
      desc: 'Your app, test accounts and the flows that matter most are agreed in writing before testing starts.',
    },
    {
      title: 'Full Walk & Probes',
      desc: 'Every screen walked, every flow clicked; security probes run as a stranger and as a signed-in user.',
    },
    {
      title: 'Findings Verified',
      desc: 'Every issue reproduced and evidence-backed — no guesses, no padding — and ranked by danger.',
    },
    {
      title: 'Report Delivered',
      desc: 'Your plain-words report lands: what we found, why it matters, and the fix for each finding.',
    },
    {
      title: 'Clarification Round',
      desc: 'One written clarification round on the report — questions answered in plain words.',
    },
  ],
  assurance: [
    {
      title: 'Onboarding Check',
      desc: 'Your current setup is re-tested end to end, so the first month starts from a verified baseline.',
    },
    {
      title: 'Monthly Re-test',
      desc: 'Every live event re-tested in each platform\u2019s own test tools, every month.',
    },
    {
      title: 'Drift Report',
      desc: 'Anything broken or drifted is flagged in your portal in plain words, with the impact.',
    },
    {
      title: 'Small Repairs',
      desc: 'Small tag and pixel repairs made inside the service — no new project needed.',
    },
    {
      title: 'Monthly Proof Note',
      desc: 'A one-page note in your portal: what was checked, what was found, what was fixed.',
    },
  ],
};

/** The service line a package belongs to, from the published book. */
export function lineIdForPackageId(packageId: string | undefined): string | undefined {
  if (!packageId) return undefined;
  return SERVICE_LINES.find((l) => l.packages.some((p) => p.id === packageId))?.id;
}

/** Stages for a service line id — CAPI set for anything unknown. */
export function stagesForLine(lineId: string | undefined): StageInfo[] {
  return (lineId && STAGES_BY_LINE[lineId]) || STAGES;
}

/** Stages for an order: its stored line wins; older orders without one
 *  derive the line from their package; anything else gets the CAPI set. */
export function stagesForOrder(order: {
  serviceLine?: string;
  packageId?: string;
}): StageInfo[] {
  return stagesForLine(order.serviceLine ?? lineIdForPackageId(order.packageId));
}

/**
 * Delivery window per package, in days from order placement. Every number
 * is derived ONLY from a promise the published book or the FAQ itself
 * states — cited per entry. Packages whose copy states no delivery
 * promise use the 14-day default and are marked as such.
 */
export const DELIVERY_DAYS: Record<string, number> = {
  // FAQ timing answer: "typically ships in 7–10 days from the scoping
  // sign-off" — the outer bound, so the portal never promises day 7.
  'single-capi-node': 10,
  // FAQ timing answer: "Omnichannel stacks run 2–3 weeks" — outer bound.
  'omnichannel-stack': 21,
  // FAQ timing answer: "Enterprise deployments are scoped individually" —
  // 30 is a labelled placeholder estimate until scoping sets the real date.
  'enterprise-cloud-run': 30,
  // Book states no delivery promise (only a 7-day post-handover support
  // window) — 14-day default.
  'pixel-foundation': 14,
  // Book states no delivery promise — 14-day default.
  'full-funnel-tracking': 14,
  // Book states no delivery promise — 14-day default.
  'measurement-partner': 14,
  // Book: "Scoped MVP delivered in 2 weeks."
  'mvp-sprint': 14,
  // Book: "Full product build, 4–6 weeks" — outer bound.
  'product-build': 42,
  // Ongoing partnership; book states no delivery promise — 14-day default.
  'studio-partner': 14,
  // Book states no delivery promise — 14-day default.
  'chatgpt-ads-addon': 14,
  // Book states no delivery promise — 14-day default.
  'chatgpt-ads-setup': 14,
  // Book states no delivery promise (its 30 days are post-setup signal
  // monitoring, not delivery) — 14-day default.
  'chatgpt-ads-partner': 14,
  // Book: "Report within 48 hours."
  'deep-test-essentials': 2,
  // Book: "Report within 4 business days" — 4 business days span at most
  // 6 calendar days, and the deadline is a calendar timestamp.
  'deep-test-full': 6,
  // Inherits Full Deep Test's report timing ("Everything in Full Deep Test").
  'deep-test-verify': 6,
  // Monthly service; book states no first-delivery promise — 14-day default.
  'assurance-monthly': 14,
};

export const DEFAULT_DELIVERY_DAYS = 14;

/** Delivery window (days) for a package id — 14 when the book is silent. */
export function deliveryDaysForPackage(packageId: string | undefined): number {
  if (!packageId) return DEFAULT_DELIVERY_DAYS;
  return DELIVERY_DAYS[packageId] ?? DEFAULT_DELIVERY_DAYS;
}

const DAY = 86_400_000;
const NOW = Date.now();

export const DEMO_ORDER: Order = {
  id: 'demo-8f3a2c',
  clientName: 'Demo Client',
  clientEmail: 'demo@syncops.studio',
  brandUrl: 'demo-brand.com',
  packageId: 'omnichannel-stack',
  packageName: 'Omnichannel CAPI Setup',
  status: 'In Progress',
  stageIndex: 2,
  adSpend: 120_000,
  createdAt: NOW - 10 * DAY,
  deadlineAt: NOW + 9 * DAY,
};

export const DEMO_MESSAGES: OrderMessage[] = [
  {
    id: 'dm-1',
    orderId: 'demo-8f3a2c',
    sender: 'architect',
    body: 'Kickoff complete — DNS propagation verified for sgtm.demo-brand.com. Provisioning your server container now; expect the container export in your Vault within 48 hours.',
    createdAt: NOW - 2 * DAY,
  },
  {
    id: 'dm-2',
    orderId: 'demo-8f3a2c',
    sender: 'client',
    body: 'Great news. Quick question — will our TikTok events keep working during the cutover?',
    createdAt: NOW - 2 * DAY + 2 * 3_600_000,
  },
  {
    id: 'dm-3',
    orderId: 'demo-8f3a2c',
    sender: 'architect',
    body: 'Yes — browser and server events run in parallel with deduplication IDs during cutover, so there is zero tracking downtime. TikTok Events API is already queuing events from your test traffic.',
    createdAt: NOW - 2 * DAY + 3 * 3_600_000,
  },
  {
    id: 'dm-4',
    orderId: 'demo-8f3a2c',
    sender: 'client',
    body: 'Perfect. Launch target is still the 25th, right?',
    createdAt: NOW - 8 * 3_600_000,
  },
  {
    id: 'dm-5',
    orderId: 'demo-8f3a2c',
    sender: 'architect',
    body: 'Confirmed. Server Provisioning wraps tomorrow, then we move into Event QA & Deduplication. A SHA-256 test log will land in your Vault tonight for review.',
    createdAt: NOW - 7 * 3_600_000,
  },
];

export const DEMO_DELIVERIES: Delivery[] = [
  {
    id: 'dd-1',
    orderId: 'demo-8f3a2c',
    note: 'Server container export + DNS cutover pack for review. The SHA-256 event test log is inside the container export under /qa.',
    links: ['https://example.com/syncops/demo-container-export.json'],
    createdAt: NOW - 1 * DAY,
    status: 'pending',
  },
];

/* ---------------- demo localStorage helpers ---------------- */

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
    /* storage unavailable — in-memory session only */
  }
}

function randomId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------------- orders ---------------- */

export async function getOrder(id: string): Promise<Order | null> {
  const liveDb = await getDb();
  if (isDemoMode || !liveDb) {
    const overrides = readJSON<Order[]>('syncops_orders', []);
    const found = overrides.find((o) => o.id === id);
    if (found) return found;
    if (id.startsWith('demo')) return { ...DEMO_ORDER };
    return null;
  }
  const { doc, getDoc } = await firestoreSdk();
  const snap = await getDoc(doc(liveDb, 'orders', id));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    id: snap.id,
    clientName: String(d.clientName ?? ''),
    clientEmail: String(d.clientEmail ?? ''),
    brandUrl: String(d.brandUrl ?? ''),
    packageId: String(d.packageId ?? ''),
    packageName: String(d.packageName ?? ''),
    serviceLine: typeof d.serviceLine === 'string' ? d.serviceLine : undefined,
    status: String(d.status ?? 'In Progress'),
    stageIndex: Number(d.stageIndex ?? 0),
    adSpend: Number(d.adSpend ?? 0),
    createdAt: Number(d.createdAt ?? Date.now()),
    deadlineAt: Number(d.deadlineAt ?? Date.now()),
    ref: typeof d.ref === 'string' ? d.ref : undefined,
    activity: parseActivity(d.activity),
    price: typeof d.price === 'number' ? d.price : undefined,
    payments: parsePayments(d.payments),
    cancelReason: typeof d.cancelReason === 'string' ? d.cancelReason : undefined,
    checklist:
      d.checklist && typeof d.checklist === 'object'
        ? (d.checklist as Record<string, boolean>)
        : undefined,
    verification: parseVerification(d.verification),
  };
}

/** Orders belonging to one client email, newest first. Powers /client/dashboard. */
export async function listMyOrders(email: string): Promise<Order[]> {
  const target = email.trim().toLowerCase();
  if (!target) return [];
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, query, where } = await firestoreSdk();
    const q = query(collection(liveDb, 'orders'), where('clientEmail', '==', target));
    const snap = await getDocs(q);
    return snap.docs
      .map((s) => mapOrder(s.id, s.data()))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  const overrides = readJSON<Order[]>('syncops_orders', []);
  const mine = overrides.filter((o) => o.clientEmail.toLowerCase() === target);
  if (target === DEMO_ORDER.clientEmail && !mine.some((o) => o.id === DEMO_ORDER.id)) {
    mine.push({ ...DEMO_ORDER });
  }
  return mine.sort((a, b) => b.createdAt - a.createdAt);
}

/* ---------------- messages ---------------- */

function mapMessage(orderId: string, id: string, d: Record<string, unknown>): OrderMessage {
  return {
    id,
    orderId,
    sender: d.sender === 'architect' ? 'architect' : 'client',
    body: String(d.body ?? ''),
    createdAt: Number(d.createdAt ?? Date.now()),
  };
}

export function subscribeMessages(
  orderId: string,
  cb: (msgs: OrderMessage[]) => void,
  onError?: () => void,
): () => void {
  if (!isDemoMode) {
    let unsub: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      try {
        const liveDb = await getDb();
        if (!liveDb || cancelled) return;
        const { collection, onSnapshot, orderBy, query } = await firestoreSdk();
        const q = query(collection(liveDb, 'orders', orderId, 'messages'), orderBy('createdAt', 'asc'));
        unsub = onSnapshot(
          q,
          (snap) => cb(snap.docs.map((m) => mapMessage(orderId, m.id, m.data()))),
          (err) => {
            // Never render a failed subscription as "no messages yet" (A9/E-X3).
            console.error('Message subscription failed', err);
            cb([]);
            onError?.();
          },
        );
      } catch (err) {
        console.error('Message subscription failed', err);
        cb([]);
        onError?.();
      }
    })();
    return () => {
      cancelled = true;
      unsub?.();
    };
  }

  const key = `syncops_msgs_${orderId}`;
  let msgs = readJSON<OrderMessage[]>(key, []);
  if (msgs.length === 0) {
    msgs = DEMO_MESSAGES.filter((m) => m.orderId === orderId || orderId.startsWith('demo'));
    writeJSON(key, msgs);
  }
  cb([...msgs]);

  const timer = setInterval(() => {
    const next = readJSON<OrderMessage[]>(key, msgs);
    if (JSON.stringify(next) !== JSON.stringify(msgs)) {
      msgs = next;
      cb([...msgs]);
    }
  }, 2000);
  return () => clearInterval(timer);
}

export async function sendMessage(
  orderId: string,
  sender: 'client' | 'architect',
  body: string,
): Promise<void> {
  const text = body.trim();
  if (!text) throw new Error('Message cannot be empty.');
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { addDoc, collection } = await firestoreSdk();
    await addDoc(collection(liveDb, 'orders', orderId, 'messages'), {
      orderId,
      sender,
      body: text,
      createdAt: Date.now(),
    });
    return;
  }
  const key = `syncops_msgs_${orderId}`;
  const msgs = readJSON<OrderMessage[]>(key, []);
  msgs.push({
    id: randomId('m'),
    orderId,
    sender,
    body: text,
    createdAt: Date.now(),
  });
  writeJSON(key, msgs);
}

/* ---------------- revisions ---------------- */

function mapRevision(orderId: string, id: string, d: Record<string, unknown>): RevisionRequest {
  const type = d.type === 'addition' || d.type === 'change' ? d.type : 'revision';
  const status = d.status === 'approved' || d.status === 'declined' ? d.status : 'pending';
  return {
    id,
    orderId,
    type,
    details: String(d.details ?? ''),
    createdAt: Number(d.createdAt ?? Date.now()),
    status,
  };
}

export async function listRevisions(orderId: string): Promise<RevisionRequest[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, orderBy, query } = await firestoreSdk();
    const q = query(collection(liveDb, 'orders', orderId, 'revisions'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((r) => mapRevision(orderId, r.id, r.data()));
  }
  const revs = readJSON<RevisionRequest[]>(`syncops_revs_${orderId}`, []);
  return [...revs].sort((a, b) => b.createdAt - a.createdAt);
}

export async function createRevision(
  orderId: string,
  type: 'addition' | 'change' | 'revision',
  details: string,
): Promise<void> {
  const text = details.trim();
  if (text.length < 12) throw new Error('Please describe the request in at least 12 characters.');
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { addDoc, collection } = await firestoreSdk();
    await addDoc(collection(liveDb, 'orders', orderId, 'revisions'), {
      type,
      details: text,
      createdAt: Date.now(),
      status: 'pending',
    });
    return;
  }
  const key = `syncops_revs_${orderId}`;
  const revs = readJSON<RevisionRequest[]>(key, []);
  revs.push({
    id: randomId('rev'),
    orderId,
    type,
    details: text,
    createdAt: Date.now(),
    status: 'pending',
  });
  writeJSON(key, revs);
}

/* ---------------- revision decisions (owner) ---------------- */

/**
 * Owner decision on a scope revision request (Deep Review #2, B-02/F-2 —
 * the second chair: clients could file these and the queue announced them,
 * but nothing existed to answer them).
 */
export async function decideRevision(
  order: Order,
  revision: RevisionRequest,
  decision: 'approved' | 'declined',
): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'orders', order.id, 'revisions', revision.id), {
      status: decision,
      decidedAt: Date.now(),
    });
  } else {
    const key = `syncops_revs_${order.id}`;
    writeJSON(
      key,
      readJSON<RevisionRequest[]>(key, []).map((r) =>
        r.id === revision.id ? { ...r, status: decision } : r,
      ),
    );
  }
  const activity = appendActivity(
    order,
    'revision',
    `Scope request ${decision}: ${revision.details.slice(0, 140)}`,
    'architect',
  );
  await updateOrder(order.id, { activity });
}

/* ---------------- deliveries ---------------- */

function mapDelivery(orderId: string, id: string, d: Record<string, unknown>): Delivery {
  const status = d.status === 'accepted' || d.status === 'revision' ? d.status : 'pending';
  return {
    id,
    orderId,
    note: String(d.note ?? ''),
    links: Array.isArray(d.links) ? d.links.map((l) => String(l)) : [],
    createdAt: Number(d.createdAt ?? Date.now()),
    status,
    responseNote: typeof d.responseNote === 'string' ? d.responseNote : undefined,
    respondedAt: typeof d.respondedAt === 'number' ? d.respondedAt : undefined,
  };
}

export async function listDeliveries(orderId: string): Promise<Delivery[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, orderBy, query } = await firestoreSdk();
    const q = query(collection(liveDb, 'orders', orderId, 'deliveries'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDelivery(orderId, d.id, d.data()));
  }
  const key = `syncops_delivs_${orderId}`;
  let items = readJSON<Delivery[]>(key, []);
  if (items.length === 0 && orderId.startsWith('demo')) {
    items = DEMO_DELIVERIES.filter((d) => d.orderId === orderId || orderId.startsWith('demo'));
    writeJSON(key, items);
  }
  return [...items].sort((a, b) => b.createdAt - a.createdAt);
}

/** Architect submits a delivery: a note plus deliverable links. */
export async function createDelivery(
  orderId: string,
  note: string,
  links: string[],
): Promise<void> {
  const text = note.trim();
  if (text.length < 4) throw new Error('Add a short delivery note (what is included, what to check).');
  const cleanLinks = links.map((l) => l.trim()).filter(Boolean);
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { addDoc, collection } = await firestoreSdk();
    await addDoc(collection(liveDb, 'orders', orderId, 'deliveries'), {
      note: text,
      links: cleanLinks,
      createdAt: Date.now(),
      status: 'pending',
    });
    return;
  }
  const key = `syncops_delivs_${orderId}`;
  const items = readJSON<Delivery[]>(key, []);
  items.push({
    id: randomId('del'),
    orderId,
    note: text,
    links: cleanLinks,
    createdAt: Date.now(),
    status: 'pending',
  });
  writeJSON(key, items);
}

/**
 * Client responds to a delivery. Accepting completes the order; asking for a
 * revision returns it to active. Both write the timeline event and the new
 * order status in the same step (the rules allow the owning client exactly
 * these two fields).
 */
export async function respondDelivery(
  order: Order,
  delivery: Delivery,
  accept: boolean,
  responseNote: string,
): Promise<{ status: string; activity: ActivityEvent[] }> {
  const note = responseNote.trim();
  if (!accept && note.length < 4) {
    throw new Error('Tell the studio what needs to change (a few words is enough).');
  }
  const status = accept ? 'completed' : 'active';
  const activity = appendActivity(
    order,
    accept ? 'delivery_accepted' : 'delivery_revision',
    accept ? 'Client accepted the delivery — order completed.' : `Client requested a revision: ${note}`,
    'client',
  );
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'orders', order.id, 'deliveries', delivery.id), {
      status: accept ? 'accepted' : 'revision',
      responseNote: note,
      respondedAt: Date.now(),
    });
    await updateDoc(doc(liveDb, 'orders', order.id), { status, activity });
    return { status, activity };
  }
  const key = `syncops_delivs_${order.id}`;
  const items = readJSON<Delivery[]>(key, []).map((d) =>
    d.id === delivery.id
      ? { ...d, status: (accept ? 'accepted' : 'revision') as Delivery['status'], responseNote: note, respondedAt: Date.now() }
      : d,
  );
  writeJSON(key, items);
  await updateOrder(order.id, { status, activity });
  return { status, activity };
}

/* ---------------- intake / requirements form ---------------- */

export interface IntakeForm {
  storePlatform: string;
  adAccountIds: string;
  goals: string;
  assetsNote: string;
  anythingElse: string;
  updatedAt: number;
}

export async function getIntakeForm(orderId: string): Promise<IntakeForm | null> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, getDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'orders', orderId, 'intake', 'form'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      storePlatform: String(d.storePlatform ?? ''),
      adAccountIds: String(d.adAccountIds ?? ''),
      goals: String(d.goals ?? ''),
      assetsNote: String(d.assetsNote ?? ''),
      anythingElse: String(d.anythingElse ?? ''),
      updatedAt: Number(d.updatedAt ?? 0),
    };
  }
  try {
    const raw = localStorage.getItem(`syncops_intake_${orderId}`);
    return raw ? (JSON.parse(raw) as IntakeForm) : null;
  } catch {
    return null;
  }
}

export async function saveIntakeForm(
  orderId: string,
  form: Omit<IntakeForm, 'updatedAt'>,
): Promise<void> {
  const payload: IntakeForm = { ...form, updatedAt: Date.now() };
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(doc(liveDb, 'orders', orderId, 'intake', 'form'), payload);
    return;
  }
  try {
    localStorage.setItem(`syncops_intake_${orderId}`, JSON.stringify(payload));
  } catch {
    /* storage unavailable */
  }
}

/* ---------------- signals & attention ---------------- */

export interface OrderSignals {
  pendingDeliveries: number;
  oldestPendingDeliveryAt: number | null;
  pendingRevisions: number;
  pendingClaims: number;
  oldestPendingClaimAt: number | null;
  oldestPendingRevisionAt: number | null;
  latestMessage: OrderMessage | null;
  /** The most recent message is from the client — they are waiting on a reply. */
  clientWaiting: boolean;
}

/** Light per-order rollup powering the client hub and the console attention queue. */
export async function getOrderSignals(orderId: string): Promise<OrderSignals> {
  const deliveries = await listDeliveries(orderId);
  const revisions = await listRevisions(orderId);
  const pending = deliveries.filter((d) => d.status === 'pending');
  let latest: OrderMessage | null = null;
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, limit, orderBy, query } = await firestoreSdk();
    const q = query(
      collection(liveDb, 'orders', orderId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(1),
    );
    const snap = await getDocs(q);
    if (!snap.empty) latest = mapMessage(orderId, snap.docs[0].id, snap.docs[0].data());
  } else {
    const msgs = readJSON<OrderMessage[]>(`syncops_msgs_${orderId}`, []);
    const seed = msgs.length === 0 && orderId.startsWith('demo') ? DEMO_MESSAGES : msgs;
    latest = seed.length ? seed.reduce((a, b) => (b.createdAt > a.createdAt ? b : a)) : null;
  }
  const { listClaims } = await import('./payments');
  const claims = await listClaims(orderId).catch(
    () => [] as { status: string; createdAt: number }[],
  );
  return {
    pendingDeliveries: pending.length,
    oldestPendingDeliveryAt: pending.length
      ? Math.min(...pending.map((d) => d.createdAt))
      : null,
    pendingRevisions: revisions.filter((r) => r.status === 'pending').length,
    pendingClaims: claims.filter((c) => c.status === 'pending').length,
    oldestPendingClaimAt: (() => {
      const pending = claims.filter((c) => c.status === 'pending');
      return pending.length ? Math.min(...pending.map((c) => c.createdAt)) : null;
    })(),
    oldestPendingRevisionAt: (() => {
      const pending = revisions.filter((r) => r.status === 'pending');
      return pending.length ? Math.min(...pending.map((r) => r.createdAt)) : null;
    })(),
    latestMessage: latest,
    clientWaiting: latest?.sender === 'client',
  };
}

export interface AttentionItem {
  kind: 'claim' | 'revision' | 'client_waiting' | 'intake' | 'deadline' | 'delivery_stale';
  order: Order;
  text: string;
  at: number;
}

const ATTENTION_PRIORITY: Record<AttentionItem['kind'], number> = {
  claim: 0,
  revision: 1,
  client_waiting: 2,
  intake: 3,
  deadline: 4,
  delivery_stale: 5,
};

/** Everything that needs the studio's hand today, across every live order. */
export async function listAttention(): Promise<AttentionItem[]> {
  const orders = (await listOrders()).filter(
    (o) => o.status !== 'archived' && o.status !== 'completed',
  );
  const now = Date.now();
  const items: AttentionItem[] = [];
  await Promise.all(
    orders.map(async (o) => {
      const sig = await getOrderSignals(o.id);
      if (sig.pendingClaims > 0) {
        items.push({
          kind: 'claim',
          order: o,
          text: 'Payment claim waiting — verify it to credit the ledger',
          at: sig.oldestPendingClaimAt ?? o.createdAt,
        });
      }
      if (sig.pendingRevisions > 0) {
        items.push({
          kind: 'revision',
          order: o,
          text: `${sig.pendingRevisions} revision request${sig.pendingRevisions > 1 ? 's' : ''} awaiting your answer`,
          at: sig.oldestPendingRevisionAt ?? o.createdAt,
        });
      }
      if (sig.clientWaiting && sig.latestMessage) {
        items.push({
          kind: 'client_waiting',
          order: o,
          text: 'Client messaged — awaiting your reply',
          at: sig.latestMessage.createdAt,
        });
      }
      if (o.status === 'intake') {
        items.push({
          kind: 'intake',
          order: o,
          text: 'New order awaiting your review',
          at: o.createdAt,
        });
      }
      if (o.deadlineAt - now < 48 * 3_600_000) {
        items.push({
          kind: 'deadline',
          order: o,
          text:
            o.deadlineAt < now
              ? `Deadline passed ${new Date(o.deadlineAt).toLocaleDateString()}`
              : `Deadline ${new Date(o.deadlineAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
          at: o.deadlineAt,
        });
      }
      if (
        sig.oldestPendingDeliveryAt !== null &&
        now - sig.oldestPendingDeliveryAt > 2 * 86_400_000
      ) {
        items.push({
          kind: 'delivery_stale',
          order: o,
          text: 'Delivery sent 2+ days ago — client has not responded',
          at: sig.oldestPendingDeliveryAt,
        });
      }
    }),
  );
  return items.sort(
    (a, b) => ATTENTION_PRIORITY[a.kind] - ATTENTION_PRIORITY[b.kind] || b.at - a.at,
  );
}

/* ---------------- admin: order management ---------------- */

function mapOrder(id: string, d: Record<string, unknown>): Order {
  return {
    id,
    clientName: String(d.clientName ?? ''),
    clientEmail: String(d.clientEmail ?? ''),
    brandUrl: String(d.brandUrl ?? ''),
    packageId: String(d.packageId ?? ''),
    packageName: String(d.packageName ?? ''),
    serviceLine: typeof d.serviceLine === 'string' ? d.serviceLine : undefined,
    status: String(d.status ?? 'In Progress'),
    stageIndex: Number(d.stageIndex ?? 0),
    adSpend: Number(d.adSpend ?? 0),
    createdAt: Number(d.createdAt ?? Date.now()),
    deadlineAt: Number(d.deadlineAt ?? Date.now()),
    ref: typeof d.ref === 'string' ? d.ref : undefined,
    activity: parseActivity(d.activity),
    price: typeof d.price === 'number' ? d.price : undefined,
    payments: parsePayments(d.payments),
    cancelReason: typeof d.cancelReason === 'string' ? d.cancelReason : undefined,
    checklist:
      d.checklist && typeof d.checklist === 'object'
        ? (d.checklist as Record<string, boolean>)
        : undefined,
    verification: parseVerification(d.verification),
  };
}

/** All orders, newest first. Demo mode seeds the demo order when storage is empty. */
export async function listOrders(): Promise<Order[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, orderBy, query } = await firestoreSdk();
    const q = query(collection(liveDb, 'orders'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);
    return snap.docs.map((s) => mapOrder(s.id, s.data()));
  }
  const overrides = readJSON<Order[]>('syncops_orders', []);
  const merged = overrides.some((o) => o.id === DEMO_ORDER.id)
    ? overrides
    : [{ ...DEMO_ORDER }, ...overrides];
  return [...merged].sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateOrder(orderId: string, patch: Partial<Order>): Promise<void> {
  const { id: _id, ...clean } = patch;
  void _id;
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'orders', orderId), clean);
    return;
  }
  const overrides = readJSON<Order[]>('syncops_orders', []);
  const idx = overrides.findIndex((o) => o.id === orderId);
  if (idx >= 0) {
    overrides[idx] = { ...overrides[idx], ...clean } as Order;
  } else if (orderId === DEMO_ORDER.id) {
    overrides.push({ ...DEMO_ORDER, ...clean } as Order);
  } else {
    throw new Error('Order not found.');
  }
  writeJSON('syncops_orders', overrides);
}

export interface NewOrderInput {
  clientName: string;
  clientEmail: string;
  brandUrl: string;
  packageId: string;
  packageName: string;
  price: number;
}

/** Studio-created order (for clients who arrive via Fiverr, WhatsApp, email…). */
export async function createOrderByOwner(input: NewOrderInput): Promise<string> {
  const now = Date.now();
  const payload = {
    clientName: input.clientName.trim(),
    clientEmail: input.clientEmail.trim().toLowerCase(),
    brandUrl: input.brandUrl.trim(),
    packageId: input.packageId,
    packageName: input.packageName,
    price: input.price,
    ref: makeOrderRef(now),
    status: 'intake',
    stageIndex: 0,
    adSpend: 0,
    createdAt: now,
    deadlineAt: now + 14 * 86_400_000,
    activity: [
      {
        kind: 'created',
        text: `Order created by the studio — ${input.packageName}.`,
        at: now,
        by: 'architect' as const,
      },
    ],
  };
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { addDoc, collection } = await firestoreSdk();
    const ref = await addDoc(collection(liveDb, 'orders'), payload);
    return ref.id;
  }
  const id = `demo-${now.toString(36)}`;
  const overrides = readJSON<Order[]>('syncops_orders', []);
  overrides.push({ id, ...payload } as Order);
  writeJSON('syncops_orders', overrides);
  return id;
}

export async function deleteOrder(orderId: string): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, deleteDoc, doc, getDocs, writeBatch } = await firestoreSdk();
    // Cascading delete (B-10/F-9): the subcollections and the review hold
    // client PII (chat, TrxIDs, files, intake answers) — deleting only the
    // top document orphaned all of it in the database.
    const subs = ['messages', 'revisions', 'deliveries', 'files', 'claims', 'intake'];
    for (const sub of subs) {
      const snap = await getDocs(collection(liveDb, 'orders', orderId, sub));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(liveDb);
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(liveDb, 'reviews', orderId)).catch(() => undefined);
    await deleteDoc(doc(liveDb, 'orders', orderId));
    return;
  }
  const overrides = readJSON<Order[]>('syncops_orders', []).filter((o) => o.id !== orderId);
  writeJSON('syncops_orders', overrides);
}
