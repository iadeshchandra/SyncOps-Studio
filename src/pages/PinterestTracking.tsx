import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import FaqList, { type FaqItem } from '../components/FaqList';
import PackageCard from '../components/PackageCard';
import ProofStrip from '../components/ProofStrip';
import { useHireModal } from '../components/HireModal';
import { useConfigPageMeta, useJsonLd } from '../lib/meta';
import { displayPrice, getServiceLine, packagePriceUsd, VERIFICATION_GUARANTEE } from '../data/services';

/**
 * Pinterest Tag & Conversions API Setup — the studio's first dedicated
 * platform page (AI Recommendation System, 2026-12-03).
 *
 * This page is NOT a new service line: the services book is
 * console-managed and its save path drops code-only lines, so a fake
 * "Pinterest" line would vanish. Pinterest setup is honestly delivered
 * under the published Analytics & Pixel Setup line — the page says so,
 * renders that line's real packages, and invents no Pinterest price.
 * The page exists so a buyer (or an AI assistant) looking for Pinterest
 * tracking specifically can find, understand and cite the service.
 */

const PROBLEMS: { title: string; body: string }[] = [
  {
    title: 'The browser tag alone flies half-blind',
    body: 'A Pinterest tag on its own is a browser event — and iOS restrictions and ad blockers quietly thin browser events out. In the documented Kajabi engagement behind this page, Pinterest was receiving only what survived that thinning, and optimising on it.',
  },
  {
    title: 'No server half at all',
    body: 'Without the Conversions API there is no second path for a conversion to travel. Every blocked or dropped tag is a sale Pinterest never hears about — the exact gap server-side events exist to close.',
  },
  {
    title: 'The naive fix double-counts',
    body: 'Bolt server events onto a live tag without a shared event_id and every checkout arrives twice. Pinterest then optimises on doubled data — worse than incomplete data, because it looks healthy.',
  },
  {
    title: 'Catalogue events are only as good as their data',
    body: 'Pinterest matches your funnel events — page views, sign-ups, checkouts — against your products. Events that arrive thin, late or duplicated teach the catalogue and the campaigns the wrong lesson.',
  },
];

const DELIVERED: string[] = [
  'Pinterest tag (pintrk) installed and verified — through GTM, in your own container',
  'Server-side Pinterest Conversions API, built in matched web and server GTM containers',
  'One shared event_id on every browser/server pair, so Pinterest deduplicates instead of double-counting',
  'The full funnel wired: page views, sign-ups and checkouts, each carrying its identifiers',
  'Every event held in test mode and verified in Pinterest’s own test tools before anything publishes',
  'Handover: both containers, the event map, and the recorded verification checks',
];

const PINTEREST_FAQS: FaqItem[] = [
  {
    q: 'I already have the Pinterest tag. Why add the Conversions API?',
    a: 'Because the tag alone only reports what survives the browser. iOS restrictions and ad blockers remove a share of those events before Pinterest ever sees them, and there is no way to know which share on any given day. The Conversions API gives each event a second, server-side path. With a shared event_id the two paths merge into one conversion — the setup this page sells, and the one documented in our Kajabi case note.',
  },
  {
    q: 'Will running both double-count my conversions?',
    a: 'Not if it is built properly — and double-counting is exactly what the test-mode stage exists to catch. Each browser event and its server twin carry the same event_id, which is the key Pinterest uses to deduplicate the pair. Every event is watched landing in Pinterest’s test tools before the containers publish; a checkout that lands twice in testing is a warning, not a result, and it gets fixed before anything goes live.',
  },
  {
    q: 'How much does Pinterest setup cost?',
    a: 'There is no separate Pinterest price, and we are not inventing one here. Pinterest work is delivered under our published Analytics & Pixel Setup packages — Pixel Foundation at $590, Full-Funnel Tracking at $1,490, Measurement Partner at $2,900. Which one fits depends on your funnel and whether server-side events are in scope; the free audit exists to answer that honestly, including when the answer is that you need none of them.',
  },
  {
    q: 'How is the work verified?',
    a: `${VERIFICATION_GUARANTEE} For Pinterest that means, concretely: server events are sent in test mode and watched inside Pinterest’s own test tools — did each event fire on the right trigger, carry its identifiers, and match its browser twin’s event_id exactly — before the containers publish.`,
  },
  {
    q: 'My store is not on Kajabi. Does this still apply?',
    a: 'Yes. The documented engagement happened to be a Kajabi course business; the method is matched web and server GTM containers, which is platform-agnostic. The studio works with Shopify, WooCommerce, Wix, Squarespace, ClickFunnels, GoHighLevel and custom headless builds — if GTM can run on it, the same setup applies.',
  },
  {
    q: 'What do you need from me to start?',
    a: 'Access to your Pinterest advertiser account and your GTM containers (via the encrypted vault — never by email), plus the store or funnel the events belong to. Scoping happens in writing, so every figure and promise stays on the record.',
  },
];

