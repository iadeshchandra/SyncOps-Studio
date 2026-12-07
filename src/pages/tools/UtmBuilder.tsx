import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Download, Loader2, Mail } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import ReportShareButtons from '../../components/ReportShareButtons';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import { UTM_PRESETS } from '../../data/tools';
import { buildBulkUtmRows, buildUtmUrl, cleanUtmValue, utmBaseError } from '../../lib/utm';
import ExportButtons from '../../components/ExportButtons';
import { copyText, downloadCsv as downloadCsvFile, downloadPdf, plainSummary, reportFileStem, type ToolReport } from '../../lib/report';

const TOOL = 'utm-builder';

/** The neutral preset state: as soon as the visitor hand-edits the
 *  source, medium or campaign, the select stops claiming a channel
 *  preset and shows this instead — the fields are the truth. */
const CUSTOM_PRESET = {
  id: 'custom',
  label: 'Custom',
  source: '',
  medium: '',
  hint: 'Your own source, medium and campaign — the fields below are exactly what lands in the link.',
};

export default function UtmBuilder() {
  useConfigPageMeta('toolUtmBuilder');

  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [presetId, setPresetId] = useState('meta-feed');
  const [base, setBase] = useState('https://your-store.com/products/example');
  const [bulkBases, setBulkBases] = useState('https://your-store.com/\nhttps://your-store.com/collections/bestsellers');
  const [source, setSource] = useState('facebook');
  const [medium, setMedium] = useState('paid_social');
  const [campaign, setCampaign] = useState('spring_sale');
  const [term, setTerm] = useState('');
  const [content, setContent] = useState('');
  const [lower, setLower] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the form then shows the normal success note but saves
  // nothing and posts nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [emailState, setEmailState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(TOOL) ? 'done' : 'idle',
  );
  const [emailNote, setEmailNote] = useState(() =>
    hasLeadThrottle(TOOL)
      ? 'Your details were already sent from this browser — the link sheet above is yours again any time.'
      : '',
  );
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: TOOL });
    }
  };

  const preset =
    presetId === CUSTOM_PRESET.id
      ? CUSTOM_PRESET
      : UTM_PRESETS.find((p) => p.id === presetId) ?? UTM_PRESETS[0];

  const pickPreset = (id: string) => {
    markStarted();
    setPresetId(id);
    const p = UTM_PRESETS.find((x) => x.id === id);
    if (p) {
      setSource(p.source);
      setMedium(p.medium);
    }
  };

  const cSource = cleanUtmValue(source, lower);
  const cMedium = cleanUtmValue(medium, lower);
  const cCampaign = cleanUtmValue(campaign, lower);
  const cTerm = cleanUtmValue(term, lower);
  const cContent = cleanUtmValue(content, lower);

  const singleUrl = useMemo(
    () => buildUtmUrl(base, { source: cSource, medium: cMedium, campaign: cCampaign, term: cTerm, content: cContent }),
    [base, cSource, cMedium, cCampaign, cTerm, cContent],
  );

  const singleBaseError = useMemo(() => utmBaseError(base), [base]);

  const bulkRows = useMemo(() => {
    if (mode !== 'bulk') return [];
    return buildBulkUtmRows(
      bulkBases
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean),
      { source: cSource, medium: cMedium, campaign: cCampaign, term: cTerm, content: cContent },
    );
  }, [mode, bulkBases, cSource, cMedium, cCampaign, cTerm, cContent]);

  // Only the rows with a real link go into Copy-all, the CSV, the PDF
  // and the emailed sheet. The bad lines stay visible in the list with
  // their error — flagged, never dropped silently.
  const validBulkRows = useMemo(() => bulkRows.filter((r) => !r.error), [bulkRows]);
  const bulkBadCount = bulkRows.length - validBulkRows.length;

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    if (!completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: TOOL });
    }
  };

  const downloadCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['landing_url', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'full_url'].join(','),
      ...validBulkRows.map((r) => [esc(r.base), esc(cSource), esc(cMedium), esc(cCampaign), esc(cTerm), esc(cContent), esc(r.url)].join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'utm-links.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    if (!completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: TOOL });
    }
  };

  const buildUtmReport = (rows: Array<{ base: string; url: string }>): ToolReport => ({
    tool: TOOL,
    title: 'UTM Campaign Links',
    subtitle: `${rows.length} link${rows.length === 1 ? '' : 's'} built with the ${preset.label} preset${lower ? ', lowercase enforced' : ''}`,
    sections: [
      {
        heading: 'Parameters',
        table: {
          head: ['Parameter', 'Value'],
          rows: [
            ['utm_source', cSource || '—'],
            ['utm_medium', cMedium || '—'],
            ['utm_campaign', cCampaign || '—'],
            ...(cTerm ? [['utm_term', cTerm]] : []),
            ...(cContent ? [['utm_content', cContent]] : []),
          ],
        },
      },
      {
        heading: 'Your links',
        table: {
          head: ['Landing page', 'Full URL'],
          rows: rows.map((r) => [r.base, r.url]),
        },
      },
      {
        heading: 'The rules these follow',
        lines: [
          'Always lowercase (GA4 is case-sensitive), underscores instead of spaces, and the mediums GA4 groups by — cpc for paid search, paid_social for paid social, email, social for organic. Name a campaign once and never rename it mid-flight.',
        ],
      },
    ],
    scopeNote:
      'These links are built exactly from the parameters shown. Whether they are used consistently across every ad, email and post — the part that decides if GA4 reports stay clean — is a discipline this sheet can start but not enforce.',
    ctaLine:
      'Want your whole measurement setup this tidy? SyncOps Studio’s Analytics & Pixel Setup covers UTM governance, GA4 and server-side events — syncopsstudio.web.app/services/analytics',
  });

  const hostOf = (u: string) => {
    try {
      return new URL(u).hostname;
    } catch {
      return u;
    }
  };

  // Optional email capture — the PDF above is free, so this form only
  // asks the studio to follow up once, personally, with anything
  // these links cannot fix. The lead is saved with the result in
  // plain words (the pixel-auditor-scan pattern). Built links are
  // never scored. The form never downloads the PDF itself.
  const emailLinkSheet = async (rows: Array<{ base: string; url: string }>) => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setEmailNote('Please enter a valid email — the links and the free PDF above are yours either way.');
      return;
    }
    const label =
      rows.length === 1
        ? `${hostOf(rows[0].base)} · ${cSource}/${cMedium} · ${cCampaign}`
        : `${rows.length} links · ${cSource}/${cMedium} · ${cCampaign}`;
    if (hasLeadThrottle(TOOL)) {
      // Already sent from this browser — show the done state (and the
      // action panel below it), save nothing twice.
      setEmailState('done');
      setEmailNote(
        'Your details were already sent from this browser — the link sheet above is yours again any time.',
      );
      return;
    }
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped, or submitted faster than a person could read
      // the form: show the normal success note, but no lead is saved
      // and nothing is posted anywhere — a bot should not learn it was
      // caught.
      setEmailState('done');
      setEmailNote(
        'Thanks — the studio may follow up once, personally, with anything these links cannot fix — no newsletter, no spam.',
      );
      return;
    }
    setEmailState('saving');
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: TOOL,
    });
    if (saved) setLeadThrottle(TOOL);
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: TOOL });
    if (saved) pingLeadAlert('UTM Builder', label, `${rows.length} link${rows.length === 1 ? '' : 's'} · ${cSource}/${cMedium}`);
    if (saved) postLeadToBrevo({ email: em, source: TOOL, domain: label, score: 0, grade: '—' });
    setEmailState('done');
    setEmailNote(
      saved
        ? 'Thanks — the studio may follow up once, personally, with anything these links cannot fix — no newsletter, no spam.'
        : 'Your email could not be saved just now — the links and the free PDF above are yours regardless.',
    );
  };

  // Post-submission actions — the link sheet in hand, instantly. The
  // visitor asked for it by email, and email is slow and costs a send
  // on the free plan, so the file itself is offered right here instead:
  // download it, share it with a colleague, or print it. Nothing here
  // runs on its own — every action waits for the visitor's tap.
  const downloadSheet = async (rows: Array<{ base: string; url: string }>) => {
    await downloadPdf(buildUtmReport(rows));
    trackEvent('report_exported', { tool: TOOL, format: 'pdf' });
  };

  const emailForm = (rows: Array<{ base: string; url: string }>) => (
    <div className="glass mt-6 rounded-lg p-6">
      <h3 className="h-display text-lg">Want the link sheet in your inbox too?</h3>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
        The PDF above downloads free — no email needed. Leave yours only if you want the
        studio to follow up once, personally, with anything these links cannot fix.
        Nothing automatic is sent to your inbox.
      </p>
      {/* Honeypot — off-screen, aria-hidden, never stored. */}
      <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
        <label>
          Leave this field empty
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="utm-email">Email for the full link sheet</label>
        <input
          id="utm-email"
          type="email"
          className="input-dark flex-1"
          placeholder="you@your-store.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void emailLinkSheet(rows); }}
        />
        <button
          type="button"
          onClick={() => void emailLinkSheet(rows)}
          disabled={emailState === 'saving'}
          className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {emailState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
          {emailState === 'done' ? 'Thanks — noted' : 'Email me the link sheet'}
        </button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        One personal follow-up at most, nothing else unless you ask — and no automatic
        email is sent. Reply &apos;stop&apos; to any email and we stop.
      </p>
      {emailNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{emailNote}</p>}
      {emailState === 'done' && (
        <div className="mt-5 border-t border-slate-800 pt-5">
          <h4 className="h-display text-base">Your link sheet is ready</h4>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            Download it, share it with a colleague, or print it — right here, no waiting.
          </p>
          <ReportShareButtons
            report={buildUtmReport(rows)}
            filename={`${reportFileStem(TOOL)}.pdf`}
            shareTitle="UTM Campaign Links"
            shareText="My UTM link sheet from SyncOps Studio"
            summaryBullets={rows.map((r) => r.url)}
            copyNote="Link sheet copied — paste it anywhere."
            shareUnavailableNote="Sharing is not available in this browser — the free PDF above still downloads."
            printUnavailableNote="Printing is not available in this browser — the free PDF above still downloads."
            leadingButton={
              <button
                type="button"
                onClick={() => void downloadSheet(rows)}
                className="btn-ghost inline-flex items-center gap-1.5"
              >
                <Download className="h-4 w-4" /> Download PDF
              </button>
            }
          />
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · utm builder
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">UTM builder for ecommerce campaigns</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Google&apos;s own builder makes one link at a time with no memory of your channels.
          This one carries the source/medium pairs GA4 actually groups by, enforces the
          lowercase discipline that keeps reports clean, and builds a whole campaign&apos;s
          links in bulk.
        </p>

        <div className="mt-8 flex gap-2">
          {(['single', 'bulk'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => { markStarted(); setMode(m); }}
              className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                mode === m ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/70' : 'border border-slate-700 text-slate-300 hover:border-slate-500'
              }`}
            >
              {m === 'single' ? 'Single link' : 'Bulk mode'}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-5">
          <div className="glass rounded-lg p-6 lg:col-span-2">
            <label htmlFor="utm-preset" className="label-dark block">Channel preset</label>
            <select id="utm-preset" className="input-dark" value={presetId} onChange={(e) => pickPreset(e.target.value)}>
              {UTM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
              <option value={CUSTOM_PRESET.id}>Custom — your own values</option>
            </select>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">{preset.hint}</p>

            {mode === 'single' ? (
              <>
                <label htmlFor="utm-base" className="label-dark mt-5 block">Landing page URL</label>
                <input id="utm-base" className="input-dark" value={base} onChange={(e) => { markStarted(); setBase(e.target.value); }} />
              </>
            ) : (
              <>
                <label htmlFor="utm-bases" className="label-dark mt-5 block">Landing page URLs — one per line</label>
                <textarea id="utm-bases" className="input-dark min-h-28" value={bulkBases} onChange={(e) => { markStarted(); setBulkBases(e.target.value); }} />
              </>
            )}

            <div className="mt-5 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <div>
                <label htmlFor="utm-source" className="label-dark block">Source</label>
                <input id="utm-source" className="input-dark" value={source} onChange={(e) => { markStarted(); setPresetId(CUSTOM_PRESET.id); setSource(e.target.value); }} />
              </div>
              <div>
                <label htmlFor="utm-medium" className="label-dark block">Medium</label>
                <input id="utm-medium" className="input-dark" value={medium} onChange={(e) => { markStarted(); setPresetId(CUSTOM_PRESET.id); setMedium(e.target.value); }} />
              </div>
            </div>

            <label htmlFor="utm-campaign" className="label-dark mt-5 block">Campaign</label>
            <input id="utm-campaign" className="input-dark" value={campaign} onChange={(e) => { markStarted(); setPresetId(CUSTOM_PRESET.id); setCampaign(e.target.value); }} />

            {/* Term and content apply in both modes — single and bulk
                build the same parameters, so the fields are shared. */}
            <div className="mt-5 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
              <div>
                <label htmlFor="utm-term" className="label-dark block">Term (optional)</label>
                <input id="utm-term" className="input-dark" value={term} onChange={(e) => { markStarted(); setTerm(e.target.value); }} />
              </div>
              <div>
                <label htmlFor="utm-content" className="label-dark block">Content (optional)</label>
                <input id="utm-content" className="input-dark" value={content} onChange={(e) => { markStarted(); setContent(e.target.value); }} />
              </div>
            </div>

            <label className="mt-5 flex cursor-pointer items-center gap-2.5 text-sm text-slate-300">
              <input type="checkbox" checked={lower} onChange={(e) => setLower(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
              Force lowercase (GA4 is case-sensitive — Facebook ≠ facebook in reports)
            </label>
          </div>

          <div className="lg:col-span-3">
            {mode === 'single' ? (
              <div className="glass rounded-lg p-6">
                <h2 className="h-display text-lg">Your link</h2>
                {singleBaseError ? (
                  <p className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 text-sm leading-relaxed text-rose-200">{singleBaseError}</p>
                ) : (
                  <p className="mt-4 break-all rounded-lg border border-slate-800 bg-slate-900/60 p-4 font-mono text-sm text-cyan-200">
                    {singleUrl || 'Add a landing page URL to build your link.'}
                  </p>
                )}
                <button type="button" disabled={!singleUrl} onClick={() => copy(singleUrl, 'single')} className="btn-primary mt-4 inline-flex items-center gap-1.5 disabled:opacity-50">
                  {copied === 'single' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === 'single' ? 'Copied' : 'Copy link'}
                </button>
                {singleUrl && (
                  <Link to={`/tools/qr-generator?url=${encodeURIComponent(singleUrl)}`} className="btn-ghost ml-2 mt-4 inline-flex items-center gap-1.5">
                    Make a QR code for this link
                  </Link>
                )}
                {singleUrl && (
                  <ExportButtons
                    tool={TOOL}
                    onPdf={() => downloadPdf(buildUtmReport([{ base, url: singleUrl }]))}
                    onCsv={() => {
                      downloadCsvFile(
                        `${reportFileStem(TOOL)}.csv`,
                        ['landing_url', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'full_url'],
                        [[base, cSource, cMedium, cCampaign, cTerm, cContent, singleUrl]],
                      );
                      if (!completed.current) {
                        completed.current = true;
                        trackEvent('tool_completed', { tool: TOOL });
                      }
                    }}
                    onCopy={async () => {
                      await copyText(plainSummary(buildUtmReport([{ base, url: singleUrl }]), [singleUrl]));
                    }}
                  />
                )}
                {singleUrl && emailForm([{ base, url: singleUrl }])}
              </div>
            ) : (
              <div className="glass rounded-lg p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="h-display text-lg">
                    {validBulkRows.length} link{validBulkRows.length === 1 ? '' : 's'}
                    {bulkBadCount > 0 && (
                      <span className="ml-2 text-sm font-normal text-rose-300">
                        · {bulkBadCount} line{bulkBadCount === 1 ? '' : 's'} could not be built — see below
                      </span>
                    )}
                  </h2>
                  <div className="flex gap-2">
                    <button type="button" disabled={validBulkRows.length === 0} onClick={() => copy(validBulkRows.map((r) => r.url).join('\n'), 'all')} className="btn-ghost inline-flex items-center gap-1.5 disabled:opacity-50">
                      {copied === 'all' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Copy all
                    </button>
                    <button type="button" disabled={validBulkRows.length === 0} onClick={downloadCsv} className="btn-primary inline-flex items-center gap-1.5 disabled:opacity-50">
                      <Download className="h-4 w-4" /> CSV
                    </button>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {bulkRows.map((r, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
                      {r.error ? (
                        <div className="min-w-0 flex-1">
                          <p className="break-all font-mono text-xs leading-relaxed text-slate-400">{r.base}</p>
                          <p className="mt-1 text-xs leading-relaxed text-rose-300">{r.error}</p>
                        </div>
                      ) : (
                        <>
                          <p className="min-w-0 flex-1 break-all font-mono text-xs leading-relaxed text-cyan-200">{r.url}</p>
                          <button type="button" onClick={() => copy(r.url, `row-${i}`)} className="shrink-0 rounded-md border border-slate-700 p-2.5 text-slate-300 transition-colors hover:border-cyan-600" aria-label="Copy this link">
                            {copied === `row-${i}` ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                  {bulkRows.length === 0 && <p className="text-sm text-slate-400">Add at least one landing page URL.</p>}
                </div>
                {validBulkRows.length > 0 && (
                  <ExportButtons
                    tool={TOOL}
                    onPdf={() => downloadPdf(buildUtmReport(validBulkRows))}
                    onCopy={async () => {
                      await copyText(
                        plainSummary(buildUtmReport(validBulkRows), validBulkRows.slice(0, 10).map((r) => r.url)),
                      );
                    }}
                  />
                )}
                {validBulkRows.length > 0 && emailForm(validBulkRows)}
              </div>
            )}

            <div className="glass mt-6 rounded-lg p-6">
              <h2 className="h-display text-lg">The naming rules that keep GA4 clean</h2>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-400">
                <li>Always lowercase: GA4 treats <em>Facebook</em> and <em>facebook</em> as two different sources.</li>
                <li>Underscores, never spaces: spaces become %20 in URLs and fragment your reports.</li>
                <li>Use the mediums GA4 groups by — <em>cpc</em> for paid search, <em>paid_social</em> for paid social, <em>email</em>, <em>social</em> for organic — invented mediums land in “Unassigned”.</li>
                <li>Name the campaign once and never rename it mid-flight; a rename splits one campaign into two report rows.</li>
                <li>Never put personal data (emails, names) in UTM values — they are visible to anyone who sees the link.</li>
              </ul>
            </div>
          </div>
        </div>

        <ToolCta servicePath="/services/analytics" serviceLabel="See Analytics & Pixel Setup" />
      </main>
      <Footer />
    </div>
  );
}
