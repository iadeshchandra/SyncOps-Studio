import { lazy, Suspense } from 'react';
import Header from '../components/Header';
import Hero from '../components/Hero';
import Reveal from '../components/Reveal';
import DeferredSection from '../components/DeferredSection';

// Below-the-fold sections load as separate chunks, mounted only when the
// visitor scrolls near them — the first paint carries the hero + proof only.
const CaseStudies = lazy(() => import('../components/CaseStudies'));
const TrackingAuditor = lazy(() => import('../components/TrackingAuditor'));
const ServicesSection = lazy(() => import('../components/ServicesSection'));
const PricingGrid = lazy(() => import('../components/PricingGrid'));
const ProtocolPipeline = lazy(() => import('../components/ProtocolPipeline'));
const RoasCalculator = lazy(() => import('../components/RoasCalculator'));
const FaqSection = lazy(() => import('../components/FaqSection'));
const WorkStrip = lazy(() => import('../components/WorkStrip'));
const ProofStrip = lazy(() => import('../components/ProofStrip'));

function deferred(minHeight: number, node: React.ReactNode, id?: string) {
  return (
    <DeferredSection minHeight={minHeight} id={id}>
      <Suspense fallback={<div style={{ minHeight }} aria-hidden="true" />}>{node}</Suspense>
    </DeferredSection>
  );
}
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';
import { useSiteConfig } from '../lib/siteConfig';

export default function Landing() {
  useConfigPageMeta('home');
  const { config } = useSiteConfig();

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main">
        <Hero />

        <section className="border-t border-slate-800/60">
          <Reveal>{deferred(900, <CaseStudies />, 'cases')}</Reveal>
        </section>

        {/* Platform proof strip — pulls the Field Notes galleries at
            runtime; ProofStrip renders nothing when no proof loads, and
            its classes ride on the component itself so an empty strip
            leaves no band behind. Deferred like every other below-fold
            section: its chunk imports the articles library (259 KB with
            the compiled-in galleries), which must not download in the
            hero's window; the gallery fetch itself is approach-gated
            inside the component. */}
        <Reveal>
          {deferred(
            640,
            <ProofStrip
              slugs={['meta-capi-events-manager-proof', 'tiktok-purchase-that-never-fired']}
              max={3}
              className="border-t border-slate-800/60"
              innerClassName="mx-auto max-w-7xl px-4 py-20 sm:px-6"
            />,
          )}
        </Reveal>

        <section id="auditor" className="scroll-mt-24 border-t border-slate-800/60 bg-slate-900/20">
          <Reveal>{deferred(620, <TrackingAuditor />)}</Reveal>
        </section>

        

        

        

        <section className="border-t border-slate-800/60 bg-slate-900/20">
          <div id="services" className="scroll-mt-24">
            <Reveal>{deferred(700, <ServicesSection />)}</Reveal>
            <p className="mx-auto -mt-10 max-w-7xl px-4 pb-16 text-center font-mono text-sm tracking-wide text-slate-300 sm:px-6">
              {config.studioTagline}
            </p>
          </div>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal>{deferred(620, <PricingGrid />, 'pricing')}</Reveal>
        </section>

        <section className="border-t border-slate-800/60 bg-slate-900/20">
          <Reveal>{deferred(460, <ProtocolPipeline />, 'pipeline')}</Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal>{deferred(520, <RoasCalculator />, 'calculator')}</Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal>{deferred(560, <FaqSection />)}</Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal>{deferred(340, <WorkStrip />)}</Reveal>
        </section>
      </main>
      <Footer />
    </div>
  );
}
