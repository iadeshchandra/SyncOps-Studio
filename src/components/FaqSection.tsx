import FaqList, { FAQS } from './FaqList';
import { usePageWords, useSiteConfig } from '../lib/siteConfig';

export default function FaqSection() {
  const { config } = useSiteConfig();
  const w = usePageWords('homeFaq');
  return (
    <div id="faq" className="mx-auto max-w-4xl scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
      <p className="eyebrow mb-4">{w.eyebrow}</p>
      <h2 className="h-display text-3xl sm:text-4xl">{w.title}</h2>
      <p className="mt-4 max-w-2xl text-slate-400">{w.intro}</p>

      <div className="mt-10">
        <FaqList items={config.faqs ?? FAQS} />
      </div>
    </div>
  );
}
