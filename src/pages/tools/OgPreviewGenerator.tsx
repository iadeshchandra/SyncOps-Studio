import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, Loader2, Mail } from 'lucide-react';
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
  analyseOg,
  buildMetaTags,
  buildOgReport,
  hostOf,
  ogLeadLabel,
  truncateDescription,
  truncateTitle,
  type OgImageState,
  type OgInputs,
  type TwitterCard,
} from '../../lib/ogPreview';

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays
 *  'og-preview-generator' for analytics). */
const SOURCE = 'og-preview-generator';

const DEFAULTS: OgInputs = {
  url: 'https://your-store.com/products/example',
  title: 'Example Product — Your Store',
  description:
    'Free shipping over $50. This example product is the one your customers keep coming back for.',
  imageUrl: '',
  twitterCard: 'summary_large_image',
};

/** The image inside a preview card: the real picture when the probe
 *  says it loaded, a placeholder when there is no URL yet, and a
 *  plain-words note when the address did not return a picture. */
function PreviewImage({
  src,
  broken,
  alt,
  className,
  onImageError,
}: {
  src: string;
  broken: boolean;
  alt: string;
  className: string;
  onImageError: () => void;
}) {
  if (!src) {
    return (
      <div className={`flex items-center justify-center border border-dashed border-slate-700 bg-slate-900/60 px-3 py-6 text-center text-xs leading-relaxed text-slate-500 ${className}`}>
        Add an image URL to see the card image
      </div>
    );
  }
  if (broken) {
    return (
      <div className={`flex items-center justify-center border border-dashed border-rose-800/70 bg-rose-950/30 px-3 py-6 text-center text-xs leading-relaxed text-rose-300 ${className}`}>
        Image could not be loaded — check the URL
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} onError={onImageError} />;
}

export default function OgPreviewGenerator() {
  useConfigPageMeta('toolOgPreviewGenerator');

  const [url, setUrl] = useState(DEFAULTS.url);
  const [title, setTitle] = useState(DEFAULTS.title);
  const [description, setDescription] = useState(DEFAULTS.description);
  const [imageUrl, setImageUrl] = useState(DEFAULTS.imageUrl);
  const [twitterCard, setTwitterCard] = useState<TwitterCard>(DEFAULTS.twitterCard);
  const [imageProbe, setImageProbe] = useState<OgImageState>({ status: 'none' });
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the gate then behaves exactly as normal (PDF downloads,
  // same note) but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [gateState, setGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(SOURCE) ? 'done' : 'idle',
  );
  const [gateNote, setGateNote] = useState(() => (hasLeadThrottle(SOURCE) ? ALREADY_SENT_NOTE : ''));
  const [tagsCopied, setTagsCopied] = useState(false);
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);

  const inputs: OgInputs = useMemo(
    () => ({ url, title, description, imageUrl, twitterCard }),
    [url, title, description, imageUrl, twitterCard],
  );
  const checks = useMemo(() => analyseOg(inputs, imageProbe), [inputs, imageProbe]);
  const tags = useMemo(() => buildMetaTags(inputs), [inputs]);
  const report = useMemo(() => buildOgReport(inputs, checks, imageProbe), [inputs, checks, imageProbe]);
  const label = useMemo(() => ogLeadLabel(inputs, checks), [inputs, checks]);

  const imageBroken = imageProbe.status === 'error' || imageProbe.status === 'timeout';
  const host = hostOf(url);
  const path = useMemo(() => {
    try {
      return new URL(url.trim()).pathname || '/';
    } catch {
      return '/';
    }
  }, [url]);
  const titlePreview = truncateTitle(title);
  const descPreview = truncateDescription(description);

  // Read the image's real size client-side, the same way a browser
  // would: a throwaway Image probe. Debounced so typing a URL does
  // not restart the probe on every keystroke; an 8-second timeout so
  // a slow or dead address never hangs the checks. The probe never
  // sends the URL anywhere — it loads the picture in this browser,
  // exactly as the share cards would.
  useEffect(() => {
    const u = imageUrl.trim();
    if (!u) {
      setImageProbe({ status: 'none' });
      return;
    }
    setImageProbe({ status: 'loading' });
    let cancelled = false;
    const start = window.setTimeout(() => {
      const img = new Image();
      const timer = window.setTimeout(() => {
        if (!cancelled) setImageProbe({ status: 'timeout' });
      }, 8000);
      img.onload = () => {
        window.clearTimeout(timer);
        if (!cancelled) {
          setImageProbe({ status: 'loaded', width: img.naturalWidth, height: img.naturalHeight });
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        if (!cancelled) setImageProbe({ status: 'error' });
      };
      img.src = u;
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
    };
  }, [imageUrl]);

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'og-preview-generator' });
    }
  };

  useEffect(() => {
    if (title.trim() && description.trim() && !completed.current) {
      completed.current = true;
      trackEvent('tool_completed', { tool: 'og-preview-generator' });
    }
  }, [title, description]);

  const markImageError = () => setImageProbe({ status: 'error' });

  const copyTags = async () => {
    await copyText(tags);
    setTagsCopied(true);
    window.setTimeout(() => setTagsCopied(false), 2000);
  };

  // The gated PDF — the same capture the Lost-Conversions Calculator
  // uses: an email unlocks the branded PDF, and the lead is saved
  // with the findings in plain words (the pixel-auditor-scan
  // pattern). A preview is never scored.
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
      trackEvent('report_exported', { tool: 'og-preview-generator', format: 'pdf' });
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
      trackEvent('report_exported', { tool: 'og-preview-generator', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this preview could not see — no newsletter, no spam.',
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
    if (saved) trackEvent('lead_captured', { tool: 'og-preview-generator', source: SOURCE });
    if (saved) pingLeadAlert('OG Preview Generator', label, checks.filter((c) => c.level !== 'ok').map((c) => c.title).slice(0, 3).join(' · ') || 'Tags look complete');
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(report);
    trackEvent('report_exported', { tool: 'og-preview-generator', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this preview could not see — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const summaryBullets = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => `${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`);
  const shareBullets =
    summaryBullets.length > 0
      ? summaryBullets
      : ['The tags look complete — title fits, description fits, image is the right size.'];

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · generator
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Preview how your page looks when shared</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Type in your page’s title, description, image and address, and see the share cards
          Google, X, LinkedIn, Facebook, WhatsApp, Slack and Discord would show — plus the tags
          to paste and the checks that say what to fix first.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-amber-200/90">
          Preview from the tags you enter — this page does not crawl or fetch your URL. It shows
          what your tags would look like when shared; it cannot confirm the tags actually on
          your live page.
        </p>

        <div className="mt-10 grid gap-6 lg:grid-cols-5">
          <div className="glass rounded-lg p-6 lg:col-span-2">
            <h2 className="h-display text-lg">Your tags</h2>

            <label htmlFor="og-url" className="label-dark mt-5 block">Page URL</label>
            <input
              id="og-url" type="url" className="input-dark" value={url} placeholder="https://your-store.com/products/example"
              onChange={(e) => { markStarted(); setUrl(e.target.value); }}
            />

            <label htmlFor="og-title" className="label-dark mt-5 block">Title (og:title)</label>
            <input
              id="og-title" type="text" className="input-dark" value={title} placeholder="Your page title"
              onChange={(e) => { markStarted(); setTitle(e.target.value); }}
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Google shows about the first 60 characters — {title.trim().length} now.
            </p>

            <label htmlFor="og-description" className="label-dark mt-5 block">Description (og:description)</label>
            <textarea
              id="og-description" rows={3} className="input-dark" value={description} placeholder="One or two sentences saying what the visitor gets."
              onChange={(e) => { markStarted(); setDescription(e.target.value); }}
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Google shows about the first 155–160 characters — {description.trim().length} now.
            </p>

            <label htmlFor="og-image" className="label-dark mt-5 block">Image URL (og:image)</label>
            <input
              id="og-image" type="url" className="input-dark" value={imageUrl} placeholder="https://your-store.com/images/example.jpg"
              onChange={(e) => { markStarted(); setImageUrl(e.target.value); }}
            />
            {imageProbe.status === 'loading' && (
              <p className="mt-2 text-xs leading-relaxed text-slate-400">Checking the image size…</p>
            )}
            {imageProbe.status === 'loaded' && (
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Image measures {imageProbe.width}×{imageProbe.height}
                {imageProbe.width >= 1200 && imageProbe.height >= 630 ? ' — the size platforms prefer.' : ' — smaller than the 1200×630 platforms prefer.'}
              </p>
            )}

            <label htmlFor="og-twitter-card" className="label-dark mt-5 block">Twitter / X card type</label>
            <select
              id="og-twitter-card"
              className="input-dark"
              value={twitterCard}
              onChange={(e) => { markStarted(); setTwitterCard(e.target.value as TwitterCard); }}
            >
              <option value="summary_large_image">Summary large image — wide picture on top</option>
              <option value="summary">Summary — small square thumbnail</option>
            </select>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              The large-image card suits a wide 1200×630 picture; the summary card suits a square one.
            </p>
          </div>

          <div className="lg:col-span-3">
            <div className="glass rounded-lg p-6">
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
            </div>
          </div>
        </div>

        <div className="mt-10">
          <h2 className="h-display text-2xl">How it would look</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Styled mock cards built from the tags you typed — close to what each platform shows,
            not a screenshot of the platform itself.
          </p>
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">Google search</h3>
              <div className="mt-4 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                <p className="flex items-center gap-2 text-sm text-slate-400">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-slate-200">
                    {(host ?? 'Y').slice(0, 1).toUpperCase()}
                  </span>
                  <span className="truncate">{host ?? 'your-store.com'}{path !== '/' ? ` › ${path.slice(1)}` : ''}</span>
                </p>
                <p className="mt-2 text-lg leading-snug text-[#8ab4f8]">{titlePreview.display || 'Your page title'}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{descPreview.display || 'Your page description will show here.'}</p>
              </div>
              {titlePreview.truncated && (
                <p className="mt-3 text-xs leading-relaxed text-slate-400">The title cuts off after about 60 characters in search — the rest is hidden behind …</p>
              )}
              {descPreview.truncated && (
                <p className="mt-1 text-xs leading-relaxed text-slate-400">The description cuts off after about 160 characters in search.</p>
              )}
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">X / Twitter — {twitterCard === 'summary_large_image' ? 'large image' : 'summary'}</h3>
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-800 bg-slate-900/60">
                {twitterCard === 'summary_large_image' ? (
                  <>
                    <PreviewImage src={imageUrl.trim()} broken={imageBroken} alt="Share card image preview" className="aspect-[1.91/1] w-full object-cover" onImageError={markImageError} />
                    <div className="p-4">
                      <p className="text-xs text-slate-500">{host ?? 'your-store.com'}</p>
                      <p className="mt-1 font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                      <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                    </div>
                  </>
                ) : (
                  <div className="flex gap-4 p-4">
                    <PreviewImage src={imageUrl.trim()} broken={imageBroken} alt="Share card image preview" className="h-24 w-24 shrink-0 rounded object-cover" onImageError={markImageError} />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">{host ?? 'your-store.com'}</p>
                      <p className="mt-1 font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                      <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">LinkedIn</h3>
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-800 bg-slate-900/60">
                <PreviewImage src={imageUrl.trim()} broken={imageBroken} alt="Share card image preview" className="aspect-[1.91/1] w-full object-cover" onImageError={markImageError} />
                <div className="p-4">
                  <p className="text-xs text-slate-500">linkedin.com · {host ?? 'your-store.com'}</p>
                  <p className="mt-1 font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                </div>
              </div>
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">Facebook</h3>
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-800 bg-slate-900/60">
                <PreviewImage src={imageUrl.trim()} broken={imageBroken} alt="Share card image preview" className="aspect-[1.91/1] w-full object-cover" onImageError={markImageError} />
                <div className="bg-slate-800/70 p-4">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{host ?? 'your-store.com'}</p>
                  <p className="mt-1 font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                </div>
              </div>
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">WhatsApp</h3>
              <div className="mt-4 rounded-lg border border-emerald-900/60 bg-emerald-950/40 p-4">
                <div className="flex gap-3">
                  <PreviewImage src={imageUrl.trim()} broken={imageBroken} alt="Share card image preview" className="h-16 w-16 shrink-0 rounded object-cover" onImageError={markImageError} />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                    <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                    <p className="mt-1 text-xs text-slate-500">{host ?? 'your-store.com'}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">Slack</h3>
              <div className="mt-4 rounded-r-lg border-l-4 border-emerald-400 bg-slate-900/60 p-4">
                <p className="text-xs text-slate-500">{host ?? 'your-store.com'}</p>
                <p className="mt-1 font-semibold text-slate-100">{title.trim() || 'Your page title'}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                {imageUrl.trim() && !imageBroken && (
                  <img src={imageUrl.trim()} alt="Share card image preview" className="mt-3 max-h-32 max-w-full rounded object-cover" onError={markImageError} />
                )}
                {imageUrl.trim() && imageBroken && (
                  <p className="mt-3 text-xs leading-relaxed text-rose-300">Image could not be loaded — check the URL</p>
                )}
              </div>
            </div>

            <div className="glass rounded-lg p-6">
              <h3 className="h-display text-lg">Discord</h3>
              <div className="mt-4 rounded-lg border border-slate-800 border-l-4 border-l-indigo-400 bg-[#111827] p-4">
                <p className="font-semibold text-indigo-300">{title.trim() || 'Your page title'}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-400">{description.trim() || 'Your page description will show here.'}</p>
                {imageUrl.trim() && !imageBroken && (
                  <img src={imageUrl.trim()} alt="Share card image preview" className="mt-3 max-h-40 max-w-full rounded object-cover" onError={markImageError} />
                )}
                {imageUrl.trim() && imageBroken && (
                  <p className="mt-3 text-xs leading-relaxed text-rose-300">Image could not be loaded — check the URL</p>
                )}
                <p className="mt-2 text-xs text-slate-500">{host ?? 'your-store.com'}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="glass mt-10 rounded-lg p-6">
          <h2 className="h-display text-lg">The tags to paste</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            Generated from the tags above — paste them into your page’s head. Empty values are
            left out rather than written blank.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/80 p-4 text-xs leading-relaxed text-slate-300">{tags}</pre>
          <button
            type="button"
            onClick={() => void copyTags()}
            className="btn-ghost mt-3 inline-flex items-center gap-1.5"
          >
            {tagsCopied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
            {tagsCopied ? 'Copied' : 'Copy tags'}
          </button>
        </div>

        <div className="glass mt-6 rounded-lg p-6">
          <h3 className="h-display text-lg">The full preview, as a PDF</h3>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Your tags, every check with its fix, and the tags to paste, in one branded document
            you can hand to a developer or a colleague. It downloads the moment you give an
            email — the email lets the studio follow up once, personally, with anything this
            preview could not see.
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
            <label className="sr-only" htmlFor="og-email">Email for the full report</label>
            <input
              id="og-email"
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
              className="btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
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
              filename={`${reportFileStem('og-preview-generator')}.pdf`}
              summaryBullets={shareBullets}
              shareTitle="OG Preview Report"
              shareText="My OG preview report from SyncOps Studio"
            />
          )}
        </div>

        <div className="glass mt-6 rounded-lg p-6">
          <h2 className="h-display text-lg">What this preview cannot do</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            Your OG image is missing, the wrong size, or your title truncates — this preview
            shows what your typed tags would look like, but it cannot check the tags actually
            on your live page. The Deep Test checks the live page’s real tags, schema and
            social pixels — verified in each platform’s own test tools.
          </p>
        </div>

        <ToolCta servicePath="/services/deep-test" serviceLabel="See Deep Test for AI-Built Apps" />
      </main>
      <Footer />
    </div>
  );
}
