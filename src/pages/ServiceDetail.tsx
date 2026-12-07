import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Satellite, Radar, AppWindow, Bot, ScanSearch, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { useJsonLd, usePageMeta } from '../lib/meta';
import { usePublicServiceLines } from '../lib/siteConfig';
import { displayPrice, packagePriceUsd, SERVICE_LINES } from '../data/services';
import { useHireModal } from '../components/HireModal';
import PackageCard from '../components/PackageCard';
import RelatedNotes, { type RelatedNoteLink } from '../components/RelatedNotes';
import ProofStrip from '../components/ProofStrip';
import ChannelCoverage from '../components/ChannelCoverage';

const ICONS: Record<string, LucideIcon> = { Satellite, Radar, AppWindow, Bot, ScanSearch, ShieldCheck };

/** Reciprocal field-note links per service line (blog SEO research
 * §1.5): the service page links down to the repairs and explainers
 * that prove the expertise. Lines without a shelf yet render none. */
const SERVICE_NOTES: Record<string, { heading: string; links: RelatedNoteLink[] }> = {
  capi: {
    heading: 'Repairs and explainers from the field',
    links: [
      { slug: 'why-your-roas-fell', anchor: 'Start with the symptom' },
      { slug: 'emq-explained', anchor: 'The score that grades every server event' },
      { slug: 'deduplication-explained', anchor: 'One purchase, counted once' },
      { slug: 'tiktok-purchase-that-never-fired', anchor: 'A repair: the Purchase event that never fired' },
      { slug: 'meta-capi-events-manager-proof', anchor: 'A repair: server events that never arrived' },
      { slug: 'meta-capi-events-not-showing', anchor: 'When Events Manager shows nothing' },
      { slug: 'pinterest-capi-kajabi-deduplication', anchor: 'A repair: Pinterest CAPI on Kajabi' },
      { slug: 'x-twitter-pixel-capi-integration', anchor: 'From the archive: X pixel + CAPI, 2022' },
    ],
  },
  analytics: {
    heading: 'Repairs and explainers from the field',
    links: [
      { slug: 'ga4-google-ads-conversions-dont-match', anchor: 'Why GA4 and Google Ads never agree' },
      { slug: 'microsoft-ads-account-reinstated', anchor: 'After a reinstatement: the UET measurement that follows' },
      { slug: 'gmc-misrepresentation-recovery', anchor: 'A recovery: Merchant Center misrepresentation' },
      { slug: 'emq-explained', anchor: 'The score that grades your data' },
    ],
  },
  'chatgpt-ads': {
    heading: 'Explainers from the field',
    links: [
      { slug: 'chatgpt-ads-measurement-guide', anchor: 'The full measurement guide' },
      { slug: 'deduplication-explained', anchor: 'One purchase, counted once — on OpenAI too' },
    ],
  },
};

/** Platform-proof galleries per service line: the field notes whose
 * "Verified in the platform" screenshots actually evidence this line's
 * work. ProofStrip pulls the images from the notes at runtime — nothing
 * is copied or stored twice. Lines with no honest gallery (appdev,
 * chatgpt-ads, assurance) are absent and render no strip: a proof image
 * is never shown under a service it does not evidence. */
const SERVICE_PROOF: Record<string, string[]> = {
  // Meta Events Manager + catalogue proof, and the TikTok test-events
  // verification — both are server-side CAPI jobs, verified in-platform.
  capi: ['meta-capi-events-manager-proof', 'tiktok-purchase-that-never-fired'],
  // Merchant Center recovery at scale, and the Microsoft UET tag firing
  // clean after a reinstatement — analytics/pixel measurement proof.
  analytics: ['gmc-misrepresentation-recovery', 'microsoft-ads-account-reinstated'],
  // Deep Test's core activity IS test-log verification; the TikTok
  // note's gallery is literally a Test Events verification session.
  'deep-test': ['tiktok-purchase-that-never-fired'],
};

/** Service lines whose packages span the full channel set, so the
 * coverage checklist is an honest description of the work: CAPI builds
 * wire the channels, and Deep Test verifies measurement wherever it
 * lives. Other lines (analytics is a subset story told by its own
 * packages; appdev, chatgpt-ads and assurance are different shapes)
 * render no checklist rather than borrowing breadth they do not sell. */
