import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Chrome,
  HelpCircle,
  Loader2,
  Mail,
  Radar,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import RelatedNotes from '../../components/RelatedNotes';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import {
  PIXEL_AUDITOR_COVERAGE,
  PIXEL_AUDITOR_EVENTS,
  PIXEL_AUDITOR_HONEST_COPY,
  PIXEL_AUDITOR_SIGNATURE_COUNT,
  SOURCE_SCAN_LABEL,
} from '../../data/tools';
import {
  extractGtmIds,
  fetchContainer,
  fetchHomepage,
  normaliseSiteUrl,
  scanTracking,
  type ScanOutcome,
  type SignalFinding,
} from '../../lib/trackingChecker';
import { saveLead } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';

const TOOL = 'pixel-auditor';
const LAUNCH_SOURCE = 'pixel-auditor-launch';

const STATE_META = {
  found: { icon: CheckCircle2, label: 'Found in source', cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200' },
  'not-found': { icon: XCircle, label: 'Not found in source', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-200' },
  unknown: { icon: HelpCircle, label: "Couldn't check", cls: 'border-slate-500/30 bg-slate-400/10 text-slate-300' },
} as const;

function FindingRow({ f }: { f: SignalFinding }) {
  const meta = STATE_META[f.state];
  const Icon = meta.icon;
  return (
    <li className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-white">{f.label}</span>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
          <Icon className="h-3 w-3" /> {meta.label}
        </span>
        {f.ids.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {f.ids.map((id) => (
              <code key={id} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[11px] text-cyan-200">{id}</code>
            ))}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{f.evidence}</p>
    </li>
  );
}

export default function PixelAuditor() {
  useConfigPageMeta('toolPixelAuditor');

  /* ---- quick source scan (the Tracking Checker's engine, URL mode) ---- */
  const [site, setSite] = useState('');
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [target, setTarget] = useState('');

  /* ---- launch list ---- */
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the form then behaves exactly as normal (same thank-you)
  // but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [joinState, setJoinState] = useState<'idle' | 'saving' | 'done'>('idle');
  const [joinNote, setJoinNote] = useState('');

  const started = useRef(false);
  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: TOOL });
    }
  };

  const runScan = async () => {
    markStarted();
    const norm = normaliseSiteUrl(site);
    if (!norm) {
      setError('That does not look like a website address — try something like your-store.com');
      return;
    }
    setError(null);
    setBlocked(false);
    setOutcome(null);
    setRunning(true);
    setStep(0);
    try {
      const cached = sessionStorage.getItem(`syncops_auditor_scan_${norm.host}`);
      if (cached) {
        setOutcome(JSON.parse(cached) as ScanOutcome);
        setTarget(norm.host);
        trackEvent('tool_completed', { tool: TOOL });
        return;
      }
      const home = await fetchHomepage(norm.url);
      setStep(1);
      let container: string | null = null;
      let gtmUsed = '';
      if (home) {
        const ids = extractGtmIds(home.text);
        if (ids.length > 0) {
          gtmUsed = ids[0];
          container = await fetchContainer(ids[0]);
        }
      }
      setStep(2);
      const sources: string[] = [];
      if (home) sources.push(`homepage (read ${home.via})`);
      if (container) sources.push(`published GTM container ${gtmUsed}`);
      if (!home && !container) {
        setBlocked(true);
        return;
      }
      const o = scanTracking(home?.text ?? null, container, sources);
      try {
        sessionStorage.setItem(`syncops_auditor_scan_${norm.host}`, JSON.stringify(o));
      } catch {
        /* cache is a courtesy, not a requirement */
      }
      setOutcome(o);
      setTarget(norm.host);
      trackEvent('tool_completed', { tool: TOOL });
    } finally {
      setRunning(false);
    }
  };

  const joinLaunchList = async () => {
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setJoinNote('Enter a valid email and you are on the list — one announcement when the auditor launches, nothing else.');
      return;
    }
    if (trap.trim()) {
      // Honeypot tripped: normal success behaviour, but no lead is
      // saved and nothing is posted anywhere — a bot should not learn
      // it was caught.
      setJoinState('done');
      setJoinNote('You are on the launch list. One email when the Pixel Auditor reaches the Chrome Web Store — no newsletter, no spam.');
      return;
    }
    setJoinState('saving');
    const normSite = website.trim() ? normaliseSiteUrl(website) : null;
    const label = normSite ? normSite.host : 'Pixel Auditor launch list';
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: LAUNCH_SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: TOOL, source: LAUNCH_SOURCE });
    if (saved) pingLeadAlert('Pixel Auditor launch list', label, 'Wants the launch announcement email');
    if (saved) postLeadToBrevo({ email: em, source: LAUNCH_SOURCE, domain: label, score: 0, grade: '—' });
    setJoinState('done');
    setJoinNote(
      saved
        ? 'You are on the launch list. One email when the Pixel Auditor reaches the Chrome Web Store — no newsletter, no spam.'
        : 'Your email could not be saved just now — try again in a moment. (Nothing was recorded.)',
    );
  };

  const found = outcome?.findings.filter((f) => f.state === 'found') ?? [];
  const notFound = outcome?.findings.filter((f) => f.state === 'not-found') ?? [];
  const unknown = outcome?.findings.filter((f) => f.state === 'unknown') ?? [];
  const scanSteps = ['Reading the homepage source', 'Reading the published GTM container', 'Matching tracking signatures in the source'];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · pixel auditor
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Every pixel and tag on a page — seen from inside the browser</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          The SyncOps Pixel Auditor is a free Chrome extension that audits the page you are
          looking at, in your own browser: which pixels and tags are really installed, the IDs
          they carry, the events they fire, and the ones installed twice. No server reads your
          site from outside and guesses — the audit happens where the tags actually run.
        </p>
        <p className="telemetry mt-3">Free · Chrome extension · Collects no data</p>

        {/* ---- the coverage panel ---- */}
        <section className="glass mt-10 rounded-lg p-6" aria-label="What the auditor recognises">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="h-display text-lg">What the auditor recognises</h2>
            <p className="telemetry">{PIXEL_AUDITOR_SIGNATURE_COUNT} signatures · six families</p>
          </div>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Detection combines three signals — the page globals a library sets, the script URLs
            it loads from, and the requests visible in the page&apos;s own resource log — so a
            pixel is caught even when a tag manager wraps its global. Every result shows which
            signals proved it.
          </p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PIXEL_AUDITOR_COVERAGE.map((group) => (
              <div key={group.category} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                <p className="telemetry">
                  {group.category} · {group.category === 'Tag managers' ? 'containers + 1 signature' : `${group.signatureCount} signatures`}
                </p>
                <ul className="mt-3 space-y-1.5">
                  {group.entries.map((e) => (
                    <li key={e.name} className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="text-slate-200">{e.name}</span>
                      <code className="font-mono text-[11px] text-cyan-200">{e.identifier}</code>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            Google Tag Manager containers are detected as infrastructure (container IDs), not
            counted among the {PIXEL_AUDITOR_SIGNATURE_COUNT} signatures. Anything a page loads
            that matches no signature is still listed by hostname as an unidentified third-party
            script — listed, never guessed at.
          </p>
        </section>

        {/* ---- quick source scan ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Quick source scan">
          <h2 className="h-display text-lg">Try it now — the quick source scan</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Enter your site and this scan reads its publicly served code — the homepage source
            and the published GTM container — for the pixel and tag IDs sitting in it. It is the
            same engine as the studio&apos;s{' '}
            <Link to="/tools/tracking-checker" className="font-semibold text-cyan-300 hover:text-cyan-200">
              Tracking Checker
            </Link>
            , pointed at one question: what is in the source?
          </p>
          <div className="mt-4 rounded-lg border border-cyan-400/25 bg-cyan-400/[0.06] p-4">
            <p className="text-sm leading-relaxed text-slate-200">{SOURCE_SCAN_LABEL}</p>
          </div>

          <div className="mt-5">
            <label htmlFor="pa-site" className="label-dark block">Your website</label>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <input
                id="pa-site"
                className="input-dark flex-1"
                placeholder="your-store.com"
                value={site}
                onChange={(e) => { markStarted(); setSite(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void runScan(); }}
              />
              <button type="button" onClick={() => void runScan()} disabled={running} className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50">
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Run the source scan
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              One read of your public homepage and container, nothing stored on our side. Some
              sites block outside readers — if yours does, the scan says so rather than guessing.
            </p>
          </div>

          {error && (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 p-3 text-sm text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {running && (
            <ol className="mt-5 space-y-2">
              {scanSteps.map((s, i) => (
                <li key={s} className={`flex items-center gap-2 text-sm ${i <= step ? 'text-slate-200' : 'text-slate-400'}`}>
                  {i < step ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : i === step ? (
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                  ) : (
                    <span className="h-4 w-4 rounded-full border border-slate-700" />
                  )}
                  {s}
                </li>
              ))}
            </ol>
          )}

          {blocked && !running && (
            <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-100">
              <strong>We couldn&apos;t read that site just now.</strong> Some sites block outside
              readers, and the free relays this scan uses are sometimes busy — that is a limit of
              a source read, not a verdict on your tracking. The full audit in your own browser
              has no such limit, because nothing is read from outside.
            </div>
          )}

          {outcome && outcome.shellOnly && (
            <div className="mt-5 rounded-lg border border-amber-400/30 bg-amber-400/10 p-5">
              <h3 className="h-display text-base text-amber-100">Your site loads its tracking with JavaScript</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-200">
                We read the homepage source for {target}, and it is an app shell — tracking is
                injected after the page loads, so static source cannot show it. That is common
                (this studio&apos;s own site works the same way) and it is not a fault — but a
                source-only read would invent a verdict, so this scan reports none. This is
                exactly the gap the full audit closes: in your browser, injected tags are simply
                there to be seen.
              </p>
              <p className="mt-3 text-xs leading-relaxed text-slate-400">{SOURCE_SCAN_LABEL}</p>
            </div>
          )}

          {outcome && !outcome.shellOnly && (
            <div className="mt-6">
              <h3 className="h-display text-base">Source scan — {target}</h3>
              <p className="mt-1 text-xs text-slate-400">Read: {outcome.sourcesRead.join(' · ')}</p>

              {outcome.duplicates.length > 0 && (
                <div className="mt-4 space-y-2">
                  {outcome.duplicates.map((d) => (
                    <p key={d} className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm leading-relaxed text-amber-100">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {d}
                    </p>
                  ))}
                </div>
              )}

              {[
                ['Found in the source', found],
                ['Not found in the source', notFound],
                ["Couldn't check", unknown],
              ].map(
                ([title, list]) =>
                  (list as SignalFinding[]).length > 0 && (
                    <div key={title as string} className="mt-6">
                      <h4 className="h-display text-sm">{title as string}</h4>
                      <ul className="mt-3 space-y-2">
                        {(list as SignalFinding[]).map((f) => (
                          <FindingRow key={f.id} f={f} />
                        ))}
                      </ul>
                    </div>
                  ),
              )}

              <p className="mt-5 text-xs leading-relaxed text-slate-500">
                IDs above are read from the served source and the published container only.
                &ldquo;Not found in the source&rdquo; means exactly that — a tag can still be
                installed and firing at runtime. No score is given: a source read is not an audit.
              </p>
            </div>
          )}
        </section>

        {/* ---- the full audit ---- */}
        <section className="mt-10" aria-label="The full audit in your browser">
          <h2 className="h-display text-2xl">What the full audit adds</h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-slate-400">
            The extension audits the rendered page — after tag managers, consent tools and app
            injectors have done their work — which is the page your visitors actually get.
          </p>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                title: 'Found, missing, and the exact IDs',
                body: 'Every recognised tag with the pixel and container IDs it is running — GA4 and Google Ads IDs reported separately, never lumped together.',
              },
              {
                title: 'The events that genuinely fired',
                body: `Observed on the page while you watch — only real firings, never inferred: ${PIXEL_AUDITOR_EVENTS.join(', ')}.`,
              },
              {
                title: 'Duplicate warnings that matter',
                body: 'The same pixel installed twice — a common cause of double-counted conversions — or several different pixels on one channel, called out in plain words.',
              },
              {
                title: 'Unidentified scripts, listed honestly',
                body: 'Third-party scripts the page loads that match no known signature are listed by hostname. We list them; we never guess what they are.',
              },
              {
                title: 'One-click plain-text report',
                body: 'The whole audit — single page or full walk — copies out as a plain-text report you can hand to your developer or your tracking specialist.',
              },
              {
                title: 'Private by design',
                body: 'Audits run only when you click, on your machine. Nothing is collected, nothing is sent anywhere, and there is nothing to sign up for.',
              },
            ].map((c) => (
              <div key={c.title} className="glass rounded-lg p-5">
                <h3 className="h-display text-base">{c.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{c.body}</p>
              </div>
            ))}
          </div>

          <div className="glass mt-6 rounded-lg p-6">
            <h3 className="h-display text-lg">The funnel walk — and the coverage matrix</h3>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              A single page is not a funnel. Type a domain, grant the extension permission for
              that domain only, and walk the journey like a buyer — home, product, cart,
              checkout. Every page is audited as it loads, and at the end you get a coverage
              matrix: platforms across, funnel events down — exactly which platform saw your
              AddToCart, and which never saw your Purchase. Stopping the walk removes the
              recording scripts and the domain permission; steps you did not visit are not
              audited, and the report says so.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                <caption className="pb-2 text-left text-xs text-slate-500">
                  The shape of a walk report — illustrative layout; your walk produces this from your own pages.
                </caption>
                <thead>
                  <tr className="border-b border-slate-800 text-slate-300">
                    <th className="py-2 pr-3 font-semibold">Platform</th>
                    {['PageView', 'ViewContent', 'AddToCart', 'Purchase'].map((e) => (
                      <th key={e} className="px-2 py-2 font-semibold">{e}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-slate-400">
                  {[
                    ['Meta', ['✓', '✓', '✓', '—']],
                    ['TikTok', ['✓', '✓', '—', '—']],
                    ['Pinterest', ['✓', '—', '—', '—']],
                  ].map(([platform, cells]) => (
                    <tr key={platform as string} className="border-b border-slate-800/60">
                      <td className="py-2 pr-3 text-slate-200">{platform}</td>
                      {(cells as string[]).map((c, i) => (
                        <td key={i} className={`px-2 py-2 ${c === '✓' ? 'text-emerald-300' : 'text-slate-600'}`}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ---- honesty block ---- */}
        <div className="mt-10 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] p-5">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-200">
            <ShieldCheck className="h-4 w-4" /> What this auditor can and cannot see
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{PIXEL_AUDITOR_HONEST_COPY}</p>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Want the server-side half checked properly?{' '}
            <Link to="/services/deep-test" className="font-semibold text-cyan-300 hover:text-cyan-200">
              The Deep Test
            </Link>{' '}
            verifies what your platforms actually receive — in their own test tools.
          </p>
        </div>

        {/* ---- install / launch list ---- */}
        <section className="glass mt-6 rounded-lg p-6" aria-label="Get the Pixel Auditor">
          <div className="flex flex-wrap items-center gap-3">
            <span className="icon-chip h-10 w-10">
              <Chrome className="h-5 w-5" />
            </span>
            <h2 className="h-display text-lg">Get the extension</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200">
              <BellRing className="h-3.5 w-3.5" /> In final testing
            </span>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
            The auditor is built and in final testing — the Chrome Web Store listing is being
            prepared, and there is deliberately no download button until the store page is live:
            an extension you install should come from the store, with its review and its
            permission declarations in the open. Leave an email and the studio will send one
            announcement when it launches. The extension itself collects no data — read its{' '}
            <Link to="/privacy/pixel-auditor" className="font-semibold text-cyan-300 hover:text-cyan-200">
              privacy policy
            </Link>
            .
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
          <div className="mt-4 flex flex-col gap-3 lg:flex-row">
            <label className="sr-only" htmlFor="pa-email">Email for the launch announcement</label>
            <input
              id="pa-email"
              type="email"
              className="input-dark flex-1"
              placeholder="you@your-store.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void joinLaunchList(); }}
            />
            <label className="sr-only" htmlFor="pa-website">Your website (optional)</label>
            <input
              id="pa-website"
              className="input-dark flex-1"
              placeholder="Your website (optional)"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void joinLaunchList(); }}
            />
            <button
              type="button"
              onClick={() => void joinLaunchList()}
              disabled={joinState === 'saving'}
              className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {joinState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              {joinState === 'done' ? 'You are on the list' : 'Tell me at launch'}
            </button>
          </div>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
            <Radar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            One announcement email when the auditor reaches the Chrome Web Store — and nothing
            else unless you ask. Reply &apos;stop&apos; and we stop.
          </p>
          {joinNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{joinNote}</p>}
        </section>

        <RelatedNotes
          links={[
            { slug: 'deduplication-explained', anchor: 'Why the duplicate warning matters: one purchase, counted once' },
            { slug: 'emq-explained', anchor: 'Match quality: what the browser half cannot fix' },
          ]}
        />

        <ToolCta servicePath="/services/deep-test" serviceLabel="See the Deep Test" />
      </main>
      <Footer />
    </div>
  );
}
