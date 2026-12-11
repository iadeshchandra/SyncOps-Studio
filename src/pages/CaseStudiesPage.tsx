import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Header from '../components/Header';
import ArticleCover from '../components/ArticleCover';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';
import { formatArticleDate, useArticles } from '../lib/articles';

export default function CaseStudiesPage() {
  const { articles, loading } = useArticles();
  const cases = articles.filter((a) => a.tags.some((t) => t.toLowerCase() === 'case study'));
  useConfigPageMeta('case-studies');

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main">
        <div className="mx-auto max-w-7xl px-4 pt-12 sm:px-6">
          <p className="eyebrow mb-4">Case Studies</p>
          <h1 className="h-display max-w-3xl text-3xl sm:text-4xl">
            Documented repairs, not testimonials with charts
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-400">
            Each report below is a real engagement with the client&apos;s details removed:
            what was broken, how it was found, what fixed it, and the proof it worked.
            The numbers we claim anywhere are the ones you can check.
          </p>
        </div>

        <div className="mx-auto mt-14 max-w-7xl px-4 pb-20 sm:px-6">
          <p className="eyebrow mb-4">Field reports</p>
          <h2 className="h-display text-2xl sm:text-3xl">From the repair bench</h2>
          {loading ? (
            <div className="mt-8 grid gap-6 md:grid-cols-2" role="status" aria-label="Loading reports">
              {[0, 1, 2].map((i) => (
                <div key={i} className="glass animate-pulse rounded-lg p-6 sm:p-8">
                  <div className="h-3 w-24 rounded bg-slate-800" />
                  <div className="mt-4 h-6 w-3/4 rounded bg-slate-800" />
                  <div className="mt-3 h-4 w-full rounded bg-slate-800" />
                  <div className="mt-2 h-4 w-2/3 rounded bg-slate-800" />
                </div>
              ))}
            </div>
          ) : cases.length === 0 ? (
            <p className="mt-6 max-w-2xl text-sm leading-relaxed text-slate-400">
              The written reports are being prepared for publication. In the meantime the
              studio's review record is the proof — every word of it public on Fiverr and
              collected on the Reviews page.
            </p>
          ) : (
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {cases.map((a) => (
                <article key={a.id} className="glass card-hover relative flex flex-col overflow-hidden rounded-lg p-6 sm:p-8">
                  <div
                    className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-500/70 via-emerald-400/30 to-transparent"
                    aria-hidden="true"
                  />
                  <ArticleCover article={a} />
                  <div className="flex items-center justify-between gap-3">
                    <span className="telemetry text-emerald-400">{formatArticleDate(a.publishedAt)}</span>
                    <span className="telemetry text-slate-400">CASE STUDY</span>
                  </div>
                  <h3 className="h-display mt-4 text-2xl">{a.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-400">{a.excerpt}</p>
                  {(a.problem || a.fix || a.result) && (
                    <div className="mt-4 flex-1 space-y-3">
                      {a.problem && (
                        <div>
                          <p className="telemetry text-slate-400">Before — the problem</p>
                          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{a.problem}</p>
                        </div>
                      )}
                      {a.fix && (
                        <div>
                          <p className="telemetry text-slate-400">What we did</p>
                          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{a.fix}</p>
                        </div>
                      )}
                      {a.result && (
                        <div className="rounded-md border border-emerald-900/60 bg-emerald-950/40 px-3 py-2">
                          <p className="telemetry text-emerald-400">After — the result</p>
                          <p className="mt-1.5 text-sm leading-relaxed text-emerald-200">{a.result}</p>
                        </div>
                      )}
                    </div>
                  )}
                  {!a.problem && !a.fix && !a.result && <div className="flex-1" />}
                  <Link
                    to={`/notes/${a.id}`}
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-slate-200 transition-colors hover:text-white"
                  >
                    Read the report
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </article>
              ))}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