export default function PinterestTracking() {
  const { openHireModal } = useHireModal();
  useConfigPageMeta('servicePinterest');

  // The book line this page is delivered under — packages, prices and
  // blurb all read from it, never retyped here.
  const analytics = getServiceLine('analytics');

  useJsonLd('pinterest-service-schema', {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: 'Pinterest Tag & Conversions API Setup',
    serviceType: 'Pinterest Tag and Conversions API setup',
    description:
      'Pinterest tag installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Pinterest’s own test tools. Delivered under the Analytics & Pixel Setup packages.',
    url: 'https://syncopsstudio.web.app/services/pinterest-tracking',
    provider: {
      '@type': 'ProfessionalService',
      name: 'SyncOps Studio',
      url: 'https://syncopsstudio.web.app/',
      email: 'iadeshchandra@gmail.com',
      sameAs: ['https://www.fiverr.com/adesh_chandra'],
    },
    offers: analytics.packages
      .filter((pkg) => packagePriceUsd(pkg) > 0)
      .map((pkg) => ({
        '@type': 'Offer',
        name: `${pkg.name} (Analytics & Pixel Setup)`,
        description: pkg.blurb,
        price: packagePriceUsd(pkg),
        priceCurrency: 'USD',
      })),
  });

  useJsonLd('pinterest-faq-schema', {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: PINTEREST_FAQS.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  });

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">services / analytics / pinterest</p>
        <h1 className="h-display mt-3 text-3xl sm:text-4xl">Pinterest Tag &amp; Conversions API Setup</h1>
        <p className="mt-3 max-w-3xl text-lg text-slate-300">
          Pinterest, measured on both sides — the browser tag and the server API behind it,
          deduplicated on one event_id, and proven in Pinterest&apos;s own test tools before
          anything goes live.
        </p>
        <p className="mt-4 max-w-3xl leading-relaxed text-slate-400">
          This is a done-for-you setup service, delivered by the architect who built the
          documented Pinterest CAPI engagement for a Kajabi course business — not a plugin,
          not a platform subscription, and not a tutorial.
        </p>
        <p className="mt-4 rounded-md border border-slate-800 bg-black/50 px-3 py-2 font-mono text-[11px] text-emerald-300/90 sm:inline-block">
          pintrk · Conversions API
        </p>

        <section aria-label="The problems this solves" className="mt-12">
          <p className="telemetry text-emerald-400">THE PROBLEM</p>
          <h2 className="h-display mt-2 text-2xl">What a browser-only Pinterest setup loses</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {PROBLEMS.map((p) => (
              <div key={p.title} className="glass rounded-lg p-5">
                <h3 className="text-sm font-bold text-slate-50">{p.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{p.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="What is delivered" className="mt-12">
          <p className="telemetry text-emerald-400">WHAT IS DELIVERED</p>
          <h2 className="h-display mt-2 text-2xl">The setup, item by item</h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {DELIVERED.map((d) => (
              <li key={d} className="flex gap-3 rounded-lg border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-sm leading-relaxed text-slate-300">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex gap-3 rounded-lg border border-emerald-800/50 bg-emerald-950/20 px-5 py-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <p className="text-sm leading-relaxed text-slate-300">
              <span className="font-semibold text-slate-100">The Verification Guarantee. </span>
              {VERIFICATION_GUARANTEE}
            </p>
          </div>
        </section>

        <div className="mt-12">
          <ProofStrip slugs={['pinterest-capi-kajabi-deduplication']} max={3} />
          <p className="mt-4 text-sm leading-relaxed text-slate-400">
            From the documented engagement:{' '}
            <Link to="/notes/pinterest-capi-kajabi-deduplication" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
              Every checkout, counted once: Pinterest CAPI for a Kajabi course business
            </Link>{' '}
            — delivered with both containers verified event by event, and the client rated the
            delivered work 4.7 out of 5.
          </p>
        </div>

        <section aria-label="Packages" className="mt-12">
          <p className="telemetry text-emerald-400">PACKAGES</p>
          <h2 className="h-display mt-2 text-2xl">Delivered under Analytics &amp; Pixel Setup</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
            Pinterest setup has no separate price list, and this page will not invent one. It is
            delivered under the studio&apos;s published{' '}
            <Link to="/services/analytics" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
              Analytics &amp; Pixel Setup
            </Link>{' '}
            line — the same packages, the same prices, the same Verification Guarantee. Which
            tier fits depends on your funnel; the free audit answers that honestly, including
            when the answer is none.
          </p>
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            {analytics.packages.map((pkg) => (
              <PackageCard
                key={pkg.id}
                name={pkg.name}
                blurb={pkg.blurb}
                price={displayPrice(pkg)}
                features={pkg.features}
                ctaLabel={`Start with ${pkg.name}`}
                onStart={() => openHireModal({ packageId: pkg.id })}
              />
            ))}
          </div>
        </section>

        <section aria-label="Pinterest setup questions" className="mt-12">
          <p className="telemetry text-emerald-400">QUESTIONS</p>
          <h2 className="h-display mt-2 text-2xl">Asked straight, answered straight</h2>
          <div className="mt-6 max-w-4xl">
            <FaqList items={PINTEREST_FAQS} />
          </div>
        </section>

        <div className="glass mt-12 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="h-display text-lg text-slate-100">Not sure your Pinterest tracking is broken?</h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Get a fixed quote scoped from the same published rates — or start with a Deep Test
              and get the findings in writing first, yours to keep either way.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Link to="/quote?line=analytics" className="btn-primary whitespace-nowrap">
              Get a fixed quote
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/services/deep-test"
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-500 hover:text-white"
            >
              Deep Test instead
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="text-slate-500">Before you decide:</span>
          <Link to="/services/analytics" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            The Analytics &amp; Pixel Setup line
          </Link>
          <Link to="/services/capi" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            CAPI Infrastructure
          </Link>
          <Link to="/process" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            How we work
          </Link>
          <Link to="/case-studies" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            Proof from real engagements
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
