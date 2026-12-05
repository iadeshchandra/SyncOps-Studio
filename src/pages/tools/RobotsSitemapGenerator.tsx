import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Download, Loader2, Mail, Plus, Trash2 } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import ReportShareButtons from '../../components/ReportShareButtons';
import { copyText, downloadPdf, reportFileStem } from '../../lib/report';
import {
  analyseRobotsSitemap,
  blockedUrls,
  buildRobotsReport,
  buildRobotsTxt,
  buildSitemapXml,
  parseUrlList,
  robotsLeadLabel,
  siteHostFromList,
  SITEMAP_MAX_URLS,
  SITEMAP_PROTOCOL_LIMIT_MB,
  SITEMAP_PROTOCOL_LIMIT_URLS,
  type RobotsRule,
} from '../../lib/robotsSitemap';

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays
 *  'robots-sitemap-generator' for analytics). */
const SOURCE = 'robots-sitemap-generator';

function newRuleId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : `r${Math.random().toString(36).slice(2, 8)}`;
}

/** Download a generated file, free and ungated — the files are the
 *  tool's core output, so they never wait behind the email form. */
function downloadFile(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export default function RobotsSitemapGenerator() {
  useConfigPageMeta('toolRobotsSitemapGenerator');

  const [rules, setRules] = useState<RobotsRule[]>([
    { id: newRuleId(), userAgent: '*', type: 'disallow', path: '/private/' },
  ]);
  const [sitemapUrl, setSitemapUrl] = useState('');
  const [urlText, setUrlText] = useState('');
  // The host this sitemap belongs to, typed by the visitor — empty
  // means "read it from the first usable address in the list".
  const [host, setHost] = useState('');
  const [copied, setCopied] = useState<'robots' | 'sitemap' | null>(null);
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the gate then behaves exactly as normal (PDF downloads,
  // same note) but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [gateState, setGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(SOURCE) ? 'done' : 'idle',
  );
  const [gateNote, setGateNote] = useState(() => (hasLeadThrottle(SOURCE) ? ALREADY_SENT_NOTE : ''));
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);

  const list = useMemo(() => parseUrlList(urlText), [urlText]);
  const used = useMemo(() => list.valid.slice(0, SITEMAP_MAX_URLS), [list]);
  const capped = list.valid.length - used.length;
  const derivedHost = useMemo(() => siteHostFromList(used), [used]);
  const effectiveHost = host.trim() || derivedHost;

  const sitemapUrlValid = useMemo(() => {
    const v = sitemapUrl.trim();
    if (!v) return true;
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, [sitemapUrl]);

  const robotsTxt = useMemo(
    () => buildRobotsTxt(rules, sitemapUrlValid ? sitemapUrl : ''),
    [rules, sitemapUrl, sitemapUrlValid],
  );
  const sitemapXml = useMemo(() => buildSitemapXml(used), [used]);
  const blocked = useMemo(() => blockedUrls(used, rules), [used, rules]);
  const checks = useMemo(
    () => analyseRobotsSitemap(list, rules, effectiveHost, capped),
    [list, rules, effectiveHost, capped],
  );
  const report = useMemo(
    () => buildRobotsReport(list, rules, effectiveHost, checks, robotsTxt, sitemapXml),
    [list, rules, effectiveHost, checks, robotsTxt, sitemapXml],
  );
  const label = useMemo(
    () => robotsLeadLabel(effectiveHost, used.length, blocked.length),
    [effectiveHost, used.length, blocked.length],
  );

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'robots-sitemap-generator' });
    }
  };

  useEffect(() => {
    if (used.length > 0 && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: 'robots-sitemap-generator' });
    }
  }, [used.length]);

  const updateRule = (id: string, patch: Partial<RobotsRule>) => {
    markStarted();
    setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };
  const removeRule = (id: string) => {
    setRules((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : rs));
  };
  const addRule = () => {
    markStarted();
    setRules((rs) => [...rs, { id: newRuleId(), userAgent: '*', type: 'disallow', path: '' }]);
  };

  const copyFile = async (which: 'robots' | 'sitemap') => {
    await copyText(which === 'robots' ? robotsTxt : sitemapXml);
    setCopied(which);
    window.setTimeout(() => setCopied((c) => (c === which ? null : c)), 2000);
    trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: which === 'robots' ? 'robots-copy' : 'sitemap-copy' });
  };

  // The gated PDF — the same capture the OG Preview Generator and the
  // Image Compressor use: an email unlocks the branded PDF, and the
  // lead is saved with the findings in plain words
  // (the pixel-auditor-scan pattern). The generated files themselves
  // are never gated: they copy and download free above.
  const gatedPdf = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(ALREADY_SENT_NOTE);
      return;
    }
    // Honeypot tripped, or submitted faster than a person could read
    // the form — same branch, same invisible behaviour.
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped: the normal success behaviour (the PDF is the
      // visitor's either way), but no lead is saved and nothing is
      // posted anywhere — a bot should not learn it was caught.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this list could not say — no newsletter, no spam.',
      );
      return;
    }
    setGateState('saving');
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: 'robots-sitemap-generator', source: SOURCE });
    if (saved) pingLeadAlert('Robots & Sitemap Generator', label, checks.filter((c) => c.level !== 'ok').map((c) => c.title).slice(0, 3).join(' · ') || 'Files built');
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(report);
    trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this list could not say — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const summaryBullets = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => `${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`);
  const shareBullets =
    summaryBullets.length > 0
      ? summaryBullets
      : [`${used.length} URLs in the sitemap${blocked.length === 0 ? ', none blocked by robots.txt' : `, ${blocked.length} blocked by robots.txt`}.`];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · robots &amp; sitemap
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Your robots.txt and sitemap, from a pasted list</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Write the robots rules, paste your page addresses, and download both files — with the
          cross-check that catches a page your sitemap lists and your robots rules block.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-amber-200/90">
          This page never crawls your site — you paste the URLs, it builds the files.
        </p>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          A real crawl would check each URL returns 200 — this tool cannot do that. It checks
          the list you give it, against the rules you write here.
        </p>

        {/* ---- Robots rules ---- */}
        <section className="glass mt-10 rounded-lg p-6" aria-label="Robots rules">
          <h2 className="h-display text-lg">1 · The robots rules</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            One row per rule: which crawler it is for, whether the path is allowed or blocked.
            The file below updates as you type.
          </p>
          <div className="mt-5 space-y-3">
            {rules.map((rule) => (
              <div key={rule.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <label className="sr-only" htmlFor={`rs-agent-${rule.id}`}>User-agent for this rule</label>
                <input
                  id={`rs-agent-${rule.id}`}
                  type="text"
                  className="input-dark sm:w-40"
                  placeholder="*"
                  value={rule.userAgent}
                  onChange={(e) => updateRule(rule.id, { userAgent: e.target.value })}
                />
                <label className="sr-only" htmlFor={`rs-type-${rule.id}`}>Allow or Disallow</label>
                <select
                  id={`rs-type-${rule.id}`}
                  className="input-dark sm:w-40"
                  value={rule.type}
                  onChange={(e) => updateRule(rule.id, { type: e.target.value as 'allow' | 'disallow' })}
                >
                  <option value="disallow">Disallow</option>
                  <option value="allow">Allow</option>
                </select>
                <label className="sr-only" htmlFor={`rs-path-${rule.id}`}>Path for this rule</label>
                <input
                  id={`rs-path-${rule.id}`}
                  type="text"
                  className="input-dark flex-1"
                  placeholder="/private/"
                  value={rule.path}
                  onChange={(e) => updateRule(rule.id, { path: e.target.value })}
                />
                <button
                  type="button"
                  onClick={() => removeRule(rule.id)}
                  disabled={rules.length === 1}
                  className="btn-ghost inline-flex items-center gap-1.5 disabled:opacity-40"
                  aria-label="Remove this rule"
                >
                  <Trash2 className="h-4 w-4" /> Remove
                </button>
              </div>
            ))}
          </div>
          <button type="button" onClick={addRule} className="btn-ghost mt-4 inline-flex items-center gap-1.5">
            <Plus className="h-4 w-4" /> Add a rule
          </button>
          <div className="mt-5">
            <label htmlFor="rs-sitemap-url" className="label-dark block">Sitemap address, for the Sitemap line (optional)</label>
            <input
              id="rs-sitemap-url"
              type="text"
              className="input-dark mt-1 w-full"
              placeholder="https://example.com/sitemap.xml"
              value={sitemapUrl}
              onChange={(e) => { markStarted(); setSitemapUrl(e.target.value); }}
            />
            {!sitemapUrlValid && (
              <p className="mt-2 text-sm leading-relaxed text-rose-300">
                That is not a full address — the Sitemap line is left out until it starts with https://.
              </p>
            )}
          </div>

          <h3 className="h-display mt-6 text-base">robots.txt</h3>
          <pre className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-900/60 p-4 font-mono text-sm leading-relaxed text-slate-200">
            {robotsTxt || 'Add a rule above and the file builds itself.'}
          </pre>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copyFile('robots')}
              className="btn-primary inline-flex items-center gap-2"
            >
              <Copy className="h-4 w-4" /> {copied === 'robots' ? 'Copied' : 'Copy robots.txt'}
            </button>
            <button
              type="button"
              onClick={() => { downloadFile('robots.txt', robotsTxt, 'text/plain'); trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: 'robots-download' }); }}
              className="btn-ghost inline-flex items-center gap-2"
            >
              <Download className="h-4 w-4" /> Download robots.txt
            </button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Both files are free — no email needed. They are yours either way.
          </p>
        </section>

        {/* ---- Sitemap list ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Sitemap URL list">
          <h2 className="h-display text-lg">2 · The sitemap list</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Paste your page addresses, one per line. The file builds itself from the list — the
            protocol allows {SITEMAP_PROTOCOL_LIMIT_URLS.toLocaleString()} URLs and {SITEMAP_PROTOCOL_LIMIT_MB} MB per
            file; this first version takes the first {SITEMAP_MAX_URLS.toLocaleString()} and says so when the list is longer.
          </p>
          <div className="mt-5">
            <label htmlFor="rs-host" className="label-dark block">Your site (the host this sitemap belongs to)</label>
            <input
              id="rs-host"
              type="text"
              className="input-dark mt-1 w-full"
              placeholder={derivedHost ?? 'example.com'}
              value={host}
              onChange={(e) => { markStarted(); setHost(e.target.value); }}
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Left blank, it is read from the first usable address in your list
              {derivedHost ? ` — ${derivedHost}` : ''}. A sitemap belongs to one host; addresses on
              another host are flagged below, not silently kept.
            </p>
          </div>
          <div className="mt-5">
            <label htmlFor="rs-urls" className="label-dark block">Page addresses, one per line</label>
            <textarea
              id="rs-urls"
              className="input-dark mt-1 min-h-44 w-full font-mono text-sm"
              placeholder={'https://example.com/\nhttps://example.com/about\nhttps://example.com/pricing'}
              value={urlText}
              onChange={(e) => { markStarted(); setUrlText(e.target.value); }}
            />
            <p className="mt-2 text-sm leading-relaxed text-slate-400" aria-live="polite">
              {list.totalLines === 0
                ? 'No addresses pasted yet.'
                : `${used.length} address${used.length === 1 ? '' : 'es'} in the sitemap${list.invalid.length > 0 ? ` · ${list.invalid.length} line${list.invalid.length === 1 ? '' : 's'} skipped` : ''}${list.duplicates > 0 ? ` · ${list.duplicates} duplicate${list.duplicates === 1 ? '' : 's'} removed` : ''}${capped > 0 ? ` · ${capped} beyond the ${SITEMAP_MAX_URLS.toLocaleString()}-URL cap, not included` : ''}.`}
            </p>
          </div>

          <h3 className="h-display mt-6 text-base">sitemap.xml</h3>
          <pre className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-800 bg-slate-900/60 p-4 font-mono text-sm leading-relaxed text-slate-200">
            {used.length > 0 ? sitemapXml : 'Paste a list above and the file builds itself.'}
          </pre>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copyFile('sitemap')}
              className="btn-primary inline-flex items-center gap-2"
            >
              <Copy className="h-4 w-4" /> {copied === 'sitemap' ? 'Copied' : 'Copy sitemap.xml'}
            </button>
            <button
              type="button"
              onClick={() => { downloadFile('sitemap.xml', sitemapXml, 'application/xml'); trackEvent('report_exported', { tool: 'robots-sitemap-generator', format: 'sitemap-download' }); }}
              className="btn-ghost inline-flex items-center gap-2"
            >
              <Download className="h-4 w-4" /> Download sitemap.xml
            </button>
          </div>
        </section>

        {/* ---- Cross-check ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Robots cross-check">
          <h2 className="h-display text-lg">3 · Does robots.txt block anything in your sitemap?</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Each address in the sitemap, checked against the robots rules on this page — the
            longest matching rule decides, and Allow wins a tie.
          </p>
          {list.valid.length === 0 ? (
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Paste a list above to run the cross-check.
            </p>
          ) : blocked.length > 0 ? (
            <ul className="mt-5 space-y-4">
              {blocked.map((b) => (
                <li key={b.url} className="rounded-lg border border-rose-900/60 bg-rose-950/30 p-4">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-rose-950 px-2 py-0.5 text-xs font-semibold text-rose-300">Fix now</span>
                    <span className="font-mono text-sm font-semibold break-all text-slate-100">{b.url}</span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">
                    robots.txt blocks this page but your sitemap lists it — search engines will
                    ignore it in the sitemap.
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">
                    Blocked by {b.rule.type === 'disallow' ? 'Disallow' : 'Allow'}: {b.rule.path || '(empty path)'}{' '}
                    (User-agent: {b.rule.userAgent || '*'}).
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-100">Fix first: </span>
                    remove it from the sitemap, or open it in robots.txt.
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-slate-300">
              <span className="rounded-full bg-emerald-950 px-2 py-0.5 text-xs font-semibold text-emerald-300">Good</span>
              Nothing in the sitemap is blocked — all {used.length} address{used.length === 1 ? '' : 'es'} pass your robots rules.
            </p>
          )}
        </section>

        {/* ---- Checks ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Checks">
          <h2 className="h-display text-lg">What to fix first</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            Each check says what it means and what to fix first — in the order to fix them.
          </p>
          <ul className="mt-5 space-y-4">
            {checks.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      c.level === 'error'
                        ? 'rounded-full bg-rose-950 px-2 py-0.5 text-xs font-semibold text-rose-300'
                        : c.level === 'warning'
                          ? 'rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300'
                          : 'rounded-full bg-emerald-950 px-2 py-0.5 text-xs font-semibold text-emerald-300'
                    }
                  >
                    {c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good'}
                  </span>
                  <span className="font-semibold text-slate-100">{c.title}</span>
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{c.meaning}</p>
                {c.fix && (
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-100">Fix first: </span>{c.fix}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* ---- Gated PDF ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Full report">
          <h3 className="h-display text-lg">The full comparison, as a PDF</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Both files, every check with its fix, and which pages robots.txt blocks — in one
            branded document you can hand to a developer or a colleague. It downloads the
            moment you give an email — the email lets the studio follow up once, personally,
            with anything this list could not say.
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
            <label className="sr-only" htmlFor="rs-email">Email for the full report</label>
            <input
              id="rs-email"
              type="email"
              className="input-dark flex-1"
              placeholder="you@your-store.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void gatedPdf(); }}
            />
            <button
              type="button"
              onClick={() => void gatedPdf()}
              disabled={gateState === 'saving'}
              className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
            >
              {gateState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {gateState === 'done' ? 'Download the PDF again' : 'Email me the full report'}
            </button>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            We&apos;ll email nothing beyond this report and one personal follow-up — and
            nothing else unless you ask. Reply &apos;stop&apos; to any email and we stop.
          </p>
          {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
          {gateState === 'done' && (
            <ReportShareButtons
              report={report}
              filename={`${reportFileStem('robots-sitemap-generator')}.pdf`}
              summaryBullets={shareBullets}
              shareTitle="Robots.txt & Sitemap Report"
              shareText="My robots.txt and sitemap report from SyncOps Studio"
            />
          )}
        </section>

        <div className="glass mt-6 rounded-lg p-6">
          <h2 className="h-display text-lg">What this tool cannot do</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            It never crawls your site, so it cannot check that each address returns 200, is
            indexed, or is the canonical version of the page — a list it was given is all it
            can judge. It reads every rule on this page for the cross-check; a real crawler
            only follows the rules for its own user-agent. And it cannot see your noindex
            pages, your canonical tags, or whether the sitemap you already have matches the
            one it builds. The Deep Test crawls the live site for real: every address
            checked live, plus the tags, schema and social pixels the list cannot see.
          </p>
        </div>

        <ToolCta servicePath="/services/deep-test" serviceLabel="See Deep Test for AI-Built Apps" />
      </main>
      <Footer />
    </div>
  );
}
