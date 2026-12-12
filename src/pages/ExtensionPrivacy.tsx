import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Puzzle, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { ExtensionIcon } from '../components/ExtensionCard';
import { DEFAULT_OG_IMAGE, setMetaImage, usePageMeta } from '../lib/meta';
import { usePublicExtensions } from '../lib/extensions';
import { useSiteConfig } from '../lib/siteConfig';
import { PAGE_SEO } from '../data/content';
import { useEffect } from 'react';

/**
 * One extension's privacy policy — /privacy/<slug> — rendered entirely
 * from the record's privacyPolicy block (composed in the console, one
 * section at a time). The route renders a policy only while the record
 * has one enabled; otherwise it renders the not-published state, so a
 * disabled policy is never an empty public page.
 *
 * Body strings use the record's light format: a blank line starts a
 * new paragraph, lines starting "- " are bullets, **bold** and `code`
 * are honoured. The Limited Use sentence is a separate field and is
 * printed exactly as stored — it is a verbatim regulatory statement
 * and is never paraphrased by this page.
 */

function anchorId(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={i} className="font-semibold text-slate-100">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={i}
              className="break-all rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[0.85em] text-emerald-200"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function PolicyBody({ body }: { body: string }) {
  const blocks = body.split(/\n\n+/).filter((b) => b.trim());
  const out: ReactNode[] = [];
  blocks.forEach((block, bi) => {
    const lines = block.split('\n');
    let bullets: string[] = [];
    const flush = (key: string) => {
      if (bullets.length === 0) return;
      const items = bullets;
      out.push(
        <ul key={key} className="list-disc space-y-2.5 pl-5 marker:text-emerald-400">
          {items.map((item, ii) => (
            <li key={ii} className="leading-relaxed">
              <Inline text={item} />
            </li>
          ))}
        </ul>,
      );
      bullets = [];
    };
    lines.forEach((line, li) => {
      if (line.startsWith('- ')) {
        bullets.push(line.slice(2));
      } else {
        flush(`b-${bi}-${li}`);
        if (line.trim()) {
          out.push(
            <p key={`p-${bi}-${li}`} className="break-words leading-relaxed">
              <Inline text={line} />
            </p>,
          );
        }
      }
    });
    flush(`b-${bi}-end`);
  });
  return <div className="space-y-4">{out}</div>;
}

export default function ExtensionPrivacy() {
  const { slug } = useParams<{ slug: string }>();
  const { extensions, loading } = usePublicExtensions();
  const rec = extensions.find((e) => e.identity.slug === slug) ?? null;
  const policy = rec?.privacyPolicy;
  const live = !!rec && !!policy && policy.enabled;

  // The Pixel Auditor policy has a console SEO entry
  // (pixelAuditorPrivacy). It was an orphan key — editable in the
  // console, read by nothing — until 2026-12-12. A saved entry that
  // still equals the code default counts as "not edited" (the
  // Content tab re-saves every key on publish), so today's rendered
  // title/description stay byte-identical until the owner actually
  // changes them; an edited entry wins, ogImage included.
  const { config } = useSiteConfig();
  const savedSeo = slug === 'pixel-auditor' ? config.seo?.pixelAuditorPrivacy : undefined;
  const seoEdited =
    !!savedSeo &&
    (savedSeo.title.trim() !== PAGE_SEO.pixelAuditorPrivacy.title ||
      savedSeo.description.trim() !== PAGE_SEO.pixelAuditorPrivacy.description ||
      !!savedSeo.ogImage?.trim());
  usePageMeta(
    live && seoEdited && savedSeo.title.trim()
      ? savedSeo.title
      : live
        ? `Privacy Policy — ${rec.identity.name} — SyncOps Studio`
        : 'Extension Privacy Policy — SyncOps Studio',
    live && seoEdited && savedSeo.description.trim()
      ? savedSeo.description
      : live
        ? policy.summary
        : 'Privacy policies for SyncOps Studio Chrome extensions — what each one reads, what it stores, and what it never does.',
  );
  const ogImage = seoEdited && savedSeo.ogImage?.trim() ? savedSeo.ogImage.trim() : DEFAULT_OG_IMAGE;
  useEffect(() => {
    setMetaImage(ogImage);
  }, [ogImage]);

  if (!live) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-16 text-center sm:px-6">
          <Puzzle className="mx-auto h-10 w-10 text-slate-600" />
          <h1 className="h-display mt-5 text-2xl">
            {loading ? 'Loading…' : "This privacy policy isn't published here"}
          </h1>
          <p className="mt-3 leading-relaxed text-slate-400">
            {loading
              ? 'One moment.'
              : 'The extension may be hidden, or its policy is not published yet. The hub lists every extension that is live.'}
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

  const extensionPath = `/extensions/${rec.identity.slug}`;

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-12 sm:px-6">
        <Link
          to={extensionPath}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-200"
        >
          <ArrowLeft className="h-4 w-4" /> {rec.identity.name}
        </Link>

        {/* ---- Header ---- */}
        <div className="mt-6 flex items-start gap-4">
          <ExtensionIcon rec={rec} className="h-14 w-14 shrink-0 sm:h-16 sm:w-16" />
          <div>
            <h1 className="h-display text-3xl leading-tight sm:text-4xl">Privacy Policy</h1>
            <p className="mt-1.5 text-slate-400">
              for <span className="font-semibold text-slate-200">{rec.identity.name}</span> —
              a Chrome extension by SyncOps Studio
            </p>
            {policy.updatedAt && (
              <p className="telemetry mt-3 text-emerald-300">
                Last updated: {policy.updatedAt}
              </p>
            )}
          </div>
        </div>

        {/* ---- Plain-English summary ---- */}
        {policy.summary && (
          <div className="mt-8 rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
              <ShieldCheck className="h-4 w-4" /> The short version
            </h2>
            <p className="mt-2 break-words leading-relaxed text-slate-200">{policy.summary}</p>
          </div>
        )}

        {policy.intro && (
          <p className="mt-8 break-words leading-relaxed text-slate-300">{policy.intro}</p>
        )}

        {/* ---- Limited Use — verbatim regulatory statement ---- */}
        {policy.limitedUse && (
          <div className="mt-8 rounded-lg border border-slate-700 bg-slate-900/60 p-5">
            <h2 className="text-sm font-semibold text-slate-100">Limited Use disclosure</h2>
            <p className="mt-2 break-words leading-relaxed text-slate-300">{policy.limitedUse}</p>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              This statement is published in the form required by the Chrome Web Store User
              Data Policy.
            </p>
          </div>
        )}

        {/* ---- Table of contents ---- */}
        {policy.sections.length > 1 && (
          <nav aria-label="On this page" className="glass mt-10 rounded-lg p-5">
            <h2 className="telemetry text-slate-300">On this page</h2>
            <ul className="mt-3 space-y-2">
              {policy.sections.map((s) => (
                <li key={s.heading}>
                  <a
                    href={`#${anchorId(s.heading)}`}
                    className="text-sm font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    {s.heading}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {/* ---- Sections ---- */}
        {policy.sections.map((s) => (
          <section
            key={s.heading}
            id={anchorId(s.heading)}
            aria-label={s.heading}
            className="mt-12 scroll-mt-24"
          >
            <h2 className="h-display text-2xl">{s.heading}</h2>
            <div className="mt-4 text-slate-300">
              <PolicyBody body={s.body} />
            </div>
          </section>
        ))}

        {/* ---- Back to the extension ---- */}
        <div className="mt-16 rounded-lg border border-slate-800 bg-slate-950/60 p-6 text-center">
          <p className="leading-relaxed text-slate-300">
            That is the whole policy — what {rec.identity.name} reads, what it stores, and
            what it never does.
          </p>
          <Link to={extensionPath} className="btn-primary mt-5 inline-flex">
            About {rec.identity.name} <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
