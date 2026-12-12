import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import {
  useSiteConfig,
  saveSiteConfig,
  type ProofQuoteConfig,
  type TestimonialConfig,
} from '../../lib/siteConfig';
import { logAudit } from '../../lib/admin';
import { EXTRA_FAQS, FAQS, type FaqItem } from '../../components/FaqList';
import {
  FOOTER_LINKS,
  FOOTER_RESOURCE_LINKS,
  FOOTER_SERVICE_LINKS,
  NAV_LINKS,
  PAGE_SEO,
  PAGE_WORDS,
  PIPELINE_STEPS,
  PROOF_STATS,
  type LinkItem,
  type PageWords,
  type PageWordsKey,
  type SeoEntry,
  type SeoKey,
  type PipelineStep,
  type ProofStat,
} from '../../data/content';
import { cx } from '../../lib/format';

/** Replace the item at index i with a patched copy. */
function updateAt<T>(arr: T[], i: number, patch: Partial<T>): T[] {
  return arr.map((item, idx) => (idx === i ? { ...item, ...patch } : item));
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="label-dark">{label}</span>
      {children}
    </label>
  );
}

function SectionCard({
  title,
  desc,
  children,
}: {
  title: string;
  desc: string;
  children: ReactNode;
}) {
  return (
    <section className="glass rounded-lg p-5 sm:p-6">
      <h3 className="h-display text-base">{title}</h3>
      <p className="mt-1 text-sm text-slate-400">{desc}</p>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

/**
 * Every SEO key the site defines, grouped for the editor with the
 * route each one controls (2026-12-12: the editor previously exposed
 * 16 of 40 keys; the rest were editable nowhere). Keep in step with
 * SeoKey in data/content.ts — the type makes a missing key a
 * compile error only if this table is exhaustive, so it is typed
 * as a full record check below.
 */
const SEO_GROUPS: [string, [SeoKey, string][]][] = [
  ['Main pages', [
    ['home', 'HOME PAGE · /'],
    ['services', 'SERVICES · /services'],
    ['pricing', 'PRICING · /pricing'],
    ['quote', 'GET A QUOTE · /quote'],
    ['compare', 'COMPARE · /compare'],
    ['process', 'PROCESS · /process'],
    ['about', 'ABOUT · /about'],
    ['agencies', 'FOR AGENCIES · /for-agencies'],
    ['contact', 'CONTACT · /contact'],
    ['faq', 'FAQ · /faq'],
    ['reviews', 'REVIEWS · /reviews'],
    ['case-studies', 'CASE STUDIES · /case-studies'],
    ['notes', 'FIELD NOTES · /notes'],
    ['work', 'WORK · /work'],
    ['labs', 'LABS · /labs'],
    ['status', 'STATUS · /status'],
    ['terms', 'TERMS & REFUNDS · /terms'],
    ['privacy', 'PRIVACY · /privacy'],
  ]],
  ['Tools', [
    ['tools', 'TOOLS HUB · /tools'],
    ['toolPixelAuditor', 'PIXEL AUDITOR · /tools/pixel-auditor'],
    ['toolTrackingChecker', 'TRACKING CHECKER · /tools/tracking-checker'],
    ['toolLostConversions', 'LOST-CONVERSIONS CALCULATOR · /tools/lost-conversions-calculator'],
    ['toolSignalLeakage', 'SIGNAL LEAKAGE ESTIMATOR · /tools/signal-leakage-estimator'],
    ['toolUtmBuilder', 'UTM BUILDER · /tools/utm-builder'],
    ['toolDatalayerValidator', 'DATALAYER VALIDATOR · /tools/datalayer-validator'],
    ['toolConsentChecker', 'CONSENT MODE CHECKER · /tools/consent-mode-checker'],
    ['toolSgtmEstimator', 'SGTM COST ESTIMATOR · /tools/sgtm-cost-estimator'],
    ['toolOgPreviewGenerator', 'OG PREVIEW GENERATOR · /tools/og-preview-generator'],
    ['toolImageCompressor', 'IMAGE COMPRESSOR · /tools/image-compressor'],
    ['toolRobotsSitemapGenerator', 'ROBOTS & SITEMAP GENERATOR · /tools/robots-sitemap-generator'],
    ['toolDriveDownloadGenerator', 'DRIVE DOWNLOAD GENERATOR · /tools/drive-download-generator'],
    ['toolQrGenerator', 'QR GENERATOR · /tools/qr-generator'],
  ]],
  ['Platform service pages', [
    ['serviceMeta', 'META TRACKING · /services/meta-tracking'],
    ['serviceTiktok', 'TIKTOK TRACKING · /services/tiktok-tracking'],
    ['servicePinterest', 'PINTEREST TRACKING · /services/pinterest-tracking'],
    ['serviceSnapchat', 'SNAPCHAT TRACKING · /services/snapchat-tracking'],
    ['serviceGoogle', 'GOOGLE TRACKING · /services/google-tracking'],
    ['serviceMicrosoft', 'MICROSOFT TRACKING · /services/microsoft-tracking'],
    ['serviceX', 'X TRACKING · /services/x-tracking'],
    ['serviceReddit', 'REDDIT TRACKING · /services/reddit-tracking'],
  ]],
  ['Extensions', [
    ['extensions', 'EXTENSIONS HUB · /extensions'],
    ['pixelAuditorPrivacy', 'PIXEL AUDITOR PRIVACY · /privacy/pixel-auditor'],
  ]],
];

/** Every page-words key, grouped (2026-12-12 expansion). */
const PAGE_WORD_GROUPS: [string, [PageWordsKey, string][]][] = [
  ['Story pages', [
    ['about', 'ABOUT PAGE'],
    ['process', 'PROCESS PAGE'],
    ['agencies', 'FOR AGENCIES PAGE'],
    ['contact', 'CONTACT PAGE'],
  ]],
  ['Selling pages', [
    ['services', 'SERVICES PAGE'],
    ['pricing', 'PRICING PAGE'],
    ['compare', 'COMPARE PAGE'],
    ['quote', 'GET A QUOTE PAGE'],
    ['reviews', 'REVIEWS PAGE'],
    ['caseStudies', 'CASE STUDIES PAGE'],
    ['work', 'WORK PAGE'],
  ]],
  ['Resource pages', [
    ['tools', 'TOOLS HUB'],
    ['extensions', 'EXTENSIONS HUB'],
    ['notes', 'FIELD NOTES'],
    ['labs', 'LABS'],
    ['faq', 'FAQ PAGE'],
    ['status', 'STATUS PAGE'],
  ]],
  ['Homepage sections', [
    ['homeProof', 'HOME — PROOF SECTION'],
    ['homeAuditor', 'HOME — TRACKING AUDITOR SECTION'],
    ['homeServices', 'HOME — SERVICES SECTION'],
    ['homePricing', 'HOME — PRICING SECTION'],
    ['homePipeline', 'HOME — PIPELINE SECTION'],
    ['homeFaq', 'HOME — FAQ SECTION'],
  ]],
];

/** One editable link list (menu / footer columns share the shape). */
function LinkListEditor({
  links,
  onChange,
  addLabel,
}: {
  links: LinkItem[];
  onChange: (next: LinkItem[]) => void;
  addLabel: string;
}) {
  return (
    <>
      {links.map((l, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className="grid flex-1 gap-3 sm:grid-cols-2">
            <Field label="Words shown">
              <input
                className="input-dark"
                value={l.label}
                onChange={(e) => onChange(updateAt(links, i, { label: e.target.value }))}
              />
            </Field>
            <Field label="Goes to (page address)">
              <input
                className="input-dark"
                value={l.to}
                onChange={(e) => onChange(updateAt(links, i, { to: e.target.value }))}
              />
            </Field>
          </div>
          <button
            className="mt-6 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
            onClick={() => onChange(links.filter((_, idx) => idx !== i))}
          >
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        </div>
      ))}
      <button className="btn-ghost w-full" onClick={() => onChange([...links, { label: '', to: '/' }])}>
        <Plus className="h-4 w-4" /> {addLabel}
      </button>
    </>
  );
}

type _MissingSeoKey = Exclude<SeoKey, (typeof SEO_GROUPS)[number][1][number][0]>;
const _seoGroupsExhaustive: _MissingSeoKey extends never ? true : _MissingSeoKey = true;
void _seoGroupsExhaustive;
type _MissingPageWordsKey = Exclude<PageWordsKey, (typeof PAGE_WORD_GROUPS)[number][1][number][0]>;
const _pageWordGroupsExhaustive: _MissingPageWordsKey extends never ? true : _MissingPageWordsKey = true;
void _pageWordGroupsExhaustive;

const DEFAULT_HERO_STATS = [
  { value: '99.99%', label: 'uptime SLA' },
  { value: '9.2', label: 'avg EMQ across deployments' },
  { value: '12ms', label: 'edge dispatch latency' },
];

export default function ContentTab() {
  const { config, loading } = useSiteConfig();

  const [proofQuotes, setProofQuotes] = useState<ProofQuoteConfig[]>([]);
  const [testimonials, setTestimonials] = useState<TestimonialConfig[]>([]);
  const [heroStats, setHeroStats] = useState<{ value: string; label: string }[]>([]);
  const [heroEyebrow, setHeroEyebrow] = useState('');
  const [heroTitle, setHeroTitle] = useState('');
  const [heroHighlight, setHeroHighlight] = useState('');
  const [heroSubtitle, setHeroSubtitle] = useState('');
  const [studioTagline, setStudioTagline] = useState('');
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStep[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [seo, setSeo] = useState<Record<SeoKey, SeoEntry>>(() => {
    const out = {} as Record<SeoKey, SeoEntry>;
    (Object.keys(PAGE_SEO) as SeoKey[]).forEach((k) => {
      out[k] = { ...PAGE_SEO[k] };
    });
    return out;
  });
  const [navLinks, setNavLinks] = useState<LinkItem[]>([]);
  const [footerLinks, setFooterLinks] = useState<LinkItem[]>([]);
  const [footerServiceLinks, setFooterServiceLinks] = useState<LinkItem[]>([]);
  const [footerResourceLinks, setFooterResourceLinks] = useState<LinkItem[]>([]);
  const [pageWords, setPageWords] = useState<Record<PageWordsKey, PageWords>>(() => {
    const out = {} as Record<PageWordsKey, PageWords>;
    (Object.keys(PAGE_WORDS) as PageWordsKey[]).forEach((k) => {
      out[k] = { ...PAGE_WORDS[k] };
    });
    return out;
  });
  const [faqsExtra, setFaqsExtra] = useState<FaqItem[]>([]);
  const [proofStats, setProofStats] = useState<ProofStat[]>([]);
  const [tickerText, setTickerText] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [responseSla, setResponseSla] = useState('');
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (loading || hydrated) return;
    setProofQuotes((config.proofQuotes ?? []).map((q) => ({ ...q })));
    setTestimonials((config.testimonials ?? []).map((t) => ({ ...t })));
    setHeroStats((config.heroStats ?? DEFAULT_HERO_STATS).map((s) => ({ ...s })));
    setHeroEyebrow(config.heroEyebrow ?? '');
    setHeroTitle(config.heroTitle ?? '');
    setHeroHighlight(config.heroHighlight ?? '');
    setHeroSubtitle(config.heroSubtitle ?? '');
    setStudioTagline(config.studioTagline ?? '');
    setPipelineSteps((config.pipelineSteps ?? PIPELINE_STEPS).map((s) => ({ ...s })));
    setProofStats((config.proofStats ?? PROOF_STATS).map((s) => ({ ...s })));
    setFaqs((config.faqs ?? FAQS).map((f) => ({ ...f })));
    setFaqsExtra((config.faqsExtra ?? EXTRA_FAQS).map((f) => ({ ...f })));
    setSeo(() => {
      const out = {} as Record<SeoKey, SeoEntry>;
      (Object.keys(PAGE_SEO) as SeoKey[]).forEach((k) => {
        out[k] = { ...(config.seo?.[k] ?? PAGE_SEO[k]) };
      });
      return out;
    });
    setNavLinks((config.navLinks ?? NAV_LINKS).map((l) => ({ ...l })));
    setFooterLinks((config.footerLinks ?? FOOTER_LINKS).map((l) => ({ ...l })));
    setFooterServiceLinks((config.footerServiceLinks ?? FOOTER_SERVICE_LINKS).map((l) => ({ ...l })));
    setFooterResourceLinks((config.footerResourceLinks ?? FOOTER_RESOURCE_LINKS).map((l) => ({ ...l })));
    setPageWords(() => {
      const out = {} as Record<PageWordsKey, PageWords>;
      (Object.keys(PAGE_WORDS) as PageWordsKey[]).forEach((k) => {
        out[k] = { ...PAGE_WORDS[k], ...(config.pageWords?.[k] ?? {}) };
      });
      return out;
    });
    setTickerText((config.tickerItems ?? []).join('\n'));
    setContactEmail(config.contactEmail ?? '');
    setResponseSla(config.responseSla ?? '');
    setHydrated(true);
  }, [loading, hydrated, config]);

  const publish = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await saveSiteConfig({
        heroEyebrow: heroEyebrow.trim(),
        heroTitle: heroTitle.trim(),
        heroHighlight: heroHighlight.trim(),
        heroSubtitle: heroSubtitle.trim(),
        studioTagline: studioTagline.trim(),
        pipelineSteps,
        proofStats,
        faqs,
        faqsExtra,
        pageWords,
        // Blank ogImage means "site default" — omit it rather than
        // storing empty strings for all 42 entries.
        seo: Object.fromEntries(
          (Object.entries(seo) as [SeoKey, SeoEntry][]).map(([k, v]) => [
            k,
            v.ogImage?.trim()
              ? { title: v.title, description: v.description, ogImage: v.ogImage.trim() }
              : { title: v.title, description: v.description },
          ]),
        ) as Record<SeoKey, SeoEntry>,
        navLinks,
        footerLinks,
        footerServiceLinks,
        footerResourceLinks,
        proofQuotes: proofQuotes,
        testimonials,
        heroStats,
        tickerItems: tickerText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        contactEmail: contactEmail.trim(),
        responseSla: responseSla.trim(),
      });
      await logAudit(
        'content.publish',
        `${proofQuotes.length} proof quotes · ${testimonials.length} testimonials`,
      );
      setNotice({ ok: true, text: 'Published — live on next load.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Publish failed.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !hydrated) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading site content…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Publish bar */}
      <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Site content</h2>
          <p className="mt-1 text-sm text-slate-400">
            Edit marketing content below, then publish once. Overrides apply on next page load.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {notice && (
            <span
              className={cx(
                'inline-flex items-center gap-1.5 text-sm font-medium',
                notice.ok ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              {notice.ok && <CheckCircle2 className="h-4 w-4" />}
              {notice.text}
            </span>
          )}
          <button className="btn-primary" onClick={publish} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Publish changes
          </button>
        </div>
      </div>

      {/* Pricing tiers */}
      <SectionCard
        title="Homepage headline"
        desc="The big words at the very top of the homepage. The highlighted word is shown in colour — it must appear inside the headline exactly as written."
      >
        <Field label="Small line above the headline">
          <input
            className="input-dark"
            value={heroEyebrow}
            onChange={(e) => setHeroEyebrow(e.target.value)}
            placeholder="Server-side tracking, done for you"
          />
        </Field>
        <Field label="Headline">
          <textarea
            rows={2}
            className="input-dark"
            value={heroTitle}
            onChange={(e) => setHeroTitle(e.target.value)}
            placeholder="Reclaim the 30% of ad signal Safari, iOS and ad blockers steal."
          />
        </Field>
        <Field label="Highlighted word (shown in colour)">
          <input
            className="input-dark font-mono"
            value={heroHighlight}
            onChange={(e) => setHeroHighlight(e.target.value)}
            placeholder="30%"
          />
        </Field>
        <Field label="Sub-headline (the paragraph under the headline)">
          <textarea
            rows={3}
            className="input-dark"
            value={heroSubtitle}
            onChange={(e) => setHeroSubtitle(e.target.value)}
          />
        </Field>
        <Field label="Studio tagline (the one line under the services section)">
          <input
            className="input-dark"
            value={studioTagline}
            onChange={(e) => setStudioTagline(e.target.value)}
            placeholder="Work that proves itself."
          />
        </Field>
      </SectionCard>

      <SectionCard
        title="Search titles & descriptions"
        desc="What Google shows for each page: the blue title line, the short description under it, and the share image. Every page is listed. Changes apply to visitors and shares right away; the copy baked into the page for crawlers refreshes on the next site update. A blank title or description means the built-in wording stays — blanks never erase a page's title. Leave the share image blank for the studio default."
      >
        {SEO_GROUPS.map(([group, entries]) => (
          <div key={group} className="space-y-5">
            <p className="telemetry !mt-8 text-cyan-400">{group.toUpperCase()}</p>
            {entries.map(([key, label]) => (
              <div key={key} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
                <span className="telemetry text-cyan-400">{label}</span>
                <div className="mt-3 grid gap-3">
                  <Field label="Title (the blue line in Google)">
                    <input
                      className="input-dark"
                      value={seo[key].title}
                      onChange={(e) => setSeo({ ...seo, [key]: { ...seo[key], title: e.target.value } })}
                    />
                  </Field>
                  <Field label="Description (the text under the title)">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={seo[key].description}
                      onChange={(e) =>
                        setSeo({ ...seo, [key]: { ...seo[key], description: e.target.value } })
                      }
                    />
                  </Field>
                  <Field label="Share image address (blank = studio default)">
                    <input
                      className="input-dark font-mono text-xs"
                      value={seo[key].ogImage ?? ''}
                      onChange={(e) =>
                        setSeo({ ...seo, [key]: { ...seo[key], ogImage: e.target.value } })
                      }
                      placeholder="https://syncopsstudio.web.app/og-image.png"
                    />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        ))}
      </SectionCard>

      <SectionCard
        title="Menu & footer links"
        desc="The page links in the top menu (on phones the same list appears in the menu) and in all three footer columns. The address is the page path, like /about. In the footer Services column, an address starting with # jumps to that homepage section, like #pricing."
      >
        <p className="telemetry text-cyan-400">TOP MENU LINKS</p>
        <LinkListEditor links={navLinks} onChange={setNavLinks} addLabel="Add menu link" />

        <p className="telemetry !mt-8 text-cyan-400">FOOTER — STUDIO COLUMN</p>
        <LinkListEditor links={footerLinks} onChange={setFooterLinks} addLabel="Add footer link" />

        <p className="telemetry !mt-8 text-cyan-400">FOOTER — SERVICES COLUMN</p>
        <LinkListEditor
          links={footerServiceLinks}
          onChange={setFooterServiceLinks}
          addLabel="Add services link"
        />

        <p className="telemetry !mt-8 text-cyan-400">FOOTER — RESOURCES COLUMN</p>
        <LinkListEditor
          links={footerResourceLinks}
          onChange={setFooterResourceLinks}
          addLabel="Add resources link"
        />
      </SectionCard>

      <SectionCard
        title="Page opening words"
        desc="The small line, headline and opening paragraph at the top of every marketing page and homepage section. Only the words that are actually wired on each surface are offered — a headline with a built-in line break or a live count stays in code and is not shown here. Blank means the built-in wording stays."
      >
        {PAGE_WORD_GROUPS.map(([group, entries]) => (
          <div key={group} className="space-y-5">
            <p className="telemetry !mt-8 text-cyan-400">{group.toUpperCase()}</p>
            {entries.map(([key, label]) => (
              <div key={key} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
                <span className="telemetry text-cyan-400">{label}</span>
                <div className="mt-3 grid gap-3">
                  {PAGE_WORDS[key].eyebrow !== undefined && (
                    <Field label="Small line above the headline">
                      <input
                        className="input-dark"
                        value={pageWords[key].eyebrow ?? ''}
                        onChange={(e) =>
                          setPageWords({ ...pageWords, [key]: { ...pageWords[key], eyebrow: e.target.value } })
                        }
                      />
                    </Field>
                  )}
                  {PAGE_WORDS[key].title !== undefined && (
                    <Field label="Headline">
                      <input
                        className="input-dark"
                        value={pageWords[key].title ?? ''}
                        onChange={(e) =>
                          setPageWords({ ...pageWords, [key]: { ...pageWords[key], title: e.target.value } })
                        }
                      />
                    </Field>
                  )}
                  {PAGE_WORDS[key].intro !== undefined && (
                    <Field label="Opening paragraph">
                      <textarea
                        rows={3}
                        className="input-dark"
                        value={pageWords[key].intro ?? ''}
                        onChange={(e) =>
                          setPageWords({ ...pageWords, [key]: { ...pageWords[key], intro: e.target.value } })
                        }
                      />
                    </Field>
                  )}
                </div>
              </div>
            ))}
          </div>
        ))}
      </SectionCard>

      <SectionCard
        title="Questions & answers"
        desc="The FAQ questions. The first group shows on the homepage and the FAQ page; the second group shows only on the FAQ page. The order here is the order on the site."
      >
        <p className="telemetry text-cyan-400">SHOWN EVERYWHERE</p>
        {faqs.map((f, i) => (
          <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">QUESTION {i + 1}</span>
              <button
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => setFaqs(faqs.filter((_, idx) => idx !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Question">
                <input
                  className="input-dark"
                  value={f.q}
                  onChange={(e) => setFaqs(updateAt(faqs, i, { q: e.target.value }))}
                />
              </Field>
              <Field label="Answer">
                <textarea
                  rows={3}
                  className="input-dark"
                  value={f.a}
                  onChange={(e) => setFaqs(updateAt(faqs, i, { a: e.target.value }))}
                />
              </Field>
            </div>
          </div>
        ))}
        <button className="btn-ghost w-full" onClick={() => setFaqs([...faqs, { q: '', a: '' }])}>
          <Plus className="h-4 w-4" /> Add question
        </button>

        <p className="telemetry !mt-8 text-cyan-400">FAQ PAGE ONLY</p>
        {faqsExtra.map((f, i) => (
          <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">QUESTION {i + 1}</span>
              <button
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => setFaqsExtra(faqsExtra.filter((_, idx) => idx !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Question">
                <input
                  className="input-dark"
                  value={f.q}
                  onChange={(e) => setFaqsExtra(updateAt(faqsExtra, i, { q: e.target.value }))}
                />
              </Field>
              <Field label="Answer">
                <textarea
                  rows={3}
                  className="input-dark"
                  value={f.a}
                  onChange={(e) => setFaqsExtra(updateAt(faqsExtra, i, { a: e.target.value }))}
                />
              </Field>
            </div>
          </div>
        ))}
        <button
          className="btn-ghost w-full"
          onClick={() => setFaqsExtra([...faqsExtra, { q: '', a: '' }])}
        >
          <Plus className="h-4 w-4" /> Add question
        </button>
      </SectionCard>

      {/* Client proof */}
      <SectionCard
        title="Client proof"
        desc="Real, verifiable review quotes shown in the landing proof section. Only add quotes that are public and attributable — never invent."
      >
        {proofQuotes.map((q, i) => (
          <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">QUOTE {i + 1}</span>
              <button
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => setProofQuotes(proofQuotes.filter((_, idx) => idx !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Quote">
                <textarea
                  rows={2}
                  className="input-dark"
                  value={q.quote}
                  onChange={(e) => setProofQuotes(updateAt(proofQuotes, i, { quote: e.target.value }))}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Author">
                  <input
                    className="input-dark"
                    value={q.author}
                    onChange={(e) => setProofQuotes(updateAt(proofQuotes, i, { author: e.target.value }))}
                  />
                </Field>
                <Field label="Context (e.g. Fiverr review · United States)">
                  <input
                    className="input-dark"
                    value={q.context}
                    onChange={(e) => setProofQuotes(updateAt(proofQuotes, i, { context: e.target.value }))}
                  />
                </Field>
              </div>
            </div>
          </div>
        ))}
        {proofQuotes.length === 0 && (
          <p className="text-sm text-slate-400">No overrides — the landing page shows the built-in verified Fiverr proof.</p>
        )}
        <button
          className="btn-ghost w-full"
          onClick={() =>
            setProofQuotes([
              ...proofQuotes,
              { quote: '', author: '', context: 'Fiverr review' },
            ])
          }
        >
          <Plus className="h-4 w-4" /> Add proof quote
        </button>
      </SectionCard>

      {/* Testimonials */}
      <SectionCard title="Testimonials" desc="Short quotes shown on the login showcase panel.">
        {testimonials.map((t, i) => (
          <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">QUOTE {i + 1}</span>
              <button
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => setTestimonials(testimonials.filter((_, idx) => idx !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Quote">
                <textarea
                  rows={2}
                  className="input-dark"
                  value={t.quote}
                  onChange={(e) => setTestimonials(updateAt(testimonials, i, { quote: e.target.value }))}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Author">
                  <input
                    className="input-dark"
                    value={t.author}
                    onChange={(e) => setTestimonials(updateAt(testimonials, i, { author: e.target.value }))}
                  />
                </Field>
                <Field label="Role">
                  <input
                    className="input-dark"
                    value={t.role}
                    onChange={(e) => setTestimonials(updateAt(testimonials, i, { role: e.target.value }))}
                  />
                </Field>
              </div>
            </div>
          </div>
        ))}
        <button
          className="btn-ghost w-full"
          onClick={() => setTestimonials([...testimonials, { quote: '', author: '', role: '' }])}
        >
          <Plus className="h-4 w-4" /> Add testimonial
        </button>
      </SectionCard>

      {/* Hero & ticker */}
      <SectionCard
        title="How it works steps"
        desc="The four pipeline steps on the homepage. Keep the detail line short and technical-looking — it is the small mono text at the bottom of each step."
      >
        {pipelineSteps.map((s, i) => (
          <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">STEP {i + 1}</span>
              <button
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => setPipelineSteps(pipelineSteps.filter((_, idx) => idx !== i))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Step title">
                <input
                  className="input-dark"
                  value={s.title}
                  onChange={(e) => setPipelineSteps(updateAt(pipelineSteps, i, { title: e.target.value }))}
                />
              </Field>
              <Field label="What happens in this step">
                <textarea
                  rows={2}
                  className="input-dark"
                  value={s.desc}
                  onChange={(e) => setPipelineSteps(updateAt(pipelineSteps, i, { desc: e.target.value }))}
                />
              </Field>
              <Field label="Detail line (small mono text)">
                <input
                  className="input-dark font-mono text-xs"
                  value={s.mono}
                  onChange={(e) => setPipelineSteps(updateAt(pipelineSteps, i, { mono: e.target.value }))}
                  placeholder="ss.brand.com → edge PoP · 12ms"
                />
              </Field>
            </div>
          </div>
        ))}
        <button
          className="btn-ghost w-full"
          onClick={() => setPipelineSteps([...pipelineSteps, { title: '', desc: '', mono: '' }])}
        >
          <Plus className="h-4 w-4" /> Add step
        </button>
      </SectionCard>

      <SectionCard
        title="Proof statistics"
        desc="The numbers band in the homepage proof section. Only real, checkable numbers — never invent."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {proofStats.map((s, i) => (
            <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="telemetry text-cyan-400">NUMBER {i + 1}</span>
                <button
                  className="text-rose-400/80 transition-colors hover:text-rose-300"
                  onClick={() => setProofStats(proofStats.filter((_, idx) => idx !== i))}
                  aria-label="Remove statistic"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 space-y-2">
                <input
                  className="input-dark font-mono"
                  placeholder="4.9/5"
                  value={s.value}
                  onChange={(e) => setProofStats(updateAt(proofStats, i, { value: e.target.value }))}
                />
                <input
                  className="input-dark"
                  placeholder="average rating · 323 Fiverr reviews"
                  value={s.label}
                  onChange={(e) => setProofStats(updateAt(proofStats, i, { label: e.target.value }))}
                />
              </div>
            </div>
          ))}
        </div>
        <button className="btn-ghost" onClick={() => setProofStats([...proofStats, { value: '', label: '' }])}>
          <Plus className="h-4 w-4" /> Add statistic
        </button>
      </SectionCard>

      <SectionCard title="Hero & ticker" desc="Hero stat blocks, the scrolling stats ticker, and contact details.">
        <div className="grid gap-3 sm:grid-cols-3">
          {heroStats.map((s, i) => (
            <div key={i} className="rounded-md border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <span className="telemetry text-cyan-400">STAT {i + 1}</span>
                <button
                  className="text-rose-400/80 transition-colors hover:text-rose-300"
                  onClick={() => setHeroStats(heroStats.filter((_, idx) => idx !== i))}
                  aria-label="Remove stat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-2 space-y-2">
                <input
                  className="input-dark font-mono"
                  placeholder="99.99%"
                  value={s.value}
                  onChange={(e) => setHeroStats(updateAt(heroStats, i, { value: e.target.value }))}
                />
                <input
                  className="input-dark"
                  placeholder="uptime SLA"
                  value={s.label}
                  onChange={(e) => setHeroStats(updateAt(heroStats, i, { label: e.target.value }))}
                />
              </div>
            </div>
          ))}
        </div>
        <button className="btn-ghost" onClick={() => setHeroStats([...heroStats, { value: '', label: '' }])}>
          <Plus className="h-4 w-4" /> Add stat
        </button>
        <Field label="Ticker items (one per line)">
          <textarea
            rows={4}
            className="input-dark font-mono text-xs"
            placeholder={'99.99% UPTIME SLA\n9.2 AVG EVENT MATCH QUALITY'}
            value={tickerText}
            onChange={(e) => setTickerText(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact email">
            <input
              type="email"
              className="input-dark font-mono text-sm"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </Field>
          <Field label="Response SLA">
            <input
              className="input-dark"
              placeholder="≤ 4h business SLA"
              value={responseSla}
              onChange={(e) => setResponseSla(e.target.value)}
            />
          </Field>
        </div>
      </SectionCard>
    </div>
  );
}
