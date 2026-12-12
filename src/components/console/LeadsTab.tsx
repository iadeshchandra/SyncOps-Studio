import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, MailOpen, MailCheck, Trash2, Search, Download, Copy, Check, X } from 'lucide-react';
import { listLeads, deleteLead, setLeadReportSent, setLeadStage, quoteName, quoteProblemBody, type Lead, type LeadStage } from '../../lib/leads';
import { copyText } from '../../lib/report';

function formatTs(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function sourceLabel(l: Lead): string {
  if (l.source === 'auditor') return 'Homepage auditor';
  if (l.source === 'tracking-checker') return 'Tracking Checker';
  if (l.source === 'signal-leakage-estimator') return 'Signal Leakage Estimator';
  if (l.source === 'pixel-auditor-launch') return 'Pixel Auditor launch list';
  if (l.source === 'pixel-auditor-scan') return 'Pixel Auditor scan';
  if (l.source === 'lost-conversions') return 'Lost-Conversions Calculator';
  if (l.source === 'utm-builder') return 'UTM Builder';
  if (l.source === 'datalayer-validator') return 'GA4 dataLayer Validator';
  if (l.source === 'consent-mode-checker') return 'Consent Mode v2 Checker';
  if (l.source === 'sgtm-cost-estimator') return 'sGTM Cost Estimator';
  if (l.source === 'og-preview-generator') return 'OG Preview Generator';
  if (l.source === 'image-compressor') return 'Image Compressor';
  if (l.source === 'robots-sitemap-generator') return 'Robots & Sitemap Generator';
  if (l.source === 'drive-download-generator') return 'Drive Download Generator';
  if (l.source === 'qr-generator') return 'QR Code Generator';
  if (l.source === 'quote') return 'Quote request';
  return 'Web (early)';
}

/** Quote leads were never scored — rendering their placeholder 0 as an
 *  assessment would lie. They show the dash they were saved with. */
function scoreLabel(l: Lead): string {
  return l.grade === '—' ? '—' : `${l.grade} · ${l.score}`;
}

function mailSubject(l: Lead): string {
  return l.source === 'quote'
    ? 'Your%20SyncOps%20fixed%20quote'
    : 'Your%20SyncOps%20tracking%20audit%20report';
}

/** Lifecycle stages (Phase 1) — owner-set from the tab, written through
 *  the owner update path. Absent on a lead = 'new'. */
const STAGE_OPTIONS: { value: LeadStage; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'conversation', label: 'In conversation' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'do-not-contact', label: 'Do not contact' },
];

function leadStage(l: Lead): LeadStage {
  return l.stage ?? 'new';
}

function stageStyle(stage: LeadStage): string {
  if (stage === 'won') return 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300';
  if (stage === 'conversation') return 'border-violet-700/60 bg-violet-950/60 text-violet-300';
  if (stage === 'contacted') return 'border-cyan-700/60 bg-cyan-950/60 text-cyan-300';
  if (stage === 'do-not-contact') return 'border-rose-700/60 bg-rose-950/60 text-rose-300';
  if (stage === 'lost') return 'border-slate-700/60 bg-slate-900/60 text-slate-500';
  return 'border-slate-600/60 bg-slate-900/60 text-slate-300';
}

