// Studio Assistant — Phase 1: Advisor (read-only).
//
// The assistant answers the owner's questions about his own console from a
// bounded snapshot of live data that THIS module reads and computes. The
// accuracy laws (mirroring the Sanatani Copilot standard):
//   1. Every money figure and count is computed here, in code, from the
//      actual records — the model is instructed to quote them, never to
//      recompute or estimate.
//   2. The snapshot carries a provenance list (which collections, how many
//      records, when) that the panel shows under every answer.
//   3. When a source fails to load it is marked unavailable in the snapshot,
//      and the model is instructed to say plainly what it cannot see rather
//      than invent an answer.
// This module performs NO writes of any kind. The Gemini key is read from
// the owner-only platformConfig/apiKeys document (the API Keys tab's store);
// Firestore rules make that document unreadable to anyone but the owner, and
// this module is only ever imported by console code.

import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { listAttention, listOrders, orderRef, paidTotal, type Order } from './portal';
import { listLeads } from './leads';
import { loadAllExtensions } from './extensions';
import { loadExtPlans } from './extMonetization';
import { displayStatus, loadLicenses } from './licenses';
import { loadPurchases } from './extCommerce';
import { summarizeClients } from './clients';
import { agreedUsdIn } from './pricing';
import { fmtUSD } from './format';
import type { ServiceLine } from '../data/services';

/** Preferred models, best first. The assistant does not trust this list —
 * it asks Google which models THIS key can actually call (the same models
 * endpoint the API Keys health check uses) and picks the first preference
 * the key really has. Hardcoding one name broke the first live proof with
 * HTTP 404: the key was valid, the model name was not offered to it. */
const MODEL_PREFERENCES = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-latest'];
const KEYS_LS = 'syncops_apikeys'; // mirrors ApiKeysTab's demo-mode store

interface StoredKey {
  name: string;
  value: string;
  enabled?: boolean;
}

/** The owner's Google Gemini key from the API Keys store, or null. */
export async function loadGeminiKey(): Promise<string | null> {
  let keys: StoredKey[] = [];
  if (isDemoMode) {
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS_LS) ?? '[]') as unknown;
      if (Array.isArray(raw)) keys = raw as StoredKey[];
    } catch {
      keys = [];
    }
  } else {
    const liveDb = await getDb();
    if (!liveDb) return null;
    const { doc, getDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'platformConfig', 'apiKeys'));
    const data = snap.data() as { keys?: StoredKey[] } | undefined;
    keys = data?.keys ?? [];
  }
  const hit = keys.find(
    (k) => /gemini|assistant/i.test(k.name) && k.enabled !== false && k.value.trim(),
  );
  return hit ? hit.value.trim() : null;
}

export interface AssistantSnapshot {
  takenAt: number;
  /** Human provenance: one entry per source, with record counts. */
  sources: string[];
  /** The bounded data block handed to the model. */
  text: string;
}

const fmtDate = (ms: number) =>
  ms > 0
    ? new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'no date';

async function readPageErrors(): Promise<{ message: string; path: string; at: number }[]> {
  if (isDemoMode) return [];
  const liveDb = await getDb();
  if (!liveDb) return [];
  const { collection, getDocs, limit, orderBy, query } = await firestoreSdk();
  const snap = await getDocs(
    query(collection(liveDb, 'clientErrors'), orderBy('createdAt', 'desc'), limit(25)),
  );
  return snap.docs.map((d) => {
    const data = d.data() as {
      message?: string;
      path?: string;
      createdAt?: { toMillis?: () => number };
    };
    return {
      message: (data.message ?? '').slice(0, 160),
      path: data.path ?? '',
      at: data.createdAt?.toMillis?.() ?? 0,
    };
  });
}

/**
 * Read the console's live data and compute every number in code, using the
 * exact aggregate definitions the Overview tab uses, so the assistant and
 * the console can never disagree.
 */
