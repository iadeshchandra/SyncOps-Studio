import Header from '../components/Header';
import Hero from '../components/Hero';
import TrackingAuditor from '../components/TrackingAuditor';
import RoasCalculator from '../components/RoasCalculator';
import ProtocolPipeline from '../components/ProtocolPipeline';
import CaseStudies from '../components/CaseStudies';
import ServicesSection from '../components/ServicesSection';
import PricingGrid from '../components/PricingGrid';
import FaqSection from '../components/FaqSection';
import WorkStrip from '../components/WorkStrip';
import Reveal from '../components/Reveal';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';

export default function Landing() {
  useConfigPageMeta('home');

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main">
        <Hero />

        <section className="border-t border-slate-800/60">
          <Reveal><CaseStudies /></Reveal>
        </section>

        <section className="border-t border-slate-800/60 bg-slate-900/20">
          <Reveal><TrackingAuditor /></Reveal>
        </section>

        

        

        

        <section className="border-t border-slate-800/60 bg-slate-900/20">
          <div id="services" className="scroll-mt-24">
            <Reveal><ServicesSection /></Reveal>
          </div>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal><PricingGrid /></Reveal>
        </section>

        <section className="border-t border-slate-800/60 bg-slate-900/20">
          <Reveal><ProtocolPipeline /></Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal><RoasCalculator /></Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal><FaqSection /></Reveal>
        </section>

        <section className="border-t border-slate-800/60">
          <Reveal><WorkStrip /></Reveal>
        </section>
      </main>
      <Footer />
    </div>
  );
}
