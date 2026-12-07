import { Link } from 'react-router-dom';
import { ArrowRight, Wrench } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';
import { usePublicTools } from '../lib/tools';

export default function Tools() {
  useConfigPageMeta('tools');
  // Console-saved visibility (Tools tab) over the code defaults; hidden
  // tools never reach this list. The hub is the one place a 'soon' tool
  // is shown at all — as a card with no link, labelled coming soon.
  const { tools } = usePublicTools();

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">free studio tools</p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Tools that show their working</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          The same instruments the studio uses in paid audits, published free. No sign-up, no
          email wall before a result, and every estimate prints its formula and assumptions —
          a number you cannot inspect is a number you should not trust.
        </p>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) =>
            tool.status === 'live' ? (
              <Link
                key={tool.slug}
                to={`/tools/${tool.slug}`}
                className="glass group flex flex-col rounded-lg p-6 transition-colors hover:border-cyan-700"
              >
                <p className="flex items-center gap-2 text-emerald-400">
                  <Wrench className="h-4 w-4" />
                  <span className="telemetry">{tool.phase}</span>
                </p>
                <h2 className="h-display mt-3 text-xl">{tool.name}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{tool.blurb}</p>
                <p className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold text-cyan-300">
                  Open the tool <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </p>
              </Link>
            ) : (
              <div key={tool.slug} className="glass rounded-lg p-6 opacity-70">
                <p className="flex items-center gap-2">
                  <span className="telemetry text-slate-400">{tool.phase}</span>
                  <span className="rounded-full border border-slate-700 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-slate-400">
                    Coming soon
                  </span>
                </p>
                <h2 className="h-display mt-3 text-xl text-slate-300">{tool.name}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{tool.blurb}</p>
              </div>
            ),
          )}
        </div>

        <section className="mt-16 max-w-3xl">
          <h2 className="h-display text-2xl">How these tools treat your data</h2>
          <p className="mt-3 leading-relaxed text-slate-400">
            Everything runs in your browser. The calculators and builders send nothing to a
            server — close the tab and the numbers are gone. Two checkers are the exception:
            the Tracking Checker and the Pixel Auditor read the public page you name through
            a relay, because a scan has to fetch the page to scan it — nothing else leaves
            the tab. Where a tool offers a full report
            by email, the email is the only thing collected, and only when you ask for the
            report. Estimates are labelled as estimates, with the formula on the page; a
            checker result always shows the evidence it found, and &ldquo;not found&rdquo; is
            reported as &ldquo;not found in public code&rdquo; — never as &ldquo;not
            installed&rdquo;.
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