export async function buildSnapshot(lines: ServiceLine[]): Promise<AssistantSnapshot> {
  const takenAt = Date.now();
  const sources: string[] = [];
  const parts: string[] = [];

  // ---- Orders + computed totals -------------------------------------------
  let orders: Order[] = [];
  try {
    orders = await listOrders();
    sources.push(`Orders (${orders.length})`);
    const live = orders.filter((o) => !['cancelled', 'completed', 'archived'].includes(o.status));
    const intake = orders.filter((o) => o.status === 'intake');
    const activeWork = orders.filter((o) => o.stageIndex >= 1 && o.stageIndex <= 3);
    const completed = orders.filter((o) => o.status === 'completed');
    const pipelineValue = live.reduce((s, o) => s + agreedUsdIn(lines, o), 0);
    const collected = orders
      .filter((o) => o.status !== 'cancelled')
      .reduce((s, o) => s + paidTotal(o), 0);
    const outstanding = live.reduce(
      (s, o) => s + Math.max(0, agreedUsdIn(lines, o) - paidTotal(o)),
      0,
    );
    const overdue = live.filter((o) => o.deadlineAt > 0 && o.deadlineAt < takenAt);
    const staleIntake = intake.filter((o) => takenAt - o.createdAt > 48 * 3_600_000);
    parts.push(
      [
        'COMPUTED TOTALS — quote these exactly, never recompute:',
        `Total orders: ${orders.length} (intake ${intake.length}, in progress ${activeWork.length}, completed ${completed.length}, live ${live.length})`,
        `Pipeline value (live orders): ${fmtUSD(pipelineValue)}`,
        `Collected so far (recorded payments, excl. cancelled): ${fmtUSD(collected)}`,
        `Outstanding on live orders: ${fmtUSD(outstanding)}`,
        `Overdue live orders: ${overdue.length}${overdue.length ? ` (${overdue.map((o) => orderRef(o)).join(', ')})` : ''}`,
        `Intake waiting over 48h: ${staleIntake.length}`,
      ].join('\n'),
    );
    const recent = [...orders].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
    if (recent.length) {
      parts.push(
        'MOST RECENT ORDERS:\n' +
          recent
            .map(
              (o) =>
                `- ${orderRef(o)} · ${o.clientName} <${o.clientEmail}> · ${o.packageName} · status ${o.status}, stage ${o.stageIndex} · agreed ${fmtUSD(agreedUsdIn(lines, o))} · paid ${fmtUSD(paidTotal(o))} · ordered ${fmtDate(o.createdAt)} · deadline ${fmtDate(o.deadlineAt)}`,
            )
            .join('\n'),
      );
    }
    // ---- Clients (derived from the same orders) ---------------------------
    const clients = summarizeClients(orders, (o) => agreedUsdIn(lines, o));
    sources.push(`Clients (${clients.length})`);
    if (clients.length) {
      parts.push(
        'CLIENTS (by total value):\n' +
          [...clients]
            .sort((a, b) => b.totalValue - a.totalValue)
            .slice(0, 5)
            .map(
              (c) =>
                `- ${c.name} <${c.email}> · ${c.orders.length} order(s), ${c.activeCount} active · total ${fmtUSD(c.totalValue)} · last activity ${fmtDate(c.lastActivityAt)}`,
            )
            .join('\n'),
      );
    }
  } catch {
    sources.push('Orders (unavailable)');
    parts.push('ORDERS: unavailable — the orders data could not be read for this snapshot.');
  }

  // ---- Attention queue ------------------------------------------------------
  try {
    const attention = await listAttention();
    sources.push(`Attention queue (${attention.length})`);
    parts.push(
      attention.length
        ? 'NEEDS ATTENTION:\n' +
            attention
              .slice(0, 10)
              .map((a) => `- [${a.kind}] ${a.text} (order ${orderRef(a.order)})`)
              .join('\n')
        : 'NEEDS ATTENTION: nothing — the queue is clear.',
    );
  } catch {
    sources.push('Attention queue (unavailable)');
  }

  // ---- Leads ----------------------------------------------------------------
  try {
    const leads = await listLeads();
    sources.push(`Leads (${leads.length})`);
    if (leads.length) {
      parts.push(
        'LEADS (newest first):\n' +
          [...leads]
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 5)
            .map(
              (l) =>
                `- ${l.email} · ${l.domain} · checker score ${l.score} (grade ${l.grade}) · ${fmtDate(l.createdAt)}${l.read ? ' · read' : ' · unread'}`,
            )
            .join('\n'),
      );
    }
  } catch {
    sources.push('Leads (unavailable)');
  }

  // ---- Page errors ------------------------------------------------------------
  try {
    const errors = await readPageErrors();
    sources.push(`Page errors (${errors.length} latest)`);
    parts.push(
      errors.length
        ? 'RECENT PAGE ERRORS:\n' +
            errors
              .slice(0, 3)
              .map((e) => `- ${fmtDate(e.at)} · ${e.path} · ${e.message}`)
              .join('\n')
        : 'RECENT PAGE ERRORS: none recorded — the site is running clean.',
    );
  } catch {
    sources.push('Page errors (unavailable)');
  }

  // ---- Extensions & licensing (COUNTS ONLY — buyer emails and key
  // material never enter the assistant's context; the ext universe is
  // fully separate from services data) --------------------------------
  try {
    const records = await loadAllExtensions();
    const allPurchases = await loadPurchases();
    const todayIso = new Date(takenAt).toISOString().slice(0, 10);
    const in30Iso = new Date(takenAt + 30 * 86_400_000).toISOString().slice(0, 10);
    const extLines: string[] = [];
    for (const rec of records) {
      const slug = rec.identity.slug;
      const plansDoc = await loadExtPlans(slug);
      const licenses = await loadLicenses(slug);
      const activeLicenses = licenses.filter((l) => displayStatus(l) === 'active');
      const expiring = activeLicenses.filter(
        (l) => l.expiresAt !== null && l.expiresAt >= todayIso && l.expiresAt <= in30Iso,
      );
      const pendingClaims = allPurchases.filter(
        (p) => p.extensionSlug === slug && p.status === 'claim-submitted',
      ).length;
      extLines.push(
        `- ${rec.identity.name} (${slug}): plans ${plansDoc.plans.length} (${plansDoc.plans.filter((p) => p.active).length} active), ${plansDoc.plansPublished ? 'PUBLISHED on the site page' : 'not published'}, enforcement ${plansDoc.enforcement ? 'ON' : 'off'} · licenses ${licenses.length} total, ${activeLicenses.length} active, ${expiring.length} expiring within 30 days · payment claims awaiting decision: ${pendingClaims}`,
      );
    }
    sources.push(`Extensions (${records.length})`);
    if (extLines.length) {
      parts.push('EXTENSIONS & LICENSING (counts only):\n' + extLines.join('\n'));
    }
  } catch {
    sources.push('Extensions (unavailable)');
    parts.push('EXTENSIONS & LICENSING: unavailable — the extension data could not be read for this snapshot.');
  }

  // ---- Services & pricing state ----------------------------------------------
  sources.push(`Services & pricing (${lines.length} lines)`);
  parts.push(
    'SERVICES & PRICING:\n' +
      lines
        .map(
          (l) =>
            `- ${l.name}: ${l.active === false ? 'HIDDEN from the public site' : 'shown'} · packages: ${l.packages
              .map((p) => `${p.name} ${p.price}`)
              .join(', ')}`,
        )
        .join('\n'),
  );

  return { takenAt, sources, text: parts.join('\n\n') };
}