const SERVICE_CHANNELS: Record<string, boolean> = {
  capi: true,
  'deep-test': true,
};

/** Dedicated platform setup pages delivered under a line (AI
 * Recommendation System, 2026-12-03): a platform page is not a new
 * service line — it is this line's work for one platform, with its own
 * page so buyers (and AI assistants) can find and cite it. */
const SERVICE_PLATFORM_PAGES: Record<string, { heading: string; links: { to: string; label: string; note: string }[] }> = {
  capi: {
    heading: 'Platform setup pages',
    links: [
      {
        to: '/services/meta-tracking',
        label: 'Meta Pixel & Conversions API Setup',
        note: 'Meta pixel + server-side CAPI, deduplicated and verified in Events Manager — delivered under these packages.',
      },
      {
        to: '/services/tiktok-tracking',
        label: 'TikTok Pixel & Events API Setup',
        note: 'TikTok pixel + server-side Events API — Purchase fired from the completed order, not a page load.',
      },
      {
        to: '/services/snapchat-tracking',
        label: 'Snapchat Pixel & Conversions API Setup',
        note: 'Snap Pixel + server-side CAPI, deduplicated on one event_id and verified in Snapchat’s own test tools.',
      },
      {
        to: '/services/x-tracking',
        label: 'X (Twitter) Pixel & Conversions API Setup',
        note: 'X pixel + server-side CAPI on shared event identifiers — documented since 2022, each conversion counted once.',
      },
      {
        to: '/services/reddit-tracking',
        label: 'Reddit Pixel & Conversions API Setup',
        note: 'Reddit Pixel + server-side CAPI, deduplicated on one event_id and verified in Reddit’s own test tools.',
      },
    ],
  },
  analytics: {
    heading: 'Platform setup pages',
    links: [
      {
        to: '/services/pinterest-tracking',
        label: 'Pinterest Tag & Conversions API Setup',
        note: 'Pinterest tag + server-side CAPI, deduplicated and verified — delivered under these packages.',
      },
      {
        to: '/services/google-tracking',
        label: 'Google Ads & GA4 Tracking Setup',
        note: 'GA4 + Google Ads through GTM — Enhanced Conversions, Consent Mode v2, totals reconciled against real orders.',
      },
      {
        to: '/services/microsoft-tracking',
        label: 'Microsoft Ads UET & Conversion Setup',
        note: 'UET tag verified firing clean, conversion goals checked against real actions — plus the documented reinstatement appeal method.',
      },
    ],
  },
};

