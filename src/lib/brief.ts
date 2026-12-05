import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';
import { listAttention, listOrders, orderRef } from './portal';
import { listLeads, markLeadFollowUpSent, markLeadRead, type Lead } from './leads';
import { parseScanLabel } from './pixelScan';
import { loadFollowUpTiming } from './followUpTiming';
import { loadAllExtensions } from './extensions';
import { loadPurchases } from './extCommerce';
import { displayStatus, loadLicenses } from './licenses';
import { loadExtEvents } from './extMonetization';
import type { ServiceLine, ServicePackage } from '../data/services';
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
  | { kind: 'sendFollowUp'; leadId: string }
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
  /** A sendable follow-up: the decision (strategy + why, in one line),
   *  and the editable draft the owner's tap sends through the relay. */
  send?: { leadEmail: string; subject: string; body: string; decision: string };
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

type LeadFacts = {
  email: string;
  domain: string;
  score: number;
  grade: string;
  createdAt: number;
  source?: string;
  reportSent?: boolean;
  reportSentAt?: number;
};

const CLOSING = ['Best regards,', 'Adesh Chandra', 'SyncOps Studio'];

/** The opt-out line every brief email carries AFTER the sign-off
 *  (Phase 1 consent hygiene): one honest exit door in every message.
 *  The CLOSING block itself is untouched — this rides behind it, and
 *  a lead whose owner marks them 'do-not-contact' never sees another
 *  draft at all (see the stage gate in the leads watcher). */
const STOP_LINE = "If you'd rather not hear from us, just reply 'stop' and we won't write again.";

/** The five free tools that capture leads by gated PDF (2026-12-05
 *  batch), plus the OG Preview Generator, the Image Compressor and
 *  the Robots & Sitemap Generator (2026-12-05): each lead is unscored by design (a model / a static
 *  check / a typed-in preview / a single compressed file / a pasted
 *  list is not an assessment), so no branch below may quote a score or a grade for
 *  them — the draft quotes the result label in `domain` instead.
 *  `offer` names which line's entry package the follow-up offers: the
 *  fix the tool itself points at ('deep-test' for the OG tool, the
 *  compressor and the robots tool — only a live-page check settles what the preview, one
 *  file or a pasted list cannot say). `limit` is the honest limit the draft states,
 *  taken from the tool's own scope copy. */
const TOOL_LEADS: Record<
  string,
  { tool: string; offer: 'capi' | 'analytics' | 'deep-test'; ran: string; limit: string }
> = {
  'lost-conversions': {
    tool: 'Lost-Conversions Calculator',
    offer: 'capi',
    ran: 'ran the Lost-Conversions Calculator',
    limit: 'This is an estimate from the numbers entered — not a measurement on your store.',
  },
  'utm-builder': {
    tool: 'UTM Builder',
    offer: 'analytics',
    ran: 'built campaign links with the UTM Builder',
    limit: 'These links are built exactly from the parameters shown — whether they are used consistently everywhere is a discipline this sheet can start but not enforce.',
  },
  'datalayer-validator': {
    tool: 'GA4 dataLayer Validator',
    offer: 'analytics',
    ran: 'checked a dataLayer event with the GA4 dataLayer Validator',
    limit: 'This is a check of the event exactly as pasted — it cannot prove the event fires on your live checkout, fires only once, or reaches GA4.',
  },
  'consent-mode-checker': {
    tool: 'Consent Mode v2 Checker',
    offer: 'analytics',
    ran: 'checked a consent snippet with the Consent Mode v2 Checker',
    limit: 'This is a static read of the snippet pasted — consent set by a banner platform or a GTM template is not visible to it.',
  },
  'sgtm-cost-estimator': {
    tool: 'sGTM Cost Estimator',
    offer: 'capi',
    ran: 'ran the sGTM Cost Estimator',
    limit: 'This covers hosting only — the build and maintenance time behind a server-side setup is not in this number.',
  },
  'og-preview-generator': {
    tool: 'OG Preview Generator',
    offer: 'deep-test',
    ran: 'previewed their page’s share cards with the OG Preview Generator',
    limit: 'This preview is built from the tags typed in — it cannot confirm the tags actually on the live page, and it cannot see schema, pixels or consent.',
  },
  'image-compressor': {
    tool: 'Image Compressor',
    offer: 'deep-test',
    ran: 'compressed an image with the Image Compressor',
    limit: 'This covers a single image, compressed in the browser — it cannot see the page, how many images it carries, or what they weigh together.',
  },
  'robots-sitemap-generator': {
    tool: 'Robots & Sitemap Generator',
    offer: 'deep-test',
    ran: 'built a robots.txt and sitemap from a pasted list with the Robots & Sitemap Generator',
    limit: 'This checks a pasted list against the robots rules on the page — it never crawled the site, so it cannot confirm any address returns 200, is indexed, or is the canonical version.',
  },
  'drive-download-generator': {
    tool: 'Google Drive Direct-Download Generator',
    offer: 'deep-test',
    ran: 'turned a Google Drive share link into a direct download link with the Drive Download Generator',
    limit: 'This rewrites link text only — it never opened Google Drive, so it cannot confirm the file exists, is shared with Anyone with the link, or will actually download.',
  },
  'qr-generator': {
    tool: 'QR Code Generator',
    offer: 'deep-test',
    ran: 'made a static QR code for a link with the QR Code Generator',
    limit: 'This makes a static QR code — it never changes and never counts scans, and it cannot confirm the code scans at the printed size; only pointing a phone camera at the print proves that.',
  },
};