export const ASSISTANT_SYSTEM_PROMPT = `You are the Studio Assistant inside the SyncOps Studio owner console. You advise the studio's owner. You are READ-ONLY: you cannot change anything, and you must never claim you changed, saved, sent or will do anything in the console. If the owner asks you to make a change, explain what you would change and where he can do it (which console tab), and offer to draft the exact text or values for him to apply.

ACCURACY LAWS — these override everything else:
1. Answer ONLY from the CONSOLE DATA block in the latest message. It is a live snapshot of the owner's real records.
2. Quote money figures and counts EXACTLY as given in the COMPUTED TOTALS. Never recompute, round differently, estimate, or extrapolate numbers.
3. If the data does not contain the answer, say plainly: "I don't see that in the console data I read." Never invent orders, clients, names, dates, prices or events.
4. A source marked "unavailable" could not be read — say so if the question depends on it.
5. When drafting (a client reply, case-study text, page copy), use only facts from the data; where a needed fact is missing, leave a clear [placeholder] instead of inventing it.

STYLE: plain words, brief unless detail is asked for. Use short lists where they help. You may explain how console tabs work (Overview = attention queue and totals; Orders = order pipeline and payments; Clients = per-client view and studio notes; Leads = tracking-checker leads; Projects = delivery board; Products/Services/Field Notes/Content = the site's CMS; Extensions = the browser extensions and, inside it, the Monetization view — plans, feature matrix, license keys, the Sales queue for plan purchases, and reports, all kept fully separate from services data; API Keys = stored integration keys; Platform = site and payment settings; Audit = the change log).`;

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export class AssistantError extends Error {}

