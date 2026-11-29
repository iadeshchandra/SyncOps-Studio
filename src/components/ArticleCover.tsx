import type { Article } from '../data/articles';

/**
 * The cover system (Phase B, 2026-11-30): every article card gets a
 * designed cover. A real uploaded cover wins; otherwise the card renders
 * a generated cover — brand-hue gradient, a fine line pattern, and the
 * engagement's keyword in mono — so the grids never look unfinished.
 * Deterministic per article: the same article always wears the same cover.
 */
const KEYWORDS: Record<string, string> = {
  'tiktok-purchase-that-never-fired': 'TIKTOK EVENTS API',
  'meta-capi-events-manager-proof': 'META CAPI',
  'pinterest-capi-kajabi-deduplication': 'PINTEREST CAPI',
  'gmc-misrepresentation-recovery': 'MERCHANT CENTER',
  'x-twitter-pixel-capi-integration': 'X · PIXEL + CAPI',
  'microsoft-ads-account-reinstated': 'MICROSOFT ADS',
  'why-your-roas-fell': 'ATTRIBUTION',
  'emq-explained': 'EVENT MATCH QUALITY',
  'deduplication-explained': 'DEDUPLICATION',
};

const HUES = [
  'radial-gradient(420px 200px at 15% 0%, rgba(52,211,153,0.28), transparent 65%), linear-gradient(135deg, #0b1220, #0f172a)',
  'radial-gradient(420px 200px at 85% 0%, rgba(45,212,191,0.24), transparent 65%), linear-gradient(135deg, #0b1220, #111c2e)',
  'radial-gradient(420px 200px at 50% 0%, rgba(99,102,241,0.22), transparent 65%), linear-gradient(135deg, #0d1226, #0f172a)',
];

export default function ArticleCover({ article }: { article: Article }) {
  if (article.coverDataUrl) {
    return (
      <img
        src={article.coverDataUrl}
        alt={article.title}
        className="mt-2 aspect-[16/9] w-full rounded-md object-cover"
      />
    );
  }
  const key = article.id;
  const keyword =
    KEYWORDS[key] ??
    (article.tags?.[0] ? article.tags[0].toUpperCase() : 'FIELD NOTE');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return (
    <div
      aria-hidden="true"
      className="relative mt-2 aspect-[16/9] w-full overflow-hidden rounded-md ring-1 ring-white/5"
      style={{ background: HUES[hash % HUES.length] }}
    >
      <div
        className="absolute inset-0 opacity-[0.13]"
        style={{
          background:
            'repeating-linear-gradient(115deg, transparent 0 14px, rgba(148,163,184,0.5) 14px 15px)',
        }}
      />
      <p className="absolute inset-0 flex items-center justify-center px-4 text-center font-mono text-sm font-bold tracking-[0.3em] text-slate-100/90">
        {keyword}
      </p>
      <p className="absolute bottom-2.5 left-3 font-mono text-[9px] uppercase tracking-[0.24em] text-slate-400">
        SyncOps Studio
      </p>
    </div>
  );
}
