import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';
import { listAttention, listOrders, orderRef } from './portal';
import { listLeads, markLeadRead } from './leads';
import type { ServiceLine } from '../data/services';
import { displayPrice } from '../data/services';

// The Proactive Brief (Studio Assistant, Phase 2) — the owner's words for
// it: "Ai will suggest all automatically what need to do. And also it will
// look after full app with all roles that need."
//
// On every console open, five deterministic watchers review the operation
// since the owner's last visit (a watermark stored in the owner-only
// platformConfig/assistantState doc) and prepare a brief: what was found,
// the records it was read from (provenance), why it matters, and the work
// already prepared (a draft written, a change staged). The watchers are
// arithmetic, not AI — Gemini is never required for the brief to appear.
//
// EXECUTION LAW: preparing is automatic; COMMITTING is not. An item's
// Approve runs only its whitelisted action (see executeBriefItem) and is
// written to the audit log. Dismissals are remembered by fingerprint —
// the same state never nags twice; a changed state may raise it again.
// Money is only ever flagged, never moved.
//
// HONEST FRAMING: this is a review on console open, not 24/7 monitoring —
// there is no always-on server on the Spark plan, and the UI says
// "reviewed since your last visit", never more.

export type BriefWatcher = 'operations' | 'money' | 'qa' | 'security' | 'content';

export type BriefAction =
  | { kind: 'markLeadRead'; leadId: string }
  | { kind: 'openTab'; tab: string }
  | { kind: 'acknowledge' };

export interface BriefItem {
  /** Stable per entity — dismissals key on this. */
  id: string;
  /** The state the item was raised from; a dismissal holds only while the
   * live hash still matches, so changed state re-raises the item. */
  hash: string;
  watcher: BriefWatcher;
  title: string;
  detail: string;
  provenance: string;
  /** Prepared work attached to the item (a written draft, a staged step). */
  prepared?: string;
  approveLabel: string;
  action: BriefAction;
}

export interface BriefResult {
  items: BriefItem[];
  /** Watermark the review ran from (ms). */
  since: number;
  firstRun: boolean;
  takenAt: number;
}

interface BriefState {
  lastVisitAt?: number;
  dismissed?: Record<string, { at: number; hash: string }>;
}

const STATE_DOC = 'assistantState';
const LOCAL_STATE_KEY = 'syncops_assistant_state';
const DAY = 24 * 60 * 60 * 1000;

async function loadBriefState(): Promise<BriefState> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', STATE_DOC));
      return snap.exists() ? (snap.data() as BriefState) : {};
    }
  } catch {
    /* fall through to local */
  }
  try {
    return JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) ?? '{}') as BriefState;
  } catch {
    return {};
  }
}

async function saveBriefState(patch: Partial<BriefState>): Promise<void> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, setDoc } = await firestoreSdk();
      await setDoc(
        doc(liveDb, 'platformConfig', STATE_DOC),
        { ...patch, updatedAt: Date.now() },
        { merge: true },
      );
      return;
    }
  } catch {
    /* fall through to local */
  }
  try {
    const current = await loadBriefState();
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    /* storage unavailable — dismissals just won't persist */
  }
}