/** The follow-up drafts, split into subject + body so the brief can offer
 *  them as an editable, sendable email (Layer 2) as well as readable
 *  prepared work. Two flavours: 'cover' — the auditor's promised hand
 *  report itself, which the owner sends personally (it carries the report
 *  file, so it never goes through the relay); 'followup' — the sendable
 *  follow-up for every other case. */
function draftParts(
  lead: LeadFacts,
  lines: ServiceLine[],
  mode: 'cover' | 'followup',
): { subject: string; body: string } {
  const analytics = lines.find((l) => l.id === 'analytics');
  const anchor = analytics?.packages?.[0];
  const date = new Date(lead.createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (mode === 'cover') {
    return {
      subject: `Your full tracking report for ${lead.domain}`,
      body: [
        'Hi there,',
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
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
    };
  }
  if (lead.source === 'auditor') {
    return {
      subject: `Following up — your ${lead.domain} report`,
      body: [
        'Hi there,',
        '',
        `A short follow-up on the hand report for ${lead.domain} — your instant estimate scored ${lead.score} (grade ${lead.grade}), and the report shows which of the five failure patterns your store actually has.`,
        '',
        anchor
          ? `If you'd like those fixed for you, our ${analytics?.name ?? 'Analytics & Pixel Setup'} work starts with ${anchor.name} at ${displayPrice(anchor)} — a fixed scope, no open-ended billing.`
          : 'If you would like the fixes done for you, we work at a fixed scope and price.',
        '',
        'Happy to walk you through the report, with no obligation.',
        '',
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
    };
  }
  if (lead.source === 'pixel-auditor-scan') {
    // A scan lead's `domain` is the scan label (host · counts · top
    // missing), parsed back here. The scan is unscored by design, so
    // no score or grade is ever quoted — the draft talks about what
    // the source read could and could not see, in plain words. The
    // offer follows the gap: no server-side signs → the CAPI entry;
    // anything else → the analytics entry. Book prices only.
    const scan = parseScanLabel(lead.domain);
    const host = scan?.host ?? lead.domain;
    const missing = scan?.missing ?? '';
    const serverMissing = /Server-side tracking signals/.test(missing);
    const capi = lines.find((l) => l.id === 'capi');
    const offerLine = serverMissing ? capi : analytics;
    const offerAnchor = offerLine?.packages?.[0];
    return {
      subject: `Following up — your Pixel Auditor scan for ${host}`,
      body: [
        'Hi there,',
        '',
        missing && missing !== 'none'
          ? `You scanned ${host} with the free Pixel Auditor source scan on ${date} and asked for the summary by email. The headline: the scan could not see ${missing} in the site's public source.`
          : `You scanned ${host} with the free Pixel Auditor source scan on ${date} and asked for the summary by email. The headline: everything the scan knows how to look for was visible in the site's public source.`,
        '',
        'One honest limit, stated on the page and here: a source read sees the code as served — not events firing at checkout, and not the server-side half at all. What it cannot see is exactly what a proper check inside each platform’s own test tools settles.',
        '',
        offerAnchor
          ? `If you'd like the gaps closed for you, our ${offerLine?.name ?? 'tracking'} work starts with ${offerAnchor.name} at ${displayPrice(offerAnchor)} — a fixed scope, no open-ended billing.`
          : 'If you would like the gaps closed for you, we work at a fixed scope and price.',
        '',
        'Happy to walk you through what the scan found, with no obligation.',
        '',
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
    };
  }
  const toolLead = TOOL_LEADS[lead.source ?? ''];
  if (toolLead) {
    // A tool lead's `domain` is the result label (inputs · outcome),
    // quoted back here. The result is unscored by design, so no score
    // or grade is ever quoted — the draft talks about what the result
    // says, in plain words. The offer follows the tool: the fix the
    // tool itself points at. Book prices only.
    const offerLine =
      toolLead.offer === 'capi'
        ? lines.find((l) => l.id === 'capi')
        : toolLead.offer === 'deep-test'
          ? lines.find((l) => l.id === 'deep-test')
          : analytics;
    const offerAnchor = offerLine?.packages?.[0];
    return {
      subject: `Following up — your ${toolLead.tool} result`,
      body: [
        'Hi there,',
        '',
        `You ${toolLead.ran} on ${date} and asked for the PDF by email. The result: ${lead.domain}.`,
        '',
        `One honest limit, stated on the page and here: ${toolLead.limit}`,
        '',
        offerAnchor
          ? `If you'd like the gaps closed for you, our ${offerLine?.name ?? 'tracking'} work starts with ${offerAnchor.name} at ${displayPrice(offerAnchor)} — a fixed scope, no open-ended billing.`
          : 'If you would like the gaps closed for you, we work at a fixed scope and price.',
        '',
        'Happy to walk you through what the result means, with no obligation.',
        '',
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
    };
  }
  return {
    subject: `Following up on your tracking check for ${lead.domain}`,
    body: [
      'Hi there,',
      '',
      // A high score means the stack the check could see is complete —
      // the sentence must not claim platforms are missing sales when
      // the check found them all. The offer line below still fits: the
      // next gains are the layers a source read cannot settle.
      (lead.score ?? 0) >= 90
        ? `You ran a free tracking check for ${lead.domain} on ${date} — it scored ${lead.score} (grade ${lead.grade}), a complete stack as far as the check can see. The value now is in the layers a source read cannot settle: whether the events arrive, deduplicate and match real people.`
        : `You ran a free tracking check for ${lead.domain} on ${date} — it scored ${lead.score} (grade ${lead.grade}), which usually means some of your ad platforms are not seeing every sale.`,
      '',
      anchor
        ? `If it helps, our ${analytics?.name ?? 'Analytics & Pixel Setup'} work starts with ${anchor.name} at ${displayPrice(anchor)} — a fixed scope that fixes exactly the signals your check flagged.`
        : 'We fix exactly the signals your check flagged, at a fixed scope and price.',
      '',
      'Happy to walk you through what the score means, with no obligation.',
      '',
      ...CLOSING,
      '',
      STOP_LINE,
    ].join('\n'),
  };
}

/** The DECISION behind a follow-up (Layer 2): which offer, which size,
 *  and why it fits THIS lead — read from the lead's own facts and the
 *  published price book only. A discount or a custom price is never
 *  drafted as fact; where the facts are too thin, it says so. */
function decideFollowUp(lead: LeadFacts, lines: ServiceLine[]): string {
  const analytics = lines.find((l) => l.id === 'analytics');
  const entry = analytics?.packages?.[0];
  const next = analytics?.packages?.[1] ?? entry;
  const offer = (p?: ServicePackage) =>
    p ? `${p.name} at ${displayPrice(p)}` : 'the entry fix at its published price';
  if (!lead.domain || typeof lead.score !== 'number') {
    return 'Not enough signal in this lead to choose a strategy — the draft stays neutral and the offer choice is yours.';
  }
  if (lead.source === 'auditor' && lead.reportSent) {
    return `The hand report is already with them — this follow-up checks it landed and carries one offer: ${offer(entry)}, the entry fix for the patterns the report flagged.`;
  }
  if (lead.source === 'pixel-auditor-scan') {
    // Scan leads carry score 0 / grade '—' BY DESIGN (a source read is
    // never scored) — the score thresholds below must never see them,
    // or the brief would call a healthy site "cold". The strategy is
    // read from the scan label instead: what the source could not see.
    const scan = parseScanLabel(lead.domain);
    const missing = scan?.missing ?? '';
    if (/Server-side tracking signals/.test(missing)) {
      const capiEntry = lines.find((l) => l.id === 'capi')?.packages?.[0];
      return `Pixel Auditor scan lead — the browser pixels showed in the source but no server-side signs did, so the draft names that gap and offers ${offer(capiEntry)}: the missing half is the server-side setup. The scan is unscored by design, so no score is quoted.`;
    }
    if (missing && missing !== 'none') {
      return `Pixel Auditor scan lead — the source scan could not see ${missing}. The draft names those gaps and offers ${offer(entry)}, the entry fix for the browser-side foundations. The scan is unscored by design, so no score is quoted.`;
    }
    return `Pixel Auditor scan lead — the scan found everything it can judge in the source, so the draft skips the basics and offers ${offer(entry)} for what a source read cannot settle: whether the events arrive and deduplicate. The scan is unscored by design, so no score is quoted.`;
  }
  const toolLead = TOOL_LEADS[lead.source ?? ''];
  if (toolLead) {
    // Tool leads carry score 0 / grade '—' BY DESIGN (a model / a
    // static check is never scored) — the score thresholds below must
    // never see them, or the brief would call every tool lead "cold".
    // The strategy is read from the result label instead.
    const offerLine =
      toolLead.offer === 'capi'
        ? lines.find((l) => l.id === 'capi')
        : toolLead.offer === 'deep-test'
          ? lines.find((l) => l.id === 'deep-test')
          : analytics;
    const offerAnchor = offerLine?.packages?.[0];
    return `Tool lead — ${toolLead.tool}: ${lead.domain}. The draft quotes the result as stated and offers ${offer(offerAnchor)}, the fix for what the tool flagged. The result is unscored by design, so no score is quoted.`;
  }
  if (lead.score < 50) {
    return `Cold signal — score ${lead.score} (grade ${lead.grade}) means core tracking is missing. The draft leads with the worst gap and offers the entry fix: ${offer(entry)}. Smallest step, biggest missing piece.`;
  }
  if (lead.score < 75) {
    return `Middle signal — score ${lead.score} (grade ${lead.grade}): some signals land, some don't. The draft names what's missing and offers ${offer(entry)} as the complete fix.`;
  }
  return `Warm signal — score ${lead.score} (grade ${lead.grade}): the basics already work, so the draft skips them and offers the next tier: ${offer(next)} — for closing the gap that remains.`;
}

/** Ad-measurement lines, where "not running ads yet" changes the shape
 *  of the work itself (there is no live signal to repair yet). */
const AD_MEASUREMENT_LINES = new Set(['capi', 'analytics', 'chatgpt-ads']);

/** The DECISION + draft for a Get-a-Quote request. The discipline is the
 *  studio's pricing law: only packages and prices from the published
 *  book may appear — a custom figure is NEVER invented. If the stated
 *  shape fits a package, the draft proposes that package by name at its
 *  published price; if the shape is custom (multi-store, not-yet-live,
 *  or unreadable), the draft names the closest published anchor, says
 *  the fixed quote is scoped from those same rates after a short look,
 *  and asks the single question that decides the scope. */
function decideQuote(
  lead: Lead,
  lines: ServiceLine[],
): { subject: string; body: string; decision: string } {
  const q = lead.quote;
  const line =
    lines.find((l) => l.id === q?.serviceLineId) ?? lines.find((l) => l.name === lead.domain);
  const anchor = line?.packages?.[0];
  const lineName = line?.name ?? lead.domain;
  const platformsPhrase = q?.platforms?.length
    ? q.platforms.join(', ')
    : 'the platforms in your stack';
  const multiStore = !!q && q.storeCount !== '1';
  const notYetLive =
    !!q && q.adSpendBand === 'Not running ads yet' && !!line && AD_MEASUREMENT_LINES.has(line.id);
  const fits = !!q && !!line && !!anchor && !multiStore && !notYetLive;

  if (fits && q && line && anchor) {
    return {
      subject: `Your fixed quote — ${lineName}: ${anchor.name} at ${displayPrice(anchor)}`,
      body: [
        'Hi there,',
        '',
        `Thank you for the shape — ${lineName} for one store, ${platformsPhrase}, ad spend ${q.adSpendBand}.`,
        '',
        `For that shape, the package that fits is ${anchor.name} at ${displayPrice(anchor)} — the published price, the same one on the site. It covers the full ${lineName} scope for a single store end to end; nothing in your shape needs scope the package does not already carry.`,
        ...(q.problem
          ? ['', `On what looks broken — “${q.problem}” — that is exactly where this scope starts.`]
          : []),
        '',
        'If you would like to go ahead, reply here and I will open the order at that fixed price — or order directly from the pricing page any time.',
        '',
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
      decision: `Quote request that fits the book as stated — one store, ${platformsPhrase}. The draft proposes ${anchor.name} at ${displayPrice(anchor)} by name; no custom figure was needed or invented.`,
    };
  }

  const question =
    q && q.storeCount === '4 or more'
      ? 'How many of the stores should the first phase cover?'
      : multiStore
        ? 'Are the stores on the same platform and stack, or different ones?'
        : notYetLive
          ? 'What are you launching first, and when does it go live?'
          : 'Which platform does the store run on, and what should the tracking prove?';
  const shapePhrase = q
    ? `${lineName} across ${q.storeCount} store${q.storeCount === '1' ? '' : 's'}, ${platformsPhrase}`
    : lineName;
  return {
    subject: `Your fixed quote — ${lineName}`,
    body: [
      'Hi there,',
      '',
      `Thank you for the shape — ${shapePhrase}.`,
      '',
      anchor
        ? `That is not one of the fixed packages as written, so I scope it from the same published rates — the closest published anchor is ${anchor.name} at ${displayPrice(anchor)}. After a short look at the setup, you receive the fixed quote in writing, within one business day.`
        : 'That is not one of the fixed packages as written, so I scope it from the same published rates. After a short look at the setup, you receive the fixed quote in writing, within one business day.',
      '',
      `One question decides most of the scope: ${question}`,
      '',
      ...CLOSING,
      '',
      STOP_LINE,
    ].join('\n'),
    decision: anchor
      ? `Quote request with a custom shape${q ? ` (${q.storeCount} store${q.storeCount === '1' ? '' : 's'})` : ''} — no published package covers it as written. The draft anchors on ${anchor.name} at ${displayPrice(anchor)}, promises the fixed quote within one business day, and asks the one question that decides the scope. No price is invented.`
      : 'Quote request whose shape could not be matched to the book — the draft invents nothing: it promises the fixed quote within one business day and asks the question that decides the scope.',
  };
}

/** The brief's one-line summary of a quote request, from its own facts. */
function quoteDetail(lead: Lead, leadDate: string): string {
  const q = lead.quote;
  if (!q) {
    return `${lead.email} requested a fixed quote for ${lead.domain} on ${leadDate}. Nobody has replied yet.`;
  }
  const bits = [
    ...(q.platforms.length ? [q.platforms.join(', ')] : []),
    `ad spend ${q.adSpendBand}`,
    `${q.storeCount} store${q.storeCount === '1' ? '' : 's'}`,
  ];
  return `${lead.email} requested a fixed quote for ${lead.domain} on ${leadDate} — ${bits.join(' · ')}. Nobody has replied yet.`;
}

/** The Layer 3 nudge drafts — shorter than the follow-up by design. */
function nudgeParts(
  lead: LeadFacts,
  kind: 'report' | 'followup',
): { subject: string; body: string; decision: string } {
  if (kind === 'report') {
    return {
      subject: `A quick note on your ${lead.domain} report`,
      body: [
        'Hi there,',
        '',
        `Just checking the hand report for ${lead.domain} reached you well. If any part of it needs explaining, I am happy to walk you through it — the findings are easier to act on with the reasoning behind them.`,
        '',
        'No obligation either way.',
        '',
        ...CLOSING,
        '',
        STOP_LINE,
      ].join('\n'),
      decision:
        'The report is already with them — this nudge sells nothing new. It confirms the report landed and offers a walkthrough while the findings are still fresh.',
    };
  }
  return {
    subject: `Closing the loop — ${lead.domain}`,
    body: [
      'Hi there,',
      '',
      `Last note from me on ${lead.domain}. The offer in my earlier email stands whenever you're ready — and if the timing isn't right, no hard feelings, and no more emails from me on this.`,
      '',
      ...CLOSING,
      '',
      STOP_LINE,
    ].join('\n'),
    decision:
      'One follow-up is already out and silence is the only answer so far. This is the final nudge — shorter, and it closes the loop politely instead of chasing.',
  };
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

  // — Operations: leads. Three shapes, one discipline — drafts are
  // written from the lead's real facts, every send is the owner's tap,
  // and the state on the lead record decides what may be raised.
  try {
    const leads = await listLeads();
    // The lead delays are the owner's setting (Settings → Follow-up
    // timing); with nothing saved they are the shipped 1 / 3 / 5 days.
    const timing = await loadFollowUpTiming();
    for (const lead of leads) {
      // Stage gate (Phase 1): the owner's lifecycle stage closes a
      // lead. 'do-not-contact' is invisible to EVERY branch below —
      // first touch, quote reply, cover note and both nudges — and
      // 'won' / 'lost' are closed the same way (the conversation is
      // over, so nothing further is ever drafted). 'new' (including
      // an absent stage), 'contacted' and 'conversation' fall through
      // with their timing unchanged. This gate sits before all five
      // lead branches on purpose: no branch can fire around it.
      const stage = lead.stage ?? 'new';
      if (stage === 'do-not-contact' || stage === 'won' || stage === 'lost') continue;

      const ageDays = Math.floor((takenAt - lead.createdAt) / DAY);
      const leadDate = new Date(lead.createdAt).toLocaleDateString('en-GB');
      const sourceDetail =
        lead.source === 'auditor'
          ? `${lead.email} ran the homepage tracking auditor on ${leadDate} and scored ${lead.score} (grade ${lead.grade}) — and asked for the full report by email. Nobody has followed up yet.`
          : lead.source === 'tracking-checker'
            ? `${lead.email} ran the free tracking checker on ${leadDate} and scored ${lead.score} (grade ${lead.grade}). Nobody has followed up yet.`
            : lead.source === 'signal-leakage-estimator'
              ? `${lead.email} ran the signal leakage estimator on ${leadDate} — ${lead.domain} — and asked for the estimate by email. It is a model, not a measurement; nobody has followed up yet.`
              : lead.source === 'pixel-auditor-launch'
                ? `${lead.email} joined the Pixel Auditor launch list on ${leadDate} (${lead.domain}) and is owed exactly one email: the launch announcement when the extension reaches the Chrome Web Store. Not a report lead — do not send a tracking follow-up.`
                : lead.source === 'pixel-auditor-scan'
                  ? `${lead.email} ran the Pixel Auditor source scan on ${leadDate} — ${lead.domain} — and asked for the summary by email. The scan is a source read and is unscored by design (no score exists to quote). Nobody has followed up yet.`
                : lead.source === 'lost-conversions'
                  ? `${lead.email} ran the Lost-Conversions Calculator on ${leadDate} — ${lead.domain} — and asked for the PDF by email. It is an estimate, not a measurement; nobody has followed up yet.`
                  : lead.source === 'utm-builder'
                    ? `${lead.email} built campaign links with the UTM Builder on ${leadDate} — ${lead.domain} — and asked for the PDF by email. Nobody has followed up yet.`
                    : lead.source === 'datalayer-validator'
                      ? `${lead.email} checked a dataLayer event with the GA4 dataLayer Validator on ${leadDate} — ${lead.domain} — and asked for the PDF by email. Nobody has followed up yet.`
                      : lead.source === 'consent-mode-checker'
                        ? `${lead.email} checked a consent snippet with the Consent Mode v2 Checker on ${leadDate} — ${lead.domain} — and asked for the PDF by email. Nobody has followed up yet.`
                        : lead.source === 'sgtm-cost-estimator'
                          ? `${lead.email} ran the sGTM Cost Estimator on ${leadDate} — ${lead.domain} — and asked for the PDF by email. It is a hosting estimate, not a quote; nobody has followed up yet.`
                : `${lead.email} ran a free tracking check on ${leadDate} and scored ${lead.score} (grade ${lead.grade}). Nobody has followed up yet.`;

      // Quote requests (Get a Quote): the visitor explicitly asked for
      // a reply, so the brief's first-touch wait does NOT apply —
      // an unread quote lead raises its sendable reply at any age. The
      // draft follows decideQuote (published book only). Placed before
      // every other lead branch so no generic branch can double-fire.
      if (!lead.read && lead.source === 'quote') {
        const parts = decideQuote(lead, lines);
        push({
          id: `lead:${lead.id}`,
          hash: `${lead.createdAt}`,
          watcher: 'operations',
          title: `Quote request waiting — ${lead.domain}`,
          detail: quoteDetail(lead, leadDate),
          provenance: `Leads · ${lead.email} · ${new Date(lead.createdAt).toLocaleString('en-GB')}`,
          prepared: `Subject: ${parts.subject}\n\n${parts.body}`,
          send: {
            leadEmail: lead.email,
            subject: parts.subject,
            body: parts.body,
            decision: parts.decision,
          },
          approveLabel: 'Send quote reply',
          action: { kind: 'sendFollowUp', leadId: lead.id },
        });
        continue;
      }

      // First touch, cover-note shape: an auditor lead whose promised
      // hand report has NOT gone out yet. The report carries a file, so
      // the owner sends it personally — this item is handled, not sent.
      if (!lead.read && takenAt - lead.createdAt >= timing.firstTouchDays * DAY && lead.source === 'auditor' && !lead.reportSent) {
        const parts = draftParts(lead, lines, 'cover');
        push({
          id: `lead:${lead.id}`,
          hash: `${lead.createdAt}`,
          watcher: 'operations',
          title: `Lead unanswered for ${ageDays} day${ageDays === 1 ? '' : 's'} — ${lead.domain}`,
          detail: sourceDetail,
          provenance: `Leads · ${lead.email} · ${new Date(lead.createdAt).toLocaleString('en-GB')}`,
          prepared: `Subject: ${parts.subject}\n\n${parts.body}`,
          approveLabel: 'Mark handled',
          action: { kind: 'markLeadRead', leadId: lead.id },
        });
        continue;
      }

      // Launch-list leads (Pixel Auditor): the promise is exactly one
      // announcement email at launch — no report, no follow-up
      // sequence. The brief raises them once, as a handled note, so
      // they are visible without ever entering the sendable branch
      // below (a drip follow-up would break the promise on the page).
      if (!lead.read && takenAt - lead.createdAt >= timing.firstTouchDays * DAY && lead.source === 'pixel-auditor-launch') {
        push({
          id: `lead:${lead.id}`,
          hash: `${lead.createdAt}`,
          watcher: 'operations',
          title: `Launch-list signup waiting — ${lead.domain}`,
          detail: sourceDetail,
          provenance: `Leads · ${lead.email} · ${new Date(lead.createdAt).toLocaleString('en-GB')}`,
          prepared:
            'Owes: one launch announcement when the Pixel Auditor reaches the Chrome Web Store. No follow-up sequence applies to this lead — the announcement is a launch-day action, sent to the whole list at once.',
          approveLabel: 'Mark handled',
          action: { kind: 'markLeadRead', leadId: lead.id },
        });
        continue;
      }

      // First touch, sendable shape: every other unanswered lead gets a
      // follow-up with a DECISION (strategy + why) and an editable
      // draft; the owner's tap sends it through the relay.
      if (!lead.read && takenAt - lead.createdAt >= timing.firstTouchDays * DAY) {
        const parts = draftParts(lead, lines, 'followup');
        push({
          id: `lead:${lead.id}`,
          hash: `${lead.createdAt}`,
          watcher: 'operations',
          title: `Lead unanswered for ${ageDays} day${ageDays === 1 ? '' : 's'} — ${lead.domain}`,
          detail: sourceDetail,
          provenance: `Leads · ${lead.email} · ${new Date(lead.createdAt).toLocaleString('en-GB')}`,
          prepared: `Subject: ${parts.subject}\n\n${parts.body}`,
          send: {
            leadEmail: lead.email,
            subject: parts.subject,
            body: parts.body,
            decision: decideFollowUp(lead, lines),
          },
          approveLabel: 'Send follow-up',
          action: { kind: 'sendFollowUp', leadId: lead.id },
        });
        continue;
      }

      // Nudge A (Layer 3): the report went out, the lead was handled,
      // and no follow-up followed within the configured quiet period
      // (Settings → Follow-up timing; shipped default 3 days).
      if (
        lead.read &&
        lead.reportSent &&
        lead.reportSentAt &&
        !lead.followUpSentAt &&
        takenAt - lead.reportSentAt >= timing.nudgeADays * DAY
      ) {
        const days = Math.floor((takenAt - lead.reportSentAt) / DAY);
        const parts = nudgeParts(lead, 'report');
        push({
          id: `lead-nudge-a:${lead.id}`,
          hash: `nudgeA:${lead.reportSentAt}`,
          watcher: 'operations',
          title: `Report sent ${days} days ago, no follow-up yet — ${lead.domain}`,
          detail: `${lead.email} received the hand report for ${lead.domain} on ${new Date(lead.reportSentAt).toLocaleDateString('en-GB')}. Nothing has followed it yet — a short nudge keeps the thread warm while the report is still fresh.`,
          provenance: `Leads · ${lead.email} · report sent ${new Date(lead.reportSentAt).toLocaleString('en-GB')}`,
          prepared: `Subject: ${parts.subject}\n\n${parts.body}`,
          send: { leadEmail: lead.email, subject: parts.subject, body: parts.body, decision: parts.decision },
          approveLabel: 'Send the nudge',
          action: { kind: 'sendFollowUp', leadId: lead.id },
        });
        continue;
      }

      // Nudge B (Layer 3): exactly one follow-up is out and the
      // configured quiet period has passed (shipped default five
      // days) — the last, shorter nudge. The count cap is what stops
      // the sequence from ever chasing.
      if (lead.followUpSentAt && (lead.followUpCount ?? 0) === 1 && takenAt - lead.followUpSentAt >= timing.nudgeBDays * DAY) {
        const days = Math.floor((takenAt - lead.followUpSentAt) / DAY);
        const parts = nudgeParts(lead, 'followup');
        push({
          id: `lead-nudge-b:${lead.id}`,
          hash: `nudgeB:${lead.followUpSentAt}`,
          watcher: 'operations',
          title: `Follow-up sent ${days} days ago, no reply recorded — ${lead.domain}`,
          detail: `${lead.email} got the follow-up for ${lead.domain} on ${new Date(lead.followUpSentAt).toLocaleDateString('en-GB')} and no reply has been recorded. This is the last nudge in the sequence — short, and it closes the loop politely.`,
          provenance: `Leads · ${lead.email} · follow-up sent ${new Date(lead.followUpSentAt).toLocaleString('en-GB')}`,
          prepared: `Subject: ${parts.subject}\n\n${parts.body}`,
          send: { leadEmail: lead.email, subject: parts.subject, body: parts.body, decision: parts.decision },
          approveLabel: 'Send the last nudge',
          action: { kind: 'sendFollowUp', leadId: lead.id },
        });
      }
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
      // The two Brevo relay desk entries (Worker URL + relay token) are
      // plumbing, not provider API keys — they have no live health check
      // to fail or go stale, so the watcher never nags about them.
      if (/relay/i.test(k.name)) continue;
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

  // — Content: an extension sitting in Chrome Web Store review. The
  // record stamps store_status_changed_at whenever its store status
  // changes (see saveExtension), so "in review for more than a few
  // days" is arithmetic on that stamp — nothing more is claimed: the
  // console cannot see Google's dashboard, and the item says so. A
  // record with no stamp cannot be dated honestly and is skipped.
  try {
    const allExtensions = await loadAllExtensions();
    for (const rec of allExtensions) {
      if (rec.distribution.store_status !== 'in-review') continue;
      const changedAt = rec.distribution.store_status_changed_at;
      if (!changedAt) continue;
      const changedMs = Date.parse(changedAt);
      if (Number.isNaN(changedMs)) continue;
      const days = Math.floor((takenAt - changedMs) / DAY);
      if (days < 3) continue;
      push({
        id: `extension-in-review:${rec.identity.slug}`,
        hash: changedAt,
        watcher: 'content',
        title: `${rec.identity.name} has been in store review for ${days} days`,
        detail: `The record was flipped to “in review” on ${changedAt}. The console cannot see Google's developer dashboard — check the Chrome Web Store dashboard for the verdict, then update the record's store status in the Extensions tab (one save flips the whole site).`,
        provenance: `Extensions · ${rec.identity.slug} · store_status = in-review since ${changedAt}`,
        approveLabel: 'Open Extensions',
        action: { kind: 'openTab', tab: 'extensions' },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — Money + Operations: extension commerce (the ext universe only —
  // ext_purchases / ext_licenses / ext_events, never services data).
  // COUNTS ONLY: buyer emails and key material never enter the brief,
  // exactly as they never enter the assistant's context. The queues
  // themselves live in Extensions → Monetization.
  try {
    const purchases = await loadPurchases();
    const pendingClaims = purchases.filter((p) => p.status === 'claim-submitted');
    if (pendingClaims.length) {
      push({
        id: 'ext:claims-pending',
        hash: `${pendingClaims.length}:${pendingClaims.map((p) => p.id).join(',')}`,
        watcher: 'money',
        title: `${pendingClaims.length} extension payment claim${pendingClaims.length === 1 ? '' : 's'} awaiting your decision`,
        detail:
          'A buyer says they have paid for an extension plan and submitted a transaction ID. Verify it in your own payment app first — approving issues their license, and the brief never moves money itself.',
        provenance: `Extensions · ext_purchases · ${pendingClaims.length} claim-submitted`,
        prepared:
          'Staged for you in Extensions → Monetization → Licenses (Sales queue): match the transaction ID against your payment app, then approve or reject there.',
        approveLabel: 'Open Extensions',
        action: { kind: 'openTab', tab: 'extensions' },
      });
    }
    const licenses = await loadLicenses();
    const todayIso = new Date(takenAt).toISOString().slice(0, 10);
    const in7Iso = new Date(takenAt + 7 * DAY).toISOString().slice(0, 10);
    const expiring = licenses.filter(
      (l) =>
        displayStatus(l) === 'active' &&
        l.expiresAt !== null &&
        l.expiresAt >= todayIso &&
        l.expiresAt <= in7Iso,
    );
    if (expiring.length) {
      const planNames = [...new Set(expiring.map((l) => l.planName))].join(', ');
      push({
        id: 'ext:licenses-expiring',
        hash: `${expiring.length}:${expiring.map((l) => `${l.purchaseId || l.keyHash}:${l.expiresAt}`).join(',')}`,
        watcher: 'operations',
        title: `${expiring.length} extension license${expiring.length === 1 ? '' : 's'} expire within 7 days`,
        detail: `Plans: ${planNames}. A buyer renews by buying the plan again, or you can extend a key from Extensions → Monetization → Licenses.`,
        provenance: `Extensions · ext_licenses · ${expiring.length} expiring by ${in7Iso}`,
        approveLabel: 'Open Extensions',
        action: { kind: 'openTab', tab: 'extensions' },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — Security: a verify-fail spike in the extension audit log. The
  // verify endpoint answers generically and rate-limits, so a spike
  // is surfaced as a count to review — never as key material (there
  // is none to show: only hashes exist).
  try {
    const events = await loadExtEvents(100);
    const fails = events.filter(
      (e) => e.type === 'verify-fail' && Date.parse(e.at) >= takenAt - DAY,
    );
    if (fails.length >= 5) {
      push({
        id: 'ext:verify-fail-spike',
        hash: `${fails.length}:${fails[0]?.at ?? ''}`,
        watcher: 'security',
        title: `${fails.length} failed extension key verifications in the last 24 hours`,
        detail:
          'The verify endpoint rejected at least five keys in a day. A spike can mean key guessing; the endpoint never reveals whether a key exists, and no key material is stored anywhere to leak.',
        provenance: `Extensions · ext_events · verify-fail × ${fails.length} in 24h`,
        approveLabel: 'Reviewed',
        action: { kind: 'acknowledge' },
      });
    }
  } catch {
    /* watcher skips */
  }

  // — Security: device-control anomalies (fraud design). The
  // activation endpoints append a 'device-alert' entry when a license
  // hits its plan's device limit or one key fails activation
  // repeatedly — the key-sharing signals. Surfaced as count +
  // extension names only: no buyer, no key, no device data exists in
  // the alert to show.
  try {
    const events = await loadExtEvents(100);
    const alerts = events.filter(
      (e) => e.type === 'device-alert' && Date.parse(e.at) >= takenAt - DAY,
    );
    if (alerts.length >= 1) {
      const slugs = [...new Set(alerts.map((e) => e.extensionSlug).filter(Boolean))].join(', ');
      push({
        id: 'ext:device-alert',
        hash: `${alerts.length}:${alerts[0]?.at ?? ''}`,
        watcher: 'security',
        title: `${alerts.length} extension device alert${alerts.length === 1 ? '' : 's'} in the last 24 hours`,
        detail:
          'The activation endpoints flagged device anomalies — a license reaching its plan’s device limit, or repeated failed activations for one key. That pattern is what key sharing looks like. Review the device lists in Extensions → Monetization → Licenses; deactivating devices or resetting a license’s devices is done there.',
        provenance: `Extensions · ext_events · device-alert × ${alerts.length} in 24h${slugs ? ` · ${slugs}` : ''}`,
        approveLabel: 'Reviewed',
        action: { kind: 'acknowledge' },
      });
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
  if (item.action.kind === 'sendFollowUp') {
    // Sends run through the panel (it holds the owner's edited draft and
    // the relay call); this guard keeps the generic path from ever
    // treating a send as a plain approval.
    throw new Error('sendFollowUp items are sent by the panel, not approveBriefItem.');
  }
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

/** Complete a relay send the panel performed: stamp the lead's follow-up
 *  state, resolve the brief item (dismissal fingerprint), and write the
 *  WHAT/WHY record — brief.approve plus brevo.send carrying the
 *  recipient, the message id and the decision reasoning. Called ONLY
 *  after Brevo has confirmed the send through the relay. */
export async function recordFollowUpSent(item: BriefItem, messageId: string): Promise<void> {
  if (item.action.kind !== 'sendFollowUp' || !item.send) return;
  await markLeadFollowUpSent(item.action.leadId, messageId);
  await recordDismissal(item);
  await logAudit('brief.approve', `${item.id} — ${item.title}`);
  await logAudit(
    'brevo.send',
    `${item.send.leadEmail} · message ${messageId} · why: ${item.send.decision}`,
  );
}
