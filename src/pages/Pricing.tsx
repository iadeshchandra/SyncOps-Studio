import { Link } from 'react-router-dom';
import { ArrowRight, Check, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';
import { usePublicServiceLines } from '../lib/siteConfig';
import { displayPrice, VERIFICATION_GUARANTEE } from '../data/services';
import { useHireModal } from '../components/HireModal';
import PackageCard from '../components/PackageCard';

export default function Pricing() {
  const lines = usePublicServiceLines();
  const { openHireModal } = useHireModal();
  useConfigPageMeta('pricing');

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">pricing</p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Every package, every price</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          One-time engineering fees — no hourly billing, no percentage of ad
          spend. You pay once for the build; the setup is yours, and its running
          cost (typically $20–100/month in cloud fees, paid by you to the cloud provider)
          is the only recurring number. The one optional exception is Measurement
          Assurance, a $99/month care service — never required, there if you want
          us watching it afterwards.
        </p>

        {lines.map((line) => (
          <section key={line.id} className="mt-14">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="h-display text-2xl text-slate-100">{line.name}</h2>
                <p className="mt-1 text-sm text-slate-400">{line.tagline}</p>
              </div>
              <Link
                to={`/services/${line.id}`}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
              >
                Full details &amp; feature lists
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              {line.packages.map((pkg) => (
                <PackageCard
                  key={pkg.id}
                  name={pkg.name}
                  blurb={pkg.blurb}
                  price={displayPrice(pkg)}
                  features={pkg.features}
                  featureLimit={3}
                  ctaLabel={`Start with ${pkg.name}`}
                  onStart={() => openHireModal({ packageId: pkg.id })}
                />
              ))}
            </div>
          </section>
        ))}

        <div className="glass mt-14 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="h-display text-xl text-slate-100">Your shape doesn’t fit a package?</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
              Multiple stores, an agency roster, a stack that mixes platforms — describe it
              once and get a fixed scope at a fixed price, scoped from these same published
              rates, within one business day.
            </p>
          </div>
          <Link to="/quote" className="btn-primary shrink-0 whitespace-nowrap">
            Get a fixed quote
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="glass mt-14 rounded-lg border-emerald-800/40 p-6">
          <div className="flex gap-3">
            <ShieldCheck className="mt-1 h-6 w-6 shrink-0 text-emerald-300" />
            <div>
              <h2 className="h-display text-xl text-slate-100">The Verification Guarantee</h2>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">
                {VERIFICATION_GUARANTEE}
              </p>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-400">
                It covers every measurement package — Server-Side Tracking & CAPI Setup, Analytics &amp;
                Pixel Setup and ChatGPT Ads Measurement — and Deep Test + Fix &amp; Verify.
                It is a promise about our workmanship: whether the events verify. What your
                ads earn is never something an honest studio can promise, so we never do.
                Every delivery ships with a verification pack — the recorded test-log checks
                behind this promise — so you can re-check each row in your own platform
                test tools.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-14 grid gap-6 lg:grid-cols-2">
          <div className="glass rounded-lg p-6">
            <h2 className="h-display text-xl text-slate-100">How payment works</h2>
            <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-slate-300">
              {[
                'After you place an order, your client portal shows the studio\u2019s own payment details — bKash, Wise or Payoneer. You pay the studio directly, never an app wallet.',
                'Put your order reference in the payment note and file the claim in your portal; it is verified against the studio\u2019s records by transaction ID.',
                'Never trust payment details sent by email. Portal-only is a rule that protects you.',
                'Prefer a marketplace? The same packages can be ordered through Fiverr, under its terms.',
              ].map((t) => (
                <li key={t} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="glass rounded-lg p-6">
            <h2 className="h-display text-xl text-slate-100">If it does not work out</h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-400">
              Before work starts, verified payments come back in full, minus only a fee the
              payment rail itself keeps. After work starts, stages not yet delivered are
              refunded pro-rata; delivered and accepted stages are not refundable, and you
              keep their artifacts, exports and documentation. Refunds return over the same
              rail within 10 business days.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              The complete policy — revisions, timelines, your data rights — is on the{' '}
              <Link to="/terms" className="font-semibold text-cyan-300 underline decoration-cyan-800 underline-offset-2 hover:text-cyan-200">
                Terms &amp; Refunds page
              </Link>
              , written to be read before you pay.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Not sure which package fits? The{' '}
              <Link to="/faq" className="font-semibold text-cyan-300 hover:text-cyan-200">
                FAQ
              </Link>{' '}
              answers it honestly — including when the answer is a cheaper tool instead.
            </p>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