function leadDraft(lead: { email: string; domain: string; score: number; grade: string; createdAt: number; source?: string }, lines: ServiceLine[]): string {
  const analytics = lines.find((l) => l.id === 'analytics');
  const anchor = analytics?.packages?.[0];
  const date = new Date(lead.createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (lead.source === 'auditor') {
    // The Auditor's promise is the hand-verified full report itself, so
    // the prepared draft is the cover note that delivers it.
    return [
      `Subject: Your full tracking report for ${lead.domain}`,
      '',
      'Hi [Name],',
      '',
      `As promised, the full report for ${lead.domain} — checked by hand, beyond the instant estimate (which scored ${lead.score}, grade ${lead.grade}). [Attach the report file before sending.]`,
      '',
      'The short version: the estimate models the five failure patterns we check first on a real engagement; the report shows which of them your store actually has.',
      '',
      anchor
        ? `If you'd like the fixes done for you, our ${analytics?.name ?? 'Analytics & Pixel Setup'} work starts with ${anchor.name} at ${displayPrice(anchor)}.`
        : 'If you would like the fixes done for you, we work at a fixed scope and price.',
      '',
      'Happy to walk you through it, with no obligation.',
      '',
      'Best regards,',
      '[Your name]',
      'SyncOps Studio',
    ].join('\n');
  }
  return [
    `Subject: Following up on your tracking check for ${lead.domain}`,
    '',
    'Hi [Name],',
    '',
    `You ran a free tracking check for ${lead.domain} on ${date} — it scored ${lead.score} (grade ${lead.grade}), which usually means some of your ad platforms are not seeing every sale.`,
    '',
    anchor
      ? `If it helps, our ${analytics?.name ?? 'Analytics & Pixel Setup'} work starts with ${anchor.name} at ${displayPrice(anchor)} — a fixed scope that fixes exactly the signals your check flagged.`
      : 'We fix exactly the signals your check flagged, at a fixed scope and price.',
    '',
    'Happy to walk you through what the score means, with no obligation.',
    '',
    'Best regards,',
    '[Your name]',
    'SyncOps Studio',
  ].join('\n');
}

interface KeyHealth {
  name: string;
  enabled: boolean;
  lastCheckOk?: boolean;
  lastCheckedAt?: number;
}

async function readKeyHealth(): Promise<KeyHealth[] | null> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
      if (!snap.exists()) return [];
      const data = snap.data() as { keys?: KeyHealth[] };
      return data.keys ?? [];
    }
    const raw = localStorage.getItem('syncops_apikeys');
    const parsed = raw ? (JSON.parse(raw) as { keys?: KeyHealth[] }) : {};
    return parsed.keys ?? [];
  } catch {
    return null;
  }
}

async function readPublicContentFlags(): Promise<{ proofQuotesEmpty: boolean; testimonialsEmpty: boolean } | null> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', 'public'));
      if (!snap.exists()) return null;
      const data = snap.data() as { proofQuotes?: unknown[]; testimonials?: unknown[] };
      return {
        proofQuotesEmpty: Array.isArray(data.proofQuotes) && data.proofQuotes.length === 0,
        testimonialsEmpty: Array.isArray(data.testimonials) && data.testimonials.length === 0,
      };
    }
  } catch {
    /* content watcher simply skips */
  }
  return null;
}

async function readRecentErrors(): Promise<{ at: number; message: string }[]> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { collection, getDocs, limit, orderBy, query } = await firestoreSdk();
      const q = query(collection(liveDb, 'clientErrors'), orderBy('createdAt', 'desc'), limit(25));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as { message?: string; createdAt?: { toMillis?: () => number } };
        return { at: data.createdAt?.toMillis?.() ?? 0, message: data.message ?? 'Unknown error' };
      });
    }
  } catch {
    /* QA watcher simply skips */
  }
  return [];
}

/** Run every watcher against live data. Never throws — a failed source
 * simply contributes no items, and the brief says what it read. */
