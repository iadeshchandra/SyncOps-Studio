import { useEffect, useMemo, useState } from 'react';
import {
  injectJsonLd,
  setCanonical,
  setMetaImage,
  setOgType,
  setPageMeta,
} from '../lib/meta';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileQuestion, Link2, Rocket, Share2 } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ArticleBody, { extractHeadings, YouTubeEmbed } from '../components/ArticleBody';
import NoteComments from '../components/NoteComments';
import { copyText } from '../lib/report';
import { ArticleCard } from './Notes';
import { useHireModal } from '../components/HireModal';
import {
  formatArticleDate,
  getArticleDoc,
  readingTimeMinutes,
  useArticles,
  type Article,
} from '../lib/articles';
import { proofImageDimensions } from '../data/articles';

const SITE_ORIGIN = 'https://syncopsstudio.web.app';
/** og:image is only worth setting from the cover when the data URL is
 * small enough for social scrapers to bother with (~200KB of data URL).
 * Otherwise the note falls back to the studio's hosted brand image, so
 * a shared link never renders as bare text. */
const OG_IMAGE_MAX_LENGTH = 200_000;
const OG_IMAGE_FALLBACK = `${SITE_ORIGIN}/og-image.png`;
/** The byline every field note carries — the studio's pitch is that you
 * always talk to the builder, so the builder signs the notes. */
const NOTE_AUTHOR = 'Adesh Chandra';
const NOTE_AUTHOR_CREDENTIAL = 'Founder & tracking architect, SyncOps Studio';

/** Share row for a field note — the same pattern the tool reports use:
 * the browser's own share sheet where it exists, a copy-link fallback
 * everywhere else. A cancelled share is never an error. */
function ShareNote({ title, url }: { title: string; url: string }) {
  const [note, setNote] = useState('');
  const share = async () => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title, url });
          return;
        } catch {
          /* cancelled or failed — fall through to the copy fallback */
        }
      }
      await copyText(url);
      setNote('Link copied — paste it anywhere.');
    } catch {
      setNote('Sharing is not available in this browser.');
    }
  };
  const copy = async () => {
    try {
      await copyText(url);
      setNote('Link copied — paste it anywhere.');
    } catch {
      setNote('Copying is not available in this browser.');
    }
  };
  return (
    <div className="mx-auto max-w-4xl px-4 pb-14 sm:px-6">
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-800/60 pt-6">
        <span className="text-sm font-semibold text-slate-300">Share this note</span>
        <button
          type="button"
          onClick={() => void share()}
          className="btn-ghost inline-flex items-center gap-1.5"
        >
          <Share2 className="h-4 w-4" /> Share
        </button>
        <button
          type="button"
          onClick={() => void copy()}
          className="btn-ghost inline-flex items-center gap-1.5"
        >
          <Link2 className="h-4 w-4" /> Copy link
        </button>
        {note && <span className="text-sm text-slate-400">{note}</span>}
      </div>
    </div>
  );
}

