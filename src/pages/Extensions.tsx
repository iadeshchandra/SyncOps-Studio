import { Link } from 'react-router-dom';
import { ArrowRight, Puzzle } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ExtensionCard from '../components/ExtensionCard';
import { usePageMeta } from '../lib/meta';
import { usePublicExtensions } from '../lib/extensions';

/**
 * The Extensions hub — every live extension record on one page. The
 * grid renders entirely from records (console-managed `extensions`
 * collection over the compiled-in defaults): adding an extension in
 * the console adds its card here with no code change, and hiding or
 * archiving a record removes it here, from its page, from the header
 * menu and from the sitemap pipeline together.
 */
export default function Extensions() {
  const { extensions } = usePublicExtensions();
  usePageMeta(
    'Chrome Extensions — SyncOps Studio',
    'Free Chrome extensions from SyncOps Studio. Honest, local-first tools that show you what your tracking is actually doing — no data collected, ever.',
  );

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">extensions</p>
        <h1 className="h-display mt-3 text-3xl sm:text-4xl">SyncOps Extensions</h1>
        <p className="mt-4 max-w-3xl leading-relaxed text-slate-400">
          Free Chrome extensions from SyncOps Studio — small, honest tools that show you
          what your tracking is actually doing.
        </p>
        <p className="mt-3 max-w-3xl leading-relaxed text-slate-400">
          Every SyncOps extension runs locally in your browser, collects no data, and
          says plainly what it can and cannot see. No account, no sign-up, nothing sent
          anywhere.
        </p>

        {extensions.length > 0 ? (
          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {extensions.map((rec) => (
              <ExtensionCard key={rec.identity.slug} rec={rec} />
            ))}
          </div>
        ) : (
          <div className="glass mt-10 flex flex-col items-center rounded-lg px-6 py-16 text-center">
            <Puzzle className="h-8 w-8 text-slate-600" />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
              No extensions are published right now. When one ships, it appears here —
              this page is generated from the extension records, not hand-built.
            </p>
          </div>
        )}

        <section aria-label="How installation works" className="mt-16 max-w-3xl">
          <h2 className="h-display text-2xl">Two ways in — and we label which is which</h2>
          <p className="mt-3 leading-relaxed text-slate-400">
            When an extension is in the Chrome Web Store, its card shows an{' '}
            <strong className="text-slate-200">Add to Chrome</strong> button and
            installation is one click.
          </p>
          <p className="mt-3 leading-relaxed text-slate-400">
            Before store approval, an extension is offered as a direct download instead.
            Installing it means turning on Chrome&apos;s Developer mode and choosing{' '}
            <strong className="text-slate-200">Load unpacked</strong> — about a minute,
            with step-by-step instructions on the extension&apos;s page. We never dress
            that up as one-click: if a card does not show an Add to Chrome button, it is
            not in the Store yet.
          </p>
        </section>

        <section aria-label="Privacy principle" className="mt-12 max-w-3xl">
          <h2 className="h-display text-2xl">Private by design</h2>
          <p className="mt-3 leading-relaxed text-slate-400">
            SyncOps extensions are built to inspect, not to collect. They run on your
            machine, hold no account, and transmit nothing. Each extension has its own
            plain-language privacy page, linked from its card — what it accesses, what
            it stores locally, and for how long.
          </p>
        </section>

        <div className="glass mt-12 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="h-display text-lg text-slate-100">
              An extension sees the browser side. The server side needs a different check.
            </h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Browser pixels are only half of modern tracking. The server-side half —
              Conversions API — cannot be seen from a browser at all; it is verified
              inside each platform&apos;s own test tools and with a structured audit.
              That is what the SyncOps Deep Test is for.
            </p>
          </div>
          <Link to="/services/deep-test" className="btn-primary shrink-0 whitespace-nowrap">
            See the Deep Test
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