export async function computeBrief(lines: ServiceLine[]): Promise<BriefResult> {
  const takenAt = Date.now();
  const state = await loadBriefState();
  const firstRun = !state.lastVisitAt;
  const since = state.lastVisitAt ?? takenAt - 30 * DAY;
  const dismissed = state.dismissed ?? {};
  const items: BriefItem[] = [];
  const push = (item: BriefItem) => {
    const d = dismissed[item.id];
    if (d && d.hash === item.hash) return; // dismissed for exactly this state
    items.push(item);
  };

  // — Operations + Money: the attention engine already computes what is
  // waiting across every live order (claims, revisions, client messages,
  // intakes, deadlines, stale deliveries). Claims are the money watcher's.
  try {
    const attention = await listAttention();
    for (const a of attention) {
      const ref = orderRef(a.order);
      const isMoney = a.kind === 'claim';
      push({
        id: `attention:${a.kind}:${a.order.id}`,
        hash: `${a.at}`,
        watcher: isMoney ? 'money' : 'operations',
        title: `${ref} — ${a.text}`,
        detail: isMoney
          ? 'A client says they have paid. Verify the payment in your own bKash/Wise first — approving credits the order ledger, and the brief never moves money itself.'
          : 'This order is waiting on you. Open it in the Orders tab to act.',
        provenance: `Orders · ${ref} · flagged ${new Date(a.at).toLocaleDateString('en-GB')}`,
        prepared: isMoney
          ? 'Staged for you in the Orders tab: open the order, match the claim against your payment app, then approve or reject the claim there.'
          : undefined,
        approveLabel: 'Open in Orders',
        action: { kind: 'openTab', tab: 'orders' },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — Operations: leads unanswered for more than 24 hours, each with a
  // follow-up draft already written from the lead's real facts.
  try {
    const leads = await listLeads();
    for (const lead of leads) {
      if (lead.read) continue;
      if (takenAt - lead.createdAt < DAY) continue;
      const days = Math.floor((takenAt - lead.createdAt) / DAY);
      push({
        id: `lead:${lead.id}`,
        hash: `${lead.createdAt}`,
        watcher: 'operations',
        title: `Lead unanswered for ${days} day${days === 1 ? '' : 's'} — ${lead.domain}`,
        detail:
          lead.source === 'auditor'
            ? `${lead.email} ran the homepage tracking auditor on ${new Date(lead.createdAt).toLocaleDateString('en-GB')} and scored ${lead.score} (grade ${lead.grade}) — and asked for the full report by email. Nobody has followed up yet.`
            : lead.source === 'tracking-checker'
              ? `${lead.email} ran the free tracking checker on ${new Date(lead.createdAt).toLocaleDateString('en-GB')} and scored ${lead.score} (grade ${lead.grade}). Nobody has followed up yet.`
              : `${lead.email} ran a free tracking check on ${new Date(lead.createdAt).toLocaleDateString('en-GB')} and scored ${lead.score} (grade ${lead.grade}). Nobody has followed up yet.`,
        provenance: `Leads · ${lead.email} · ${new Date(lead.createdAt).toLocaleString('en-GB')}`,
        prepared: leadDraft(lead, lines),
        approveLabel: 'Mark handled',
        action: { kind: 'markLeadRead', leadId: lead.id },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — QA: page errors recorded since the last visit.
  try {
    const errors = await readRecentErrors();
    const fresh = errors.filter((e) => e.at > since);
    if (fresh.length) {
      push({
        id: 'qa:client-errors',
        hash: `${fresh[0].at}:${fresh.length}`,
        watcher: 'qa',
        title: `${fresh.length} new page error${fresh.length === 1 ? '' : 's'} since your last visit`,
        detail: `Most recent: “${fresh[0].message.slice(0, 140)}” — the full list is on the Overview tab's Page errors card.`,
        provenance: `Page errors · latest ${new Date(fresh[0].at).toLocaleString('en-GB')}`,
        approveLabel: 'Reviewed',
        action: { kind: 'acknowledge' },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — Security: API keys whose live health failed, was never run, or is
  // stale (a key that silently died is how the assistant went blind).
  try {
    const keys = await readKeyHealth();
    for (const k of keys ?? []) {
      if (!k.enabled) continue;
      if (k.lastCheckOk === false) {
        push({
          id: `key-failed:${k.name}`,
          hash: `${k.lastCheckedAt ?? 0}`,
          watcher: 'security',
          title: `API key “${k.name}” failed its last live check`,
          detail: 'The provider rejected this key the last time it was tested live. Anything powered by it is not working.',
          provenance: `API Keys · ${k.name} · checked ${k.lastCheckedAt ? new Date(k.lastCheckedAt).toLocaleString('en-GB') : '—'}`,
          approveLabel: 'Open API Keys',
          action: { kind: 'openTab', tab: 'api-keys' },
        });
      } else if (!k.lastCheckedAt || takenAt - k.lastCheckedAt > 7 * DAY) {
        push({
          id: `key-stale:${k.name}`,
          hash: `${k.lastCheckedAt ?? 0}`,
          watcher: 'security',
          title: `API key “${k.name}” has no recent live health check`,
          detail: k.lastCheckedAt
            ? 'Its last live test is over a week old. A key can die quietly — one tap on “Test live” proves it still works.'
            : 'This key has never been live-tested. One tap on “Test live” proves the provider accepts it.',
          provenance: `API Keys · ${k.name}`,
          approveLabel: 'Open API Keys',
          action: { kind: 'openTab', tab: 'api-keys' },
        });
      }
    }
  } catch {
    /* watcher skips */
  }

  // — Content: the empty-list shadowing trap (a saved empty list hides the
  // site's proof sections), and service lines with no orders in 30 days
  // once the studio has any orders at all.
  try {
    const flags = await readPublicContentFlags();
    if (flags?.proofQuotesEmpty) {
      push({
        id: 'content:proof-quotes',
        hash: 'empty',
        watcher: 'content',
        title: 'Client proof quotes are an empty saved list',
        detail: 'An empty saved list hides every Fiverr quote from the site — the sections render nothing. Restore real quotes in the Content tab.',
        provenance: 'Content · platformConfig/public · proofQuotes = []',
        approveLabel: 'Open Content',
        action: { kind: 'openTab', tab: 'content' },
      });
    }
    if (flags?.testimonialsEmpty) {
      push({
        id: 'content:testimonials',
        hash: 'empty',
        watcher: 'content',
        title: 'Testimonials are an empty saved list',
        detail: 'An empty saved list hides the client testimonials (including the login page showcase). Restore them in the Content tab.',
        provenance: 'Content · platformConfig/public · testimonials = []',
        approveLabel: 'Open Content',
        action: { kind: 'openTab', tab: 'content' },
      });
    }
    const orders = await listOrders().catch(() => []);
    if (orders.length > 0) {
      const recentCutoff = takenAt - 30 * DAY;
      const lineOfPackage = new Map<string, string>();
      for (const l of lines) for (const p of l.packages ?? []) lineOfPackage.set(p.id, l.id);
      for (const line of lines) {
        const lineOrders = orders.filter(
          (o) =>
            lineOfPackage.get(o.packageId) === line.id &&
            o.createdAt > recentCutoff &&
            o.status !== 'cancelled',
        );
        if (lineOrders.length === 0) {
          push({
            id: `content:idle-line:${line.id}`,
            hash: `idle:${line.id}`,
            watcher: 'content',
            title: `No orders for “${line.name}” in 30 days`,
            detail: 'The studio has taken orders in that time, but none on this line. Worth a look — pricing, visibility, or simply not the season.',
            provenance: `Orders · ${orders.length} total · Services · ${line.name}`,
            approveLabel: 'Reviewed',
            action: { kind: 'acknowledge' },
          });
        }
      }
    }
  } catch {
    /* watcher skips */
  }

  // The visit is now recorded — the next review starts from here.
  await saveBriefState({ lastVisitAt: takenAt }).catch(() => undefined);
  return { items, since, firstRun, takenAt };
}

/** Run an item's whitelisted Approve action + remember it as handled for
 * this exact state + write the audit entry. Navigation actions only
 * navigate (the caller handles the tab switch) and are not dismissed —
 * the underlying state has not changed yet. */
export async function approveBriefItem(item: BriefItem): Promise<void> {
  if (item.action.kind === 'markLeadRead') {
    await markLeadRead(item.action.leadId);
    await recordDismissal(item);
    await logAudit('brief.approve', `${item.id} — ${item.title}`);
    return;
  }
  if (item.action.kind === 'acknowledge') {
    await recordDismissal(item);
    await logAudit('brief.approve', `${item.id} — ${item.title}`);
    return;
  }
  // openTab: caller navigates; nothing committed, nothing dismissed.
  await logAudit('brief.open', `${item.id} — ${item.title}`);
}

export async function dismissBriefItem(item: BriefItem): Promise<void> {
  await recordDismissal(item);
  await logAudit('brief.dismiss', `${item.id} — ${item.title}`);
}

async function recordDismissal(item: BriefItem): Promise<void> {
  const state = await loadBriefState();
  const dismissed = { ...(state.dismissed ?? {}) };
  dismissed[item.id] = { at: Date.now(), hash: item.hash };
  await saveBriefState({ dismissed });
}
