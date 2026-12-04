import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Github,
  Loader2,
  Mail,
  Puzzle,
  ShieldCheck,
} from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { ExtensionIcon, storeChipLabel, storeChipStyle } from '../components/ExtensionCard';
import { useJsonLd, usePageMeta } from '../lib/meta';
import { usePublicExtensions } from '../lib/extensions';
import { saveLead } from '../lib/leads';
import { pingLeadAlert } from '../lib/leadAlert';
import { cx } from '../lib/format';
import type { ExtensionRecord, ExtensionScreenshot } from '../data/extensions';

/**
 * The single public page for one extension — /extensions/<slug> —
 * rendered entirely from its record. Section order is the house
 * anatomy: hero → install → use it → update/remove →
 * troubleshooting → honest limits + privacy → FAQ → order door.
 *
 * Install honesty law (from the content pack): while the record's
 * store_status is not 'live', the words "Add to Chrome" appear
 * nowhere; the store route shows the record's non-clickable state
 * chip; the ZIP route leads only when a verified zip_url exists —
 * a null zip_url renders no download button at all. The download is
 * never gated behind an email; the optional updates capture sits
 * beside it.
 */

const ORIGIN = 'https://syncopsstudio.web.app';

/** Desktop Chrome detection for the browser-aware install section.
 *  Chrome/Chromium on a non-mobile device only; Edge/Opera/Samsung
 *  tokens excluded (their UA also carries "Chrome/"). */