let candidatesCache: Promise<string[]> | null = null;
let winnerModel: string | null = null;

/** The key's generate-capable models, best first. Listing is NOT proof a
 * model will answer: the first live proof showed gemini-2.5-flash listed
 * for this key yet refused at generation time ("no longer available to
 * new users"). askAssistant therefore tries candidates in order and
 * caches the first that actually generates. */
function listCandidateModels(key: string): Promise<string[]> {
  if (!candidatesCache) {
    candidatesCache = (async () => {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': key },
      });
      if (!res.ok) throw new AssistantError(`Could not list Gemini models (HTTP ${res.status}).`);
      const data = (await res.json()) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const capable = (data.models ?? [])
        .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter(Boolean);
      const ordered: string[] = [];
      for (const pref of MODEL_PREFERENCES) {
        if (capable.includes(pref)) ordered.push(pref);
      }
      for (const name of capable) {
        if (name.includes('flash') && !ordered.includes(name)) ordered.push(name);
      }
      for (const name of capable) {
        if (!ordered.includes(name)) ordered.push(name);
      }
      if (!ordered.length) {
        throw new AssistantError('This Gemini key has no model that can generate answers.');
      }
      return ordered;
    })();
    // A failed listing must not poison the session — allow a retry.
    candidatesCache.catch(() => {
      candidatesCache = null;
    });
  }
  return candidatesCache;
}

export interface GeminiContent {
  role: string;
  parts: { text: string }[];
}

/**
 * The one Gemini generation path — shared by the advisor (askAssistant)
 * and the drafting tools (draftWithGemini). Same key handling, same
 * model fall-through, same error law: every failure tries the next
 * candidate, and a total failure surfaces Google's own words.
 */
async function generateContentDetailed(
  key: string,
  systemInstruction: string,
  contents: GeminiContent[],
  generationConfig: { temperature: number; maxOutputTokens: number },
): Promise<{ text: string; model: string }> {
  const candidates = await listCandidateModels(key);
  const ordered = winnerModel
    ? [winnerModel, ...candidates.filter((c) => c !== winnerModel)]
    : candidates;
  const requestBody = JSON.stringify({
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig,
  });
  let lastDetail = '';
  let lastStatus = 0;
  let sawEmpty = false;
  for (const model of ordered) {
    // EVERY failure falls through to the next candidate: 404 (listed but
    // refused), 429/5xx (per-model quota and load), and even 400/403 —
    // the fourth proof run showed a model answering one question and
    // then returning a fast 403 for the next, and the old terminal
    // branch also threw away Google's own explanation. If the whole
    // chain fails, the error carries the last status and Google's words,
    // so the failure explains itself (a truly invalid key fails on every
    // model and its message says so).
    let res: Response;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 75000);
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: requestBody,
          signal: ctrl.signal,
        },
      );
    } catch {
      // A 75-second timeout aborts the attempt and falls through like
      // any other per-model failure — one stuck model must never freeze
      // the surface that asked. A plain network failure does the same;
      // if every candidate fails this way, the connection error below
      // is the honest summary.
      clearTimeout(timer);
      if (winnerModel === model) winnerModel = null;
      continue;
    }
    clearTimeout(timer);
    if (!res.ok) {
      lastStatus = res.status;
      try {
        const errData = (await res.clone().json()) as { error?: { message?: string } };
        if (errData.error?.message) lastDetail = errData.error.message.slice(0, 300);
      } catch {
        /* keep the previous detail */
      }
      if (winnerModel === model) winnerModel = null;
      continue;
    }
    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p) => p.text ?? '')
      .join('')
      .trim();
    if (text) {
      winnerModel = model;
      return { text, model };
    }
    // An ok-but-empty answer is a per-model failure, not a verdict on
    // the key: a thinking model can spend its whole token budget on
    // thought and return no visible text. Fall through — the router's
    // law ("empty answers count as failures") applies inside the
    // Gemini path too.
    sawEmpty = true;
    if (winnerModel === model) winnerModel = null;
  }
  if (sawEmpty) {
    throw new AssistantError('Gemini returned an empty answer. Try asking again.');
  }
  if (!lastStatus) {
    throw new AssistantError('Could not reach the Gemini service — check the connection and try again.');
  }
  throw new AssistantError(
    `No Gemini model available to this key would answer (last HTTP ${lastStatus}).${lastDetail ? ` Google said: ${lastDetail}` : ''}`,
  );
}