function formatDay(ts: number): string {
  return new Date(ts).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** The follow-up state the record already holds, as one quiet fact
 *  line (Phase 1): what has actually been sent to this lead, and when.
 *  "Never contacted" when neither the report nor any follow-up went. */
function contactLine(l: Lead): string {
  const parts: string[] = [];
  if (l.reportSent) {
    parts.push(l.reportSentAt ? `Report sent ${formatDay(l.reportSentAt)}` : 'Report sent');
  }
  if (l.followUpSentAt) {
    const n = l.followUpCount ?? 1;
    parts.push(
      n > 1
        ? `Follow-ups sent ${n}× · last ${formatDay(l.followUpSentAt)}`
        : `Follow-up sent ${formatDay(l.followUpSentAt)}`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Never contacted';
}

/** The stated shape on a quote lead, in the card/table's fact language.
 *  The name rides inside `problem` with a `Name: … — ` marker (the rules
 *  lock the quote facts map — see lib/leads.ts); it is split back out
 *  here so the detail shows the name on its own line. */
function quoteFacts(l: Lead): string[] {
  if (l.source !== 'quote' || !l.quote) return [];
  const q = l.quote;
  const facts = [
    ...(quoteName(q) ? [`Name: ${quoteName(q)}`] : []),
    q.platforms.length ? `Platforms: ${q.platforms.join(', ')}` : 'Platforms: not stated',
    `Ad spend: ${q.adSpendBand}`,
    `Stores: ${q.storeCount}`,
  ];
  if (q.whatsapp) facts.push(`WhatsApp: ${q.whatsapp}`);
  const problemBody = quoteProblemBody(q);
  if (problemBody) facts.push(`“${problemBody}”`);
  return facts;
}

/** A lead's single most-advanced contact state — the Status filter and
 *  the CSV export both speak in these four labels. */
type LeadStatus = 'unread' | 'read' | 'report-sent' | 'followed-up';

function leadStatus(l: Lead): LeadStatus {
  if (l.followUpSentAt) return 'followed-up';
  if (l.reportSent) return 'report-sent';
  if (l.read) return 'read';
  return 'unread';
}

const STATUS_LABELS: Record<LeadStatus, string> = {
  unread: 'Unread',
  read: 'Read',
  'report-sent': 'Report sent',
  'followed-up': 'Followed up',
};

/** Quote leads carry a placeholder 0/'—' — never a real score. */
function hasScore(l: Lead): boolean {
  return l.source !== 'quote' && l.grade !== '—';
}

function sourceKey(l: Lead): string {
  return l.source === 'auditor' ||
    l.source === 'tracking-checker' ||
    l.source === 'signal-leakage-estimator' ||
    l.source === 'pixel-auditor-launch' ||
    l.source === 'pixel-auditor-scan' ||
    l.source === 'lost-conversions' ||
    l.source === 'utm-builder' ||
    l.source === 'datalayer-validator' ||
    l.source === 'consent-mode-checker' ||
    l.source === 'sgtm-cost-estimator' ||
    l.source === 'og-preview-generator' ||
    l.source === 'image-compressor' ||
    l.source === 'robots-sitemap-generator' ||
    l.source === 'drive-download-generator' ||
    l.source === 'qr-generator' ||
    l.source === 'quote'
    ? l.source
    : 'web-early';
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

const CSV_HEADER = [
  'Email',
  'Name',
  'Source',
  'Domain or Service',
  'Score',
  'Grade',
  'Captured',
  'Status',
  'Platforms',
  'Ad Spend Band',
  'Stores',
  'Problem',
  'WhatsApp',
];

/** One export row in the email-marketing import shape — the shape a
 *  Brevo / Mailchimp / ConvertKit contact import expects. Unscored
 *  (quote) leads export a blank Score, never the placeholder 0. */
function leadCsvRow(l: Lead): string[] {
  const q = l.quote;
  return [
    l.email,
    q ? (quoteName(q) ?? '') : '',
    sourceLabel(l),
    l.domain,
    hasScore(l) ? String(l.score) : '',
    l.grade,
    new Date(l.createdAt).toISOString(),
    STATUS_LABELS[leadStatus(l)],
    q ? q.platforms.join('; ') : '',
    q?.adSpendBand ?? '',
    q?.storeCount ?? '',
    q ? (quoteProblemBody(q) ?? '') : '',
    q?.whatsapp ?? '',
  ];
}

function gradeStyle(grade: string): string {
  if (grade === 'A+' || grade === 'A') return 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300';
  if (grade === 'B') return 'border-cyan-700/60 bg-cyan-950/60 text-cyan-300';
  if (grade === 'C') return 'border-amber-700/60 bg-amber-950/60 text-amber-300';
  return 'border-rose-700/60 bg-rose-950/60 text-rose-300';
}

export default function LeadsTab() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loadError, setLoadError] = useState(false);
  // Save-error honesty (2026-12-12): stage/report/delete writes used
  // to reject silently — the row simply didn't change, with no word
  // why. Failures now surface here and local state stays truthful.
  const [actionError, setActionError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setLeads(await listLeads());
      setLoadError(false);
    } catch (err) {
      // A failed load must never render as "no leads yet" (E-X4).
      console.error('Leads failed to load', err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // — Search + filters + export (all client-side, over the leads
  // already loaded above — no extra reads, no rules changes).
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [scoreFilter, setScoreFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [copied, setCopied] = useState(false);

  const filtersActive =
    query.trim() !== '' ||
    sourceFilter !== 'all' ||
    statusFilter !== 'all' ||
    scoreFilter !== 'all' ||
    dateFilter !== 'all';

  const clearFilters = () => {
    setQuery('');
    setSourceFilter('all');
    setStatusFilter('all');
    setScoreFilter('all');
    setDateFilter('all');
  };

  const filtered = leads.filter((l) => {
    if (sourceFilter !== 'all' && sourceKey(l) !== sourceFilter) return false;
    if (statusFilter === 'never-contacted') {
      if (l.reportSent || l.followUpSentAt) return false;
    } else if (statusFilter !== 'all' && leadStatus(l) !== statusFilter) {
      return false;
    }
    if (scoreFilter === 'none') {
      if (hasScore(l)) return false;
    } else if (scoreFilter !== 'all') {
      if (!hasScore(l)) return false;
      if (scoreFilter === 'cold' && !(l.score < 50)) return false;
      if (scoreFilter === 'warm' && !(l.score >= 50 && l.score < 75)) return false;
      if (scoreFilter === 'hot' && !(l.score >= 75)) return false;
    }
    if (dateFilter !== 'all') {
      const cutoff = Date.now() - Number(dateFilter) * 24 * 60 * 60 * 1000;
      if (l.createdAt < cutoff) return false;
    }
    const q = query.trim().toLowerCase();
    if (q) {
      const haystack = [l.email, l.domain, l.quote ? (quoteName(l.quote) ?? '') : '', l.quote?.problem ?? ''].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const exportCsv = () => {
    const csv = [CSV_HEADER, ...filtered.map(leadCsvRow)]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `leads-export-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyEmails = async () => {
    await copyText(filtered.map((l) => l.email).join(', '));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Duplicate badge (Phase 1): display only — rows sharing an email
  // (case-insensitive, trimmed) are flagged so the owner's eye can
  // merge what the intake cannot yet. No data is changed.
  const emailCounts = new Map<string, number>();
  for (const l of leads) {
    const key = l.email.trim().toLowerCase();
    emailCounts.set(key, (emailCounts.get(key) ?? 0) + 1);
  }
  const isDuplicate = (l: Lead) => (emailCounts.get(l.email.trim().toLowerCase()) ?? 0) > 1;

  // In-app two-step delete (window.confirm is auto-dismissed in some
  // browsers, which silently vetoed the delete there).
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const changeStage = async (l: Lead, stage: LeadStage) => {
    try {
      await setLeadStage(l.id, stage);
      setActionError(null);
      setLeads((prev) => prev.map((x) => (x.id === l.id ? { ...x, stage } : x)));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not save the stage change — nothing was changed.');
    }
  };

  const toggleReportSent = async (l: Lead) => {
    const next = !l.reportSent;
    try {
      await setLeadReportSent(l.id, next);
      setActionError(null);
      setLeads((prev) => prev.map((x) => (x.id === l.id ? { ...x, reportSent: next } : x)));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Could not save that change — nothing was changed.');
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteLead(id);
      setActionError(null);
      setArmedDeleteId(null);
      setLeads((prev) => prev.filter((l) => l.id !== id));
    } catch (e) {
      setArmedDeleteId(null);
      setActionError(e instanceof Error ? e.message : 'Could not delete that lead — it is still there.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-strong flex flex-col gap-2 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Leads</h2>
          <p className="mt-1 text-sm text-slate-400">
            From the homepage auditor, the free tools, the Pixel Auditor launch list and the
            quote form — newest first. The chip on each lead names the promise it carries; reply personally,
            that's the whole play.
          </p>
        </div>
        <button className="btn-ghost" onClick={() => void refresh()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {leads.length > 0 && (
        <section className="glass rounded-lg p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                className="input-dark !pl-9"
                placeholder="Search email, domain, service or problem…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <select className="input-dark" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} aria-label="Filter by source">
                <option value="all">All sources</option>
                <option value="auditor">Homepage auditor</option>
                <option value="tracking-checker">Tracking Checker</option>
                <option value="signal-leakage-estimator">Signal Leakage Estimator</option>
                <option value="lost-conversions">Lost-Conversions Calculator</option>
                <option value="utm-builder">UTM Builder</option>
                <option value="datalayer-validator">GA4 dataLayer Validator</option>
                <option value="consent-mode-checker">Consent Mode v2 Checker</option>
                <option value="sgtm-cost-estimator">sGTM Cost Estimator</option>
                <option value="og-preview-generator">OG Preview Generator</option>
                <option value="image-compressor">Image Compressor</option>
                <option value="robots-sitemap-generator">Robots &amp; Sitemap Generator</option>
                <option value="drive-download-generator">Drive Download Generator</option>
                <option value="qr-generator">QR Code Generator</option>
                <option value="pixel-auditor-launch">Pixel Auditor launch list</option>
                <option value="pixel-auditor-scan">Pixel Auditor scan</option>
                <option value="quote">Quote request</option>
                <option value="web-early">Web (early)</option>
              </select>
              <select className="input-dark" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
                <option value="all">All statuses</option>
                <option value="unread">Unread</option>
                <option value="read">Read</option>
                <option value="report-sent">Report sent</option>
                <option value="followed-up">Followed up</option>
                <option value="never-contacted">Never contacted</option>
              </select>
              <select className="input-dark" value={scoreFilter} onChange={(e) => setScoreFilter(e.target.value)} aria-label="Filter by score">
                <option value="all">All scores</option>
                <option value="cold">Cold (under 50)</option>
                <option value="warm">Warm (50–74)</option>
                <option value="hot">Hot (75+)</option>
                <option value="none">No score</option>
              </select>
              <select className="input-dark" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} aria-label="Filter by date">
                <option value="all">All time</option>
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="telemetry">
              {filtered.length} lead{filtered.length === 1 ? '' : 's'}
              {filtersActive ? ` of ${leads.length}` : ''}
            </span>
            <span className="flex-1" />
            {filtersActive && (
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={clearFilters}>
                <X className="h-3.5 w-3.5" /> Clear all
              </button>
            )}
            <button
              className="btn-ghost !px-2.5 !py-1.5 text-xs"
              disabled={filtered.length === 0}
              onClick={() => void copyEmails()}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy emails'}
            </button>
            <button
              className="btn-primary !px-2.5 !py-1.5 text-xs"
              disabled={filtered.length === 0}
              onClick={exportCsv}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>
        </section>
      )}

      {actionError && (
        <div className="glass rounded-lg border-rose-800/60 p-4 text-sm text-rose-300" role="alert">
          {actionError}
        </div>
      )}

      <section className="glass overflow-hidden rounded-lg">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span className="ml-2 text-sm">Reading leads…</span>
          </div>
        ) : loadError ? (
          <div className="py-16 text-center">
            <MailOpen className="mx-auto h-8 w-8 text-rose-700" />
            <p className="mt-3 text-sm font-medium text-rose-300">
              Leads could not be loaded — this is a connection problem, not an empty list.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Reopen the tab to try again. If it persists, check the console network tab.
            </p>
          </div>
        ) : leads.length === 0 ? (
          <div className="py-16 text-center">
            <MailOpen className="mx-auto h-8 w-8 text-slate-700" />
            <p className="mt-3 text-sm font-medium text-slate-400">No leads yet.</p>
            <p className="mt-1 text-xs text-slate-400">
              They appear here when a visitor asks for a tool result, joins the launch list, or
              requests a fixed quote — by email.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center">
            <Search className="mx-auto h-8 w-8 text-slate-700" />
            <p className="mt-3 text-sm font-medium text-slate-400">No leads match these filters.</p>
            <p className="mt-1 text-xs text-slate-400">
              Loosen a filter, or clear them all to see every lead again.
            </p>
            <button className="btn-ghost mt-4" onClick={clearFilters}>
              Clear all filters
            </button>
          </div>
        ) : (
          <>
          <div className="grid gap-3 md:hidden">
            {filtered.map((l) => (
              <div key={l.id} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <a
                    href={`mailto:${l.email}?subject=${mailSubject(l)}`}
                    className="break-all font-mono text-xs text-cyan-300 hover:text-cyan-200 hover:underline"
                  >
                    {l.email}
                  </a>
                  <span
                    className={`inline-flex shrink-0 items-center rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${gradeStyle(l.grade)}`}
                  >
                    {scoreLabel(l)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="break-all font-mono text-xs text-slate-300">{l.domain}</p>
                  <p className="telemetry whitespace-nowrap">ref {l.id.slice(0, 8)} · {formatTs(l.createdAt)}</p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded border border-slate-700/60 bg-slate-900/60 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                    {sourceLabel(l)}
                  </span>
                  <select
                    className={`inline-flex items-center rounded border px-1.5 py-1 font-mono text-xs ${stageStyle(leadStage(l))}`}
                    value={leadStage(l)}
                    onChange={(e) => void changeStage(l, e.target.value as LeadStage)}
                    aria-label={`Lifecycle stage for ${l.email}`}
                    title="Lifecycle stage — the brief raises nothing further for Won, Lost or Do not contact"
                  >
                    {STAGE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {isDuplicate(l) && (
                    <span
                      className="inline-flex items-center rounded border border-amber-700/60 bg-amber-950/60 px-2 py-0.5 font-mono text-[11px] text-amber-300"
                      title="Another lead carries this email — the same person through two doors"
                    >
                      Possible duplicate
                    </span>
                  )}
                  <span className="flex-1" />
                  {l.source === 'auditor' && (
                    <button
                      className={`inline-flex items-center gap-1 text-xs font-medium transition-colors ${
                        l.reportSent ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                      }`}
                      onClick={() => void toggleReportSent(l)}
                    >
                      <MailCheck className="h-3.5 w-3.5" />
                      {l.reportSent ? 'Report sent' : 'Mark report sent'}
                    </button>
                  )}
                </div>
                {quoteFacts(l).length > 0 && (
                  <div className="mt-2 space-y-0.5 border-t border-slate-800/60 pt-2">
                    {quoteFacts(l).map((f) => (
                      <p key={f} className="font-mono text-[11px] leading-relaxed text-slate-400">
                        {f}
                      </p>
                    ))}
                  </div>
                )}
                <p className="mt-2 font-mono text-[11px] text-slate-500">{contactLine(l)}</p>
                <div className="mt-1 text-right">
                  <button
                    className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                    onClick={() =>
                      armedDeleteId === l.id ? void remove(l.id) : setArmedDeleteId(l.id)
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {armedDeleteId === l.id ? 'Sure?' : ''}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800">
                  <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Email</th>
                  <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Domain</th>
                  <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Score</th>
                  <th className="px-4 py-3 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">Captured</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-3">
                      <a
                        href={`mailto:${l.email}?subject=${mailSubject(l)}`}
                        className="font-mono text-xs text-cyan-300 hover:text-cyan-200 hover:underline"
                      >
                        {l.email}
                      </a>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-300">{l.domain}</span>
                      <span className="mt-1 block w-fit rounded border border-slate-700/60 bg-slate-900/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                        {sourceLabel(l)}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <select
                          className={`inline-flex items-center rounded border px-1.5 py-1 font-mono text-xs ${stageStyle(leadStage(l))}`}
                          value={leadStage(l)}
                          onChange={(e) => void changeStage(l, e.target.value as LeadStage)}
                          aria-label={`Lifecycle stage for ${l.email}`}
                          title="Lifecycle stage — the brief raises nothing further for Won, Lost or Do not contact"
                        >
                          {STAGE_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        {isDuplicate(l) && (
                          <span
                            className="inline-flex items-center rounded border border-amber-700/60 bg-amber-950/60 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
                            title="Another lead carries this email — the same person through two doors"
                          >
                            Possible duplicate
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block font-mono text-[10px] text-slate-500">{contactLine(l)}</span>
                      {quoteFacts(l).map((f) => (
                        <span key={f} className="mt-1 block font-mono text-[10px] leading-relaxed text-slate-500">
                          {f}
                        </span>
                      ))}
                      {l.entryPage && (
                        <span className="mt-1 block font-mono text-[10px] text-slate-500">
                          Landed on: {l.entryPage}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${gradeStyle(l.grade)}`}
                      >
                        {scoreLabel(l)}
                      </span>
                    </td>
                    <td className="telemetry whitespace-nowrap px-4 py-3">ref {l.id.slice(0, 8)} · {formatTs(l.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {l.source === 'auditor' && (
                        <button
                          className={`mr-3 inline-flex items-center gap-1 text-xs font-medium transition-colors ${
                            l.reportSent ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                          }`}
                          onClick={() => void toggleReportSent(l)}
                        >
                          <MailCheck className="h-3.5 w-3.5" />
                          {l.reportSent ? 'Report sent' : 'Mark report sent'}
                        </button>
                      )}
                      <button
                        className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                        onClick={() =>
                          armedDeleteId === l.id ? void remove(l.id) : setArmedDeleteId(l.id)
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {armedDeleteId === l.id ? 'Sure?' : ''}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