function detectDesktopChrome(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent ?? '';
  const uaData = (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData?.mobile) return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (/Edg\/|OPR\/|SamsungBrowser\//i.test(ua)) return false;
  return /Chrome\/|Chromium\/|CriOS\//.test(ua);
}

function Shot({ shot, className }: { shot: ExtensionScreenshot; className?: string }) {
  if (!shot.url) return null;
  return (
    <figure className={className}>
      <img
        src={shot.url}
        alt={shot.alt}
        className="w-full rounded-lg border border-slate-800 object-cover"
        loading="lazy"
      />
      <figcaption className="mt-2 text-xs leading-relaxed text-slate-500">
        {shot.caption}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Updates-list capture — beside the download, never in front of it.   */
/* The lead source is slug-derived ('<slug>-launch'), which for the    */
/* first record is exactly the existing 'pixel-auditor-launch' list:   */
/* the promise made to that list is the promise this block makes.      */
/* ------------------------------------------------------------------ */

function UpdatesCapture({ rec }: { rec: ExtensionRecord }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'done'>('idle');
  const [note, setNote] = useState('');
  const live = rec.distribution.store_status === 'live';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setNote('Enter a valid email — that is all this needs.');
      return;
    }
    setState('saving');
    const saved = await saveLead({
      email: value,
      domain: `${rec.identity.name} updates list`,
      score: 0,
      grade: '—',
      source: `${rec.identity.slug}-launch`,
    });
    if (saved) {
      pingLeadAlert(
        `${rec.identity.name} updates list`,
        rec.identity.slug,
        'Wants install help + update alerts',
      );
      setState('done');
      setNote(
        live
          ? 'You are on the updates list. One email when a new version is released — nothing else.'
          : 'You are on the list. Install help, one email per new version, and one when the one-click Store listing goes live — nothing else.',
      );
    } else {
      setState('idle');
      setNote('That did not save — please try again in a moment.');
    }
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <Mail className="h-4 w-4 text-emerald-300" />
        {live ? 'Want update alerts?' : 'Want a hand, and a heads-up when this gets easier?'}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">
        {live
          ? `Leave your email and we'll send one email when a new version of ${rec.identity.name} is released. That's all — no newsletter, no sequence. (Store installs update automatically; alerts matter most if you installed the direct download.)`
          : "Leave your email and we'll send the install steps in writing, plus one email when a new version is released and one when the one-click Chrome Web Store listing goes live. That's all — no newsletter, no sequence."}
      </p>
      {state === 'done' ? (
        <p className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> {note}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor={`updates-email-${rec.identity.slug}`}>
            Email for install help + update alerts
          </label>
          <input
            id={`updates-email-${rec.identity.slug}`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="input-dark flex-1"
          />
          <button type="submit" className="btn-ghost whitespace-nowrap" disabled={state === 'saving'}>
            {state === 'saving' && <Loader2 className="h-4 w-4 animate-spin" />}
            Email me install help + update alerts
          </button>
        </form>
      )}
      {state !== 'done' && note && <p className="mt-2 text-xs text-rose-300">{note}</p>}
      <p className="mt-3 text-xs text-slate-500">
        Optional, and beside the download — never in front of it. The download above needs
        no email at all.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The page                                                            */
/* ------------------------------------------------------------------ */

export default function ExtensionDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { extensions, loading } = usePublicExtensions();
  const rec = extensions.find((e) => e.identity.slug === slug) ?? null;
  const [desktopChrome] = useState<boolean>(detectDesktopChrome);

  usePageMeta(
    rec?.seo.title || 'Extension — SyncOps Studio',
    rec?.seo.metaDescription ||
      'A SyncOps Studio Chrome extension — free, local-first, and honest about what it can and cannot see.',
  );

  const softwareLd = useMemo(() => {
    if (!rec) return null;
    const d = rec.distribution;
    const ld: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: rec.identity.name,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Chrome',
      softwareVersion: d.current_version,
      description: rec.identity.shortDescription,
      url: `${ORIGIN}/extensions/${rec.identity.slug}`,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@type': 'Organization', name: 'SyncOps Studio' },
    };
    // downloadUrl exists only when a verified ZIP does; while the
    // store status is not 'live', no store URL appears anywhere in
    // the structured data — there is none.
    if (d.zip_url) ld.downloadUrl = d.zip_url;
    return ld;
  }, [rec]);
  useJsonLd('extension-software', softwareLd ?? {});

  const crumbsLd = useMemo(() => {
    if (!rec) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'Extensions', item: `${ORIGIN}/extensions` },
        {
          '@type': 'ListItem',
          position: 3,
          name: rec.identity.name.replace(/^SyncOps /, ''),
          item: `${ORIGIN}/extensions/${rec.identity.slug}`,
        },
      ],
    };
  }, [rec]);
  useJsonLd('extension-crumbs', crumbsLd ?? {});

  const faqLd = useMemo(() => {
    if (!rec || rec.seo.faq.length === 0) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: rec.seo.faq.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
    };
  }, [rec]);
  useJsonLd('extension-faq', faqLd ?? {});

  if (!rec) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-16 text-center sm:px-6">
          <Puzzle className="mx-auto h-10 w-10 text-slate-600" />
          <h1 className="h-display mt-5 text-2xl">
            {loading ? 'Loading…' : "This extension isn't published here"}
          </h1>
          <p className="mt-3 leading-relaxed text-slate-400">
            {loading
              ? 'One moment.'
              : 'It may be hidden, archived, or not built yet. The hub lists every extension that is live.'}
          </p>
          {!loading && (
            <Link to="/extensions" className="btn-primary mt-6 inline-flex">
              See all SyncOps extensions <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </main>
        <Footer />
      </div>
    );
  }

  const d = rec.distribution;
  const pc = rec.pageContent;
  const storeLive = d.store_status === 'live' && !!d.store_url;
  const heroShots = pc.screenshots.filter((s) => s.url && s.ref.startsWith('H-'));
  const useShots = pc.screenshots.filter((s) => s.url && s.ref.startsWith('U-'));
  const shotForStep = (ref?: string) =>
    ref ? pc.screenshots.find((s) => s.ref === ref && s.url) : undefined;
  const privacyUrl = rec.storeListingMirror.privacyPolicyUrl;

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-20 pt-12 sm:px-6">
        {/* ---- Hero ---- */}
        <p className="eyebrow">
          <Link to="/extensions" className="transition-colors hover:text-emerald-300">
            extensions
          </Link>{' '}
          · {rec.identity.category}
        </p>
        <div className="mt-4 flex items-start gap-4">
          <ExtensionIcon rec={rec} className="h-16 w-16 shrink-0 sm:h-20 sm:w-20" />
          <div>
            <h2 className="telemetry text-slate-400">{rec.identity.name}</h2>
            <h1 className="h-display mt-1 text-3xl leading-tight sm:text-4xl">
              {pc.hero.headline}
            </h1>
          </div>
        </div>
        <p className="mt-5 max-w-3xl leading-relaxed text-slate-300">{pc.hero.subline}</p>
        <p className="telemetry mt-4 text-emerald-300">
          {rec.identity.priceLabel} · {rec.identity.browsers.join(' · ')} · v
          {d.current_version} · No account, no sign-up, nothing collected
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {storeLive ? (
            <a href={d.store_url as string} target="_blank" rel="noreferrer" className="btn-primary">
              Add to Chrome
            </a>
          ) : d.zip_url ? (
            <a href={d.zip_url} className="btn-primary" download>
              <Download className="h-4 w-4" /> {d.download_label}
            </a>
          ) : null}
          <a href="#install" className="btn-ghost">
            How to install it ↓
          </a>
        </div>
        {pc.hero.coverageSummary && (
          <p className="mt-8 max-w-3xl text-sm leading-relaxed text-slate-400">
            {pc.hero.coverageSummary}
          </p>
        )}
        {heroShots.length > 0 && (
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {heroShots.map((s) => (
              <Shot key={s.ref} shot={s} />
            ))}
          </div>
        )}

        {/* ---- Install ---- */}
        <section id="install" aria-label="Install" className="mt-16 scroll-mt-24">
          <h2 className="h-display text-2xl">Install {rec.identity.name}</h2>
          <p className="mt-3 max-w-3xl leading-relaxed text-slate-400">
            There are two ways to install this extension. Both install the{' '}
            <strong className="text-slate-200">same extension</strong> — the difference is
            only how it gets into Chrome, and how it updates.
          </p>
          <p className="mt-3 max-w-3xl leading-relaxed text-slate-400">
            <strong className="text-slate-200">Chrome Web Store</strong> — the stable route.
            One-click install, and Chrome updates the extension automatically.{' '}
            <strong className="text-slate-200">Direct download</strong> — the route that
            works today. You download a .zip file and load it using Chrome&apos;s Developer
            mode. It takes about a minute, the steps are below, and updates are manual.
            This stays available after the Store listing opens, as the beta / direct route.
          </p>

          {!desktopChrome ? (
            <div className="mt-8 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-6">
              <p className="leading-relaxed text-slate-200">
                <strong>
                  Open this page in Chrome on a computer to install — Chrome extensions
                  don&apos;t run on phones.
                </strong>
              </p>
              <p className="mt-2 leading-relaxed text-slate-400">
                {rec.identity.name} is a Chrome extension, and Chrome extensions only run
                in Chrome on a computer (Windows, Mac, Linux, Chromebook). If you&apos;re
                reading this on a phone or in another browser, open this same page in
                desktop Chrome when you&apos;re at a computer — installing takes about a
                minute from there.
              </p>
              {d.zip_url && (
                <p className="mt-3 text-sm text-slate-400">
                  Fetching the file for a computer later?{' '}
                  <a href={d.zip_url} className="font-medium text-cyan-300 underline" download>
                    Download the extension (.zip)
                  </a>{' '}
                  — it can only be installed from desktop Chrome.
                </p>
              )}
            </div>
          ) : (
            <>
              {/* Store route */}
              <div className="glass mt-8 rounded-lg p-6">
                <h3 className="h-display text-lg">Chrome Web Store</h3>
                {storeLive ? (
                  <>
                    <div className="mt-4">
                      <a
                        href={d.store_url as string}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-primary"
                      >
                        Add to Chrome
                      </a>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-slate-400">
                      One click, straight from the Chrome Web Store — and Chrome keeps this
                      install updated automatically.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="mt-4">
                      <span
                        className={cx(
                          'telemetry inline-block rounded px-2 py-1',
                          storeChipStyle(rec),
                        )}
                        aria-label={`Store status: ${storeChipLabel(rec)}`}
                      >
                        {storeChipLabel(rec)}
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-slate-400">
                      {d.store_status === 'in-review'
                        ? "The listing has been submitted to Google and is awaiting approval. When it goes live, this is where the one-click Add to Chrome button will appear. Until then, the direct download below is the way in, and it works today."
                        : "The Web Store listing is being prepared. When it is approved, this is where the one-click Add to Chrome button will appear — we won't show you a button that isn't real. Until then, the direct download below is the way in, and it works today."}
                    </p>
                  </>
                )}
              </div>

              {/* Direct route */}
              <div className="glass mt-6 rounded-lg p-6">
                <h3 className="h-display text-lg">
                  {storeLive
                    ? 'Direct download — the beta / direct route'
                    : 'Direct download — install it today, in about a minute'}
                </h3>
                {storeLive && (
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    Prefer not to use the Store, or testing a build? The same extension is
                    available as a direct download. Installing it uses Chrome&apos;s
                    Developer mode — five steps, about a minute — and updates are manual.
                  </p>
                )}
                {d.zip_url ? (
                  <>
                    <div className="mt-4">
                      <a href={d.zip_url} className="btn-primary" download>
                        <Download className="h-4 w-4" /> {d.download_label}
                      </a>
                      <span className="telemetry ml-3 text-slate-500">
                        v{d.current_version} · {rec.identity.priceLabel} ·{' '}
                        {rec.identity.browsers.join(' · ')}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-slate-400">
                      No email needed, no account — the download starts when you click.
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      This is the same file as the GitHub Release for v{d.current_version} —
                      one canonical ZIP, served from both places.
                    </p>
                  </>
                ) : (
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">
                    The download button appears here the moment the verified release file is
                    published — we never link a file we have not verified, and a button to a
                    missing file is worse than no button. When it opens, installing is
                    exactly the steps below.
                  </p>
                )}

                <ol className="mt-6 space-y-5">
                  {pc.installSteps.map((step) => {
                    const shot = shotForStep(step.screenshotRef);
                    return (
                      <li key={step.n} className="grid gap-4 sm:grid-cols-[1fr_260px]">
                        <div>
                          <p className="font-semibold text-slate-100">
                            {step.n}. {step.title}
                          </p>
                          <p className="mt-1 text-sm leading-relaxed text-slate-400">
                            {step.body}
                          </p>
                        </div>
                        {shot && <Shot shot={shot} />}
                      </li>
                    );
                  })}
                </ol>

                <div className="mt-8">
                  <UpdatesCapture rec={rec} />
                </div>
              </div>
            </>
          )}
          {!desktopChrome && (
            <div className="mt-6">
              <UpdatesCapture rec={rec} />
            </div>
          )}
        </section>

        {/* ---- Use it ---- */}
        <section aria-label="Use it" className="mt-16">
          <h2 className="h-display text-2xl">Use it — in {pc.useSteps.length || 3} steps</h2>
          <ol className="mt-6 space-y-5">
            {pc.useSteps.map((step) => (
              <li key={step.n}>
                <p className="font-semibold text-slate-100">
                  {step.n}. {step.title}
                </p>
                <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-400">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
          {useShots.length > 0 && (
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {useShots.map((s) => (
                <Shot key={s.ref} shot={s} />
              ))}
            </div>
          )}
          {pc.funnelWalk && (
            <div className="glass mt-8 rounded-lg p-6">
              <h3 className="h-display text-lg">The funnel walk</h3>
              <p className="mt-2 leading-relaxed text-slate-400">{pc.funnelWalk}</p>
            </div>
          )}
        </section>

        {/* ---- Update / remove ---- */}
        <section aria-label="Updating and removing" className="mt-16">
          <h2 className="h-display text-2xl">Updating {rec.identity.name}</h2>
          <p className="telemetry mt-3 text-emerald-300">
            Current version: v{d.current_version}
          </p>
          {pc.updateNote && (
            <p className="mt-3 max-w-3xl leading-relaxed text-slate-400">{pc.updateNote}</p>
          )}
          {d.changelog.length > 0 && (
            <div className="mt-6 space-y-4">
              {d.changelog.map((entry) => (
                <div
                  key={entry.version}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                >
                  <p className="flex flex-wrap items-baseline gap-3">
                    <span className="font-semibold text-slate-100">v{entry.version}</span>
                    <span className="telemetry text-slate-500">
                      {entry.date ?? 'release date pending'}
                    </span>
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{entry.notes}</p>
                </div>
              ))}
            </div>
          )}
          <h3 className="h-display mt-10 text-xl">Removing it</h3>
          <p className="mt-2 max-w-3xl leading-relaxed text-slate-400">{pc.removeLine}</p>
        </section>

        {/* ---- Troubleshooting ---- */}
        {pc.troubleshooting.length > 0 && (
          <section aria-label="Troubleshooting" className="mt-16">
            <h2 className="h-display text-2xl">Troubleshooting</h2>
            <div className="mt-6 space-y-4">
              {pc.troubleshooting.map((t, i) => (
                <div
                  key={i}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-5"
                >
                  <h3 className="font-semibold text-slate-100">
                    {i + 1}. {t.problem}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{t.fix}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ---- Honest limits + privacy ---- */}
        <section aria-label="Honest limits and privacy" className="mt-16">
          <h2 className="h-display text-2xl">What this audit can and cannot see</h2>
          <div className="mt-4 max-w-3xl space-y-3 leading-relaxed text-slate-400">
            {pc.honesty.limits.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
          <h3 className="h-display mt-10 flex items-center gap-2 text-xl">
            <ShieldCheck className="h-5 w-5 text-emerald-300" /> Private by design
          </h3>
          <div className="mt-3 max-w-3xl space-y-3 leading-relaxed text-slate-400">
            {pc.honesty.privacy.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
          {privacyUrl && (
            <p className="mt-4">
              <Link
                to={privacyUrl}
                className="inline-flex items-center gap-1.5 font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
              >
                Read the full privacy policy <ArrowRight className="h-4 w-4" />
              </Link>
            </p>
          )}

          {rec.storeListingMirror.permissionJustifications.length > 0 && (
            <>
              <h3 className="h-display mt-10 text-xl">Permissions, plainly</h3>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-300">
                      <th className="py-2 pr-4 font-semibold">Permission</th>
                      <th className="py-2 font-semibold">Why the extension needs it</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rec.storeListingMirror.permissionJustifications.map((p) => (
                      <tr key={p.permission} className="border-b border-slate-800/60 align-top">
                        <td className="py-3 pr-4 font-mono text-[13px] text-slate-200">
                          {p.permission}
                        </td>
                        <td className="py-3 leading-relaxed text-slate-400">
                          {p.justification}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {d.github_repo_url && (
            <div className="mt-10">
              <h3 className="h-display text-xl">Read the code yourself</h3>
              <p className="mt-2 max-w-3xl leading-relaxed text-slate-400">
                Don&apos;t take our word for any of this — the extension&apos;s full source
                is public. Every line that runs in your browser ships inside the download —
                there is no remote code. The same repository carries the release this
                page&apos;s download serves.
              </p>
              <a
                href={d.github_repo_url}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost mt-4 inline-flex"
              >
                <Github className="h-4 w-4" /> {rec.identity.name} on GitHub
              </a>
            </div>
          )}
        </section>

        {/* ---- FAQ ---- */}
        {rec.seo.faq.length > 0 && (
          <section aria-label="Frequently asked questions" className="mt-16">
            <h2 className="h-display text-2xl">Questions, answered straight</h2>
            <div className="mt-6 space-y-4">
              {rec.seo.faq.map((f) => (
                <div
                  key={f.q}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-5"
                >
                  <h3 className="font-semibold text-slate-100">{f.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{f.a}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ---- Order door ---- */}
        {pc.orderDoor.headline && (
          <section
            aria-label="Order the server-side check"
            className="mt-16 rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-6"
          >
            <h2 className="h-display text-2xl">{pc.orderDoor.headline}</h2>
            <p className="mt-3 max-w-3xl leading-relaxed text-slate-300">{pc.orderDoor.body}</p>
            <Link to={pc.orderDoor.url || '/services/deep-test'} className="btn-primary mt-5 inline-flex">
              {pc.orderDoor.ctaLabel} <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