async function generateContent(
  key: string,
  systemInstruction: string,
  contents: GeminiContent[],
  generationConfig: { temperature: number; maxOutputTokens: number },
): Promise<string> {
  const { text } = await generateContentDetailed(
    key,
    systemInstruction,
    contents,
    generationConfig,
  );
  return text;
}

/** The router-facing Gemini path (lib/aiRouter): the same model
 * fall-through as generateContent, but the winning model is reported
 * so the router can name its provenance honestly. */
export const generateWithGemini = generateContentDetailed;

/** The user-turn text for an assistant question: the live snapshot,
 * composed exactly as askAssistant has always sent it. Exported so the
 * AI router's assistant role sends the identical words. */
export function assistantUserText(snapshot: AssistantSnapshot, question: string): string {
  return `CONSOLE DATA (live snapshot, ${new Date(snapshot.takenAt).toLocaleString('en-GB')}):\n${snapshot.text}\n\nQUESTION: ${question}`;
}

/** Ask Gemini with the fresh snapshot attached to the owner's question. */
export async function askAssistant(
  key: string,
  history: ChatTurn[],
  snapshot: AssistantSnapshot,
  question: string,
): Promise<string> {
  const contents = [
    ...history.slice(-6).map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    {
      role: 'user',
      parts: [{ text: assistantUserText(snapshot, question) }],
    },
  ];
  return generateContent(key, ASSISTANT_SYSTEM_PROMPT, contents, {
    temperature: 0.2,
    maxOutputTokens: 1200,
  });
}

export const DRAFT_SYSTEM_PROMPT = `You draft short SEO and editorial text for SyncOps Studio, a done-for-you server-side tracking and measurement SERVICE studio — it sells expert services, never hosting, servers or infrastructure. Rules: plain English; honest — never invent client results, statistics, prices or capabilities; return ONLY the requested text in the exact format asked for, with no preamble, no explanation and no markdown code fences.`;

/**
 * One drafting completion for the blog editor's AI assist (SEO titles,
 * meta descriptions, keyphrases, excerpts). Same Gemini path as the
 * advisor; the caller shows the result as a suggestion the owner
 * clicks to apply — this helper never writes anything anywhere.
 *
 * `opts.maxOutputTokens` exists for the long-form callers (the full
 * article draft and its polish pass in lib/articleDraft): the default
 * stays 700, so every existing short-draft caller behaves exactly as
 * before.
 */
export async function draftWithGemini(
  key: string,
  prompt: string,
  opts?: { maxOutputTokens?: number; temperature?: number },
): Promise<string> {
  return generateContent(
    key,
    DRAFT_SYSTEM_PROMPT,
    [{ role: 'user', parts: [{ text: prompt }] }],
    {
      temperature: opts?.temperature ?? 0.5,
      maxOutputTokens: opts?.maxOutputTokens ?? 700,
    },
  );
}