export default function NoteDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { openHireModal } = useHireModal();
  const [article, setArticle] = useState<Article | null | undefined>(undefined);
  const { articles: publishedNotes } = useArticles();

  useEffect(() => {
    let cancelled = false;
    setArticle(undefined);
    if (slug) {
      void getArticleDoc(slug).then((a) => {
        if (!cancelled) setArticle(a);
      });
    }
    window.scrollTo(0, 0);
    return () => {
      cancelled = true;
    };
  }, [slug]);

  /* SEO: title/description from the post's SEO fields when present,
   * canonical pinned to the public URL, Article JSON-LD injected for
   * the lifetime of the page and cleaned up on the way out. */
  useEffect(() => {
    if (!article) return;
    const title =
      article.seoTitle?.trim() || `${article.title} — SyncOps Studio`;
    const description =
      article.metaDescription?.trim() ||
      article.excerpt?.trim() ||
      'A SyncOps Studio field note from a real tracking engagement.';
    setPageMeta(title, description);
    const canonical = `${SITE_ORIGIN}/notes/${article.id}`;
    setCanonical(canonical);
    setOgType('article');
    const ogImage =
      article.coverDataUrl && article.coverDataUrl.length < OG_IMAGE_MAX_LENGTH
        ? article.coverDataUrl
        : OG_IMAGE_FALLBACK;
    setMetaImage(ogImage);
    const removeJsonLd = injectJsonLd('article-jsonld', {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: article.title,
      description,
      datePublished: article.publishedAt,
      dateModified: article.updatedAt || article.publishedAt,
      author: { '@type': 'Person', name: NOTE_AUTHOR, jobTitle: 'Founder & tracking architect' },
      publisher: { '@type': 'Organization', name: 'SyncOps Studio' },
      mainEntityOfPage: canonical,
      image: ogImage,
    });
    return () => {
      removeJsonLd();
      setMetaImage(null);
    };
  }, [article]);

  const headings = useMemo(
    () => (article ? extractHeadings(article.body) : []),
    [article],
  );

  const related = useMemo(() => {
    if (!article) return [];
    const others = publishedNotes.filter((a) => a.id !== article.id);
    const byCornerstoneThenOrder = (x: Article, y: Article) =>
      Number(y.cornerstone === true) - Number(x.cornerstone === true) ||
      x.order - y.order;
    const scored = others
      .map((a) => {
        let score = 0;
        if (article.category && a.category === article.category) score += 2;
        score += a.tags.filter((t) => article.tags.includes(t)).length;
        return { a, score };
      })
      .filter((x) => x.score > 0)
      .sort((x, y) => byCornerstoneThenOrder(x.a, y.a) || y.score - x.score)
      .map((x) => x.a);
    /* No dead ends: when topical matches run out, fill the rail with the
     * remaining notes — cornerstones first, then display order — so the
     * reader always has somewhere good to go next. */
    const picked = scored.slice(0, 3);
    if (picked.length < 3) {
      const rest = others
        .filter((a) => !picked.some((p) => p.id === a.id))
        .sort(byCornerstoneThenOrder);
      picked.push(...rest.slice(0, 3 - picked.length));
    }
    return picked;
  }, [article, publishedNotes]);

  if (article === undefined) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main id="main" className="mx-auto max-w-4xl px-4 py-24 sm:px-6">
          <div className="h-5 w-32 animate-pulse rounded bg-slate-800" />
          <div className="mt-6 h-10 w-3/4 animate-pulse rounded bg-slate-800" />
          <div className="mt-3 h-10 w-1/2 animate-pulse rounded bg-slate-800" />
          <div className="mt-8 h-4 w-full animate-pulse rounded bg-slate-800/70" />
          <div className="mt-2 h-4 w-5/6 animate-pulse rounded bg-slate-800/70" />
          <div className="mt-2 h-4 w-2/3 animate-pulse rounded bg-slate-800/70" />
        </main>
        <Footer />
      </div>
    );
  }

  if (article === null) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Header />
        <main className="mx-auto max-w-4xl px-4 py-24 sm:px-6">
          <div className="glass flex flex-col items-center rounded-lg px-6 py-16 text-center">
            <FileQuestion className="h-8 w-8 text-slate-500" />
            <p className="h-display mt-4 text-lg text-slate-200">Note not found</p>
            <p className="mt-2 max-w-sm text-sm text-slate-400">
              This field note doesn't exist — it may have been moved, renamed, or
              unpublished.
            </p>
            <Link to="/notes" className="btn-ghost mt-6">
              <ArrowLeft className="h-4 w-4" /> Back to field notes
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const showUpdated =
    article.updatedAt && article.updatedAt !== article.publishedAt;

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main>
        {/* Article header */}
        <div className="relative overflow-hidden border-b border-slate-800/60">
          <div
            className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500/70 via-emerald-400/30 to-transparent"
            aria-hidden="true"
          />
          <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:py-20">
            <Link
              to="/notes"
              className="inline-flex items-center gap-1.5 py-1 font-mono text-xs tracking-[0.14em] text-slate-400 transition-colors hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              ALL FIELD NOTES
            </Link>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <span className="telemetry text-emerald-400">
                {formatArticleDate(article.publishedAt)}
              </span>
              {showUpdated && (
                <span className="telemetry text-slate-500">
                  Updated {formatArticleDate(article.updatedAt!)}
                </span>
              )}
              <span className="telemetry text-slate-500">
                {readingTimeMinutes(article.body)} min read
              </span>
              {article.category && (
                <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-300">
                  {article.category}
                </span>
              )}
              {article.tags.map((t) => (
                <span
                  key={t}
                  className="rounded border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400"
                >
                  {t}
                </span>
              ))}
            </div>
            <h1 className="h-display mt-5 text-3xl leading-tight sm:text-5xl">
              {article.title}
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400">
              {article.excerpt}
            </p>
            {/* Byline — the studio's pitch is "you always talk to the
                builder", so the builder signs the notes. */}
            <div className="mt-7 flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 font-mono text-xs font-bold tracking-wide text-emerald-300"
              >
                AC
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-100">By {NOTE_AUTHOR}</p>
                <p className="text-xs leading-relaxed text-slate-500">{NOTE_AUTHOR_CREDENTIAL}</p>
              </div>
            </div>
          </div>
        </div>

        {(article.coverDataUrl || article.client || article.problem || article.fix || article.result) && (
          <div className="mx-auto max-w-4xl px-4 pt-12 sm:px-6">
            {article.coverDataUrl && (
              <img
                src={article.coverDataUrl}
                alt={article.title}
                className="aspect-[16/9] w-full rounded-lg border border-slate-800 object-cover"
              />
            )}
            {(article.client || article.problem || article.fix || article.result) && (
              <dl className="mt-10 grid gap-6 sm:grid-cols-2">
                {article.client && (
                  <div>
                    <dt className="telemetry text-cyan-400">THE CLIENT</dt>
                    <dd className="mt-2 leading-relaxed text-slate-300">{article.client}</dd>
                  </div>
                )}
                {article.problem && (
                  <div>
                    <dt className="telemetry text-cyan-400">THE PROBLEM</dt>
                    <dd className="mt-2 leading-relaxed text-slate-300">{article.problem}</dd>
                  </div>
                )}
                {article.fix && (
                  <div>
                    <dt className="telemetry text-cyan-400">WHAT WAS DONE</dt>
                    <dd className="mt-2 leading-relaxed text-slate-300">{article.fix}</dd>
                  </div>
                )}
                {article.result && (
                  <div>
                    <dt className="telemetry text-cyan-400">THE RESULT</dt>
                    <dd className="mt-2 leading-relaxed text-slate-300">{article.result}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )}

        {/* Hero video */}
        {article.videoYoutubeId && (
          <div className="mx-auto max-w-4xl px-4 pt-12 sm:px-6">
            <YouTubeEmbed
              youtubeId={article.videoYoutubeId}
              title={article.videoTitle}
            />
          </div>
        )}

        {/* Body */}
        <article className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
          {headings.length >= 3 && (
            <nav aria-label="On this page" className="glass mb-10 rounded-lg p-5 sm:p-6">
              <p className="telemetry text-slate-400">ON THIS PAGE</p>
              <ul className="mt-3 space-y-2">
                {headings.map((h) => (
                  <li key={h.id}>
                    <a
                      href={`#${h.id}`}
                      className="inline-block py-1 text-sm text-slate-300 underline-offset-4 transition-colors hover:text-white hover:underline"
                    >
                      {h.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <ArticleBody body={article.body} />
        </article>

        <ShareNote title={article.title} url={`${SITE_ORIGIN}/notes/${article.id}`} />

        {/* Verified in the platform — proof gallery. Screenshots from
            the live job behind the note; presentation only, rendered
            only when the note actually carries proof images. */}
        {article.proofImages && article.proofImages.length > 0 && (
          <section
            aria-label="Verified in the platform"
            className="mx-auto max-w-4xl px-4 pb-20 sm:px-6"
          >
            <p className="telemetry text-emerald-400">PLATFORM PROOF</p>
            <h2 className="h-display mt-2 text-2xl">Verified in the platform</h2>
            <div className="mt-6 grid gap-6 sm:grid-cols-2">
              {article.proofImages.map((p, i) => {
                const dims =
                  p.width && p.height
                    ? { width: p.width, height: p.height }
                    : proofImageDimensions(p.src);
                return (
                <figure key={`${article.id}-proof-${i}`} className="min-w-0">
                  <img
                    src={p.src}
                    alt={p.caption}
                    loading="lazy"
                    width={dims?.width}
                    height={dims?.height}
                    className="h-auto w-full rounded-lg border border-slate-800 object-cover"
                  />
                  {p.caption && (
                    <figcaption className="mt-2 text-xs leading-relaxed text-slate-500">
                      {p.caption}
                    </figcaption>
                  )}
                </figure>
                );
              })}
            </div>
            <p className="mt-6 text-xs leading-relaxed text-slate-500">
              Screenshots from the live job. Client details are blurred or
              covered where they are not already public.
            </p>
          </section>
        )}

        {/* CTA row */}
        <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
          <section className="glass relative overflow-hidden rounded-lg p-6 sm:p-8">
            <div className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl" />
            <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-md">
                <p className="eyebrow">Sound familiar?</p>
                <h2 className="h-display mt-2 text-2xl">
                  Get your stack audited and rebuilt.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">
                  We measure exactly how much signal your ad platforms are losing,
                  then rebuild the pipeline server-side — deduplicated, consented,
                  and matched.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:items-end">
                <button type="button" className="btn-primary" onClick={() => openHireModal()}>
                  <Rocket className="h-4 w-4" /> Start a project
                </button>
                <Link
                  to="/notes"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 transition-colors hover:text-white"
                >
                  More field notes
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </section>
        </div>

        {/* Discussion — approved comments public, own pending visible
            to their author; the component degrades on its own and can
            never break the article around it. */}
        <div className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
          <NoteComments postId={article.id} />
        </div>

        {/* Related notes — no dead ends */}
        {related.length > 0 && (
          <div className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
            <div className="flex items-end justify-between gap-4">
              <h2 className="h-display text-2xl">Keep reading</h2>
              <Link
                to="/notes"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 transition-colors hover:text-white"
              >
                All field notes
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((a) => (
                <ArticleCard key={a.id} article={a} />
              ))}
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