export default function ServiceDetail() {
  const { lineId } = useParams();
  const lines = usePublicServiceLines();
  const { openHireModal } = useHireModal();
  const line = lines.find((l) => l.id === lineId);

  usePageMeta(
    line ? `${line.name} — SyncOps Studio` : 'Services — SyncOps Studio',
    line?.description ?? 'Fixed-scope, fixed-price service packages from SyncOps Studio.',
  );

  // Service + Offer structured data, built from the line's real book
  // data (AI Recommendation System, 2026-12-03): so search engines and
  // AI assistants can read what this line is and what its packages cost
  // without running the app. Only priced packages become Offers — a
  // "Custom" package has no price to state, and none is invented.
  useJsonLd(
    'service-schema',
    line
      ? {
          '@context': 'https://schema.org',
          '@type': 'Service',
          name: line.name,
          description: line.description,
          url: `https://syncopsstudio.web.app/services/${line.id}`,
          provider: {
            '@type': 'ProfessionalService',
            name: 'SyncOps Studio',
            url: 'https://syncopsstudio.web.app/',
            email: 'iadeshchandra@gmail.com',
            sameAs: ['https://www.fiverr.com/adesh_chandra'],
          },
          offers: line.packages
            .filter((pkg) => packagePriceUsd(pkg) > 0)
            .map((pkg) => ({
              '@type': 'Offer',
              name: pkg.name,
              description: pkg.blurb,
              price: packagePriceUsd(pkg),
              priceCurrency: 'USD',
            })),
        }
      : { '@context': 'https://schema.org', '@type': 'Service' },
  );

  if (!line) return <Navigate to="/404" replace />;
  // The guarantee is a code-level promise, not book data: the console's
  // saved service book has no guarantee field and drops it on save, so the
  // strip reads it from the built-in line by id and can never be saved away.
  const guarantee = SERVICE_LINES.find((l) => l.id === line.id)?.guarantee;
  const Icon = ICONS[line.icon] ?? Satellite;
  const others = lines.filter((l) => l.id !== line.id);

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">services / {line.id}</p>
        <div className="mt-3 flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-950">
            <Icon className="h-7 w-7 text-emerald-300" />
          </div>
          <div>
            <h1 className="h-display text-3xl sm:text-4xl">{line.name}</h1>
            <p className="mt-1 text-lg text-slate-300">{line.tagline}</p>
          </div>
        </div>
        <p className="mt-5 max-w-3xl leading-relaxed text-slate-400">{line.description}</p>

        {line.proof && (
          <p className="mt-4 text-sm text-slate-400">
            <span className="font-semibold text-slate-200">{line.proof.text}</span>{' '}
            <a
              href={line.proof.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
            >
              {line.proof.urlLabel}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </p>
        )}
        {line.migrationNote && (
          <p className="mt-3 max-w-3xl rounded-lg border border-slate-800/80 bg-slate-900/40 px-4 py-3 text-sm leading-relaxed text-slate-300">
            {line.migrationNote}
          </p>
        )}

        <h2 className="h-display mt-12 text-2xl text-slate-100">Packages</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          Fixed scope, fixed price. Pick the package that fits, or start with the free
          tracking audit and we will tell you honestly which one you need — including if
          the answer is none.
        </p>
        <div className="mt-8 grid gap-6 lg:grid-cols-3">
          {line.packages.map((pkg) => (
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

        {guarantee && (
          <div className="mt-8 flex gap-3 rounded-lg border border-emerald-800/50 bg-emerald-950/20 px-5 py-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <p className="text-sm leading-relaxed text-slate-300">
              <span className="font-semibold text-slate-100">The Verification Guarantee. </span>
              {guarantee}
            </p>
          </div>
        )}

        {SERVICE_PROOF[line.id] && (
          <div className="mt-12">
            <ProofStrip slugs={SERVICE_PROOF[line.id]} max={4} />
          </div>
        )}

        {SERVICE_CHANNELS[line.id] && (
          <div className="mt-12">
            <ChannelCoverage />
          </div>
        )}

        {SERVICE_PLATFORM_PAGES[line.id] && (
          <section aria-label="Platform setup pages" className="mt-12">
            <p className="telemetry text-emerald-400">ONE PLATFORM, IN DEPTH</p>
            <h2 className="h-display mt-2 text-2xl">{SERVICE_PLATFORM_PAGES[line.id].heading}</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {SERVICE_PLATFORM_PAGES[line.id].links.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  className="glass card-hover group rounded-lg p-5"
                >
                  <span className="flex items-center justify-between gap-3 text-sm font-bold text-slate-50">
                    {l.label}
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-cyan-300 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                  <span className="mt-2 block text-sm leading-relaxed text-slate-400">{l.note}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="glass mt-12 flex flex-col gap-3 rounded-lg p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="h-display text-lg text-slate-100">More than one store, or a shape these packages don’t describe?</h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
              Get a fixed quote for {line.name} at your shape — scoped from the same
              published rates, within one business day.
            </p>
          </div>
          <Link
            to={`/quote?line=${line.id}`}
            className="btn-primary shrink-0 whitespace-nowrap"
          >
            Get a fixed quote
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <span className="text-slate-500">Before you decide:</span>
          <Link to="/process" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            How we work
          </Link>
          <Link to="/faq" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            Questions, answered
          </Link>
          <Link to="/case-studies" className="font-semibold text-cyan-300 transition-colors hover:text-cyan-200">
            Proof from real engagements
          </Link>
        </div>

        {SERVICE_NOTES[line.id] && (
          <RelatedNotes
            heading={SERVICE_NOTES[line.id].heading}
            links={SERVICE_NOTES[line.id].links}
          />
        )}

        {others.length > 0 && (
          <div className="mt-10 border-t border-slate-800/80 pt-8">
            <p className="eyebrow mb-4">Other service lines</p>
            <div className="flex flex-wrap gap-3">
              {others.map((o) => (
                <Link
                  key={o.id}
                  to={`/services/${o.id}`}
                  className="rounded-md border border-slate-800 bg-slate-900/40 px-4 py-2 text-sm font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
                >
                  {o.name}
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
