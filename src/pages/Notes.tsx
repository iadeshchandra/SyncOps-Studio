import { useMemo, useState } from 'react';
import { useConfigPageMeta } from '../lib/meta';
import { Link } from 'react-router-dom';
import { ArrowRight, NotebookPen, Search } from 'lucide-react';
import Header from '../components/Header';
import ArticleCover from '../components/ArticleCover';
import Footer from '../components/Footer';
import { cx } from '../lib/format';
import { formatArticleDate, useArticles, type Article } from '../lib/articles';
import { ARTICLE_CATEGORIES } from '../data/articles';

export function ArticleCard({ article }: { article: Article }) {
  return (
    <article className="glass card-hover relative flex flex-col overflow-hidden rounded-lg p-6 sm:p-8">
      <div
        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500/70 via-emerald-400/30 to-transparent"
        aria-hidden="true"
      />
      <ArticleCover article={article} />
      <div className="flex items-center justify-between gap-3">
        <span className="telemetry text-emerald-400">{formatArticleDate(article.publishedAt)}</span>
        <span className="telemetry text-slate-600">FIELD NOTE</span>
      </div>

      <h3 className="h-display mt-4 text-2xl">{article.title}</h3>
      <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-400">{article.excerpt}</p>

      {article.tags.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-1.5">
          {article.tags.map((t) => (
            <span
              key={t}
              className="rounded border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      <Link
        to={`/notes/${article.id}`}
        className="mt-6 inline-flex items-center gap-1.5 py-1 text-sm font-semibold text-slate-200 transition-colors hover:text-white"
      >
        Read note
        <ArrowRight className="h-4 w-4" />
      </Link>
    </article>
  );
}

function SkeletonGrid() {
  return (
    <div className="mt-10 grid gap-6 md:grid-cols-2" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="glass rounded-lg p-6 sm:p-8">
          <div className="h-5 w-28 animate-pulse rounded bg-slate-800" />
          <div className="mt-4 h-7 w-3/4 animate-pulse rounded bg-slate-800" />
          <div className="mt-3 h-4 w-full animate-pulse rounded bg-slate-800/70" />
          <div className="mt-2 h-4 w-2/3 animate-pulse rounded bg-slate-800/70" />
        </div>
      ))}
    </div>
  );
}

export default function Notes() {
  const { articles, loading } = useArticles();
  const [category, setCategory] = useState<string>('All');
  const [query, setQuery] = useState('');

  useConfigPageMeta('notes');

  /** Category chips only for shelves that actually hold a note. */
  const presentCategories = useMemo(
    () => ARTICLE_CATEGORIES.filter((c) => articles.some((a) => a.category === c)),
    [articles],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (!q) return true;
      const haystack = [a.title, a.excerpt, a.category ?? '', ...a.tags]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [articles, category, query]);

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
          <p className="eyebrow mb-4">Field Notes</p>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="h-display text-3xl sm:text-4xl">
                Notes from the
                <br />
                measurement layer.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-slate-400">
                What we learn auditing and rebuilding tracking stacks for a living —
                signal loss, match quality, consent, and the plumbing in between.
                No growth hacks, no invented numbers: just how the platforms
                actually work.
              </p>
            </div>
            <span className="telemetry hidden items-center gap-2 lg:inline-flex">
              <NotebookPen className="h-4 w-4 text-emerald-400" />
              {articles.length} published
            </span>
          </div>

          {!loading && articles.length > 0 && (
            <div className="mt-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-2">
                {['All', ...presentCategories].map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={cx(
                      'rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors',
                      category === c
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700/80 bg-slate-900/60 text-slate-400 hover:border-slate-600 hover:text-slate-200',
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <label className="relative block w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search titles & topics…"
                  className="w-full rounded-full border border-slate-700/80 bg-slate-900/60 py-2 pl-9 pr-4 text-base text-slate-200 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none"
                />
              </label>
            </div>
          )}

          {loading ? (
            <SkeletonGrid />
          ) : articles.length === 0 ? (
            <div className="glass mt-10 rounded-lg px-6 py-16 text-center">
              <p className="h-display text-base text-slate-300">No notes published yet</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-slate-400">
                The first field note is being written. Check back soon.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="glass mt-10 rounded-lg px-6 py-16 text-center">
              <p className="h-display text-base text-slate-300">No notes match</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-slate-400">
                Nothing on this shelf matches that search yet — try a different
                word, or browse the full list.
              </p>
              <button
                type="button"
                className="btn-ghost mt-6"
                onClick={() => {
                  setCategory('All');
                  setQuery('');
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="mt-10 grid gap-6 md:grid-cols-2">
              {filtered.map((a) => (
                <ArticleCard key={a.id} article={a} />
              ))}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
