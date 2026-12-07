/** Marketing + product content for the SyncOps Studio landing experience. */

export interface Package {
  id: string;
  name: string;
  tagline: string;
  price: number;
  priceNote: string;
  features: string[];
  cta: string;
}

export const PACKAGES: Package[] = [
  {
    id: 'single-capi-node',
    name: 'Single-Platform CAPI Setup',
    tagline: 'One network, fully server-side. The fastest path to honest attribution.',
    price: 2400,
    priceNote: 'One-time · per brand',
    features: [
      'Meta CAPI configured in your own server container (Cloud Run or Stape)',
      'Deterministic event_id deduplication core',
      'SHA-256 advanced matching for all PII fields',
      'Event Match Quality tuned toward 9.0+ — unlimited tuning rounds at no extra charge',
      'CNAME first-party proxy setup guide',
      'GTM server container JSON export',
      'Test event logs + QA verification pass',
      '7-day architecture handover SLA',
    ],
    cta: 'Start with Single-Platform',
  },
  {
    id: 'omnichannel-stack',
    name: 'Omnichannel CAPI Setup',
    tagline: 'Every network, one dedup core. Built for brands spending $50k+/mo.',
    price: 5800,
    priceNote: 'One-time · per brand',
    features: [
      'Everything in Single-Platform CAPI Setup',
      'TikTok Events API + Pinterest CAPI relays',
      'GA4 Measurement Protocol validation setup',
      'Google Ads Enhanced Conversions',
      'Multi-destination deduplication engine',
      'Consent Mode v2 wiring (ad_storage / ad_user_data)',
      '30-day post-handover monitoring',
      'Priority Lead Architect channel',
    ],
    cta: 'Start with Omnichannel',
  },
  {
    id: 'enterprise-cloud-run',
    name: 'Enterprise Tracking Build',
    tagline: 'Our most complete tracking build for 8–9 figure portfolios and agencies.',
    price: 12000,
    priceNote: 'One-time · per organization',
    features: [
      'Everything in Omnichannel CAPI Setup',
      'Dedicated regional server-container setup in your own cloud account',
      'Multi-brand / multi-pixel architecture',
      'Custom data warehouse event export',
      'Live status page with uptime monitoring for your setup',
      'Dedicated Lead Architect line',
      'Quarterly EMQ + signal health audits',
      'White-glove migration from existing stack',
    ],
    cta: 'Talk to the Architect',
  },
];

/* ------------------------------------------------------------------ */
/* Client proof — real, verifiable, linked. Never invented.            */
/* The studio's trust case is the founder's 6-year Fiverr practice:   */
/* 323 reviews at 4.9★, 240+ businesses tracked since 2019.            */
/* ------------------------------------------------------------------ */

export const PROOF_URL = 'https://www.fiverr.com/adesh_chandra';

export interface PageWords {
  eyebrow: string;
  title: string;
  intro: string;
}

export type PageWordsKey = 'about' | 'process' | 'agencies' | 'contact';

/** The opening words of the four story pages — the code defaults the console edits. */
export const PAGE_WORDS: Record<PageWordsKey, PageWords> = {
  about: {
    eyebrow: 'about_the_studio',
    title: 'A one-architect studio with a six-year paper trail',
    intro:
      'SyncOps Studio is the studio practice of Adesh Chandra, a tracking and measurement specialist working since December 2019. It exists for one reason: to do this work at the standard it deserves — fixed scope, verified delivery, and a setup the client actually owns.',
  },
  process: {
    eyebrow: 'how_we_work',
    title: 'From first message to handover — nothing off the record',
    intro:
      'Most tracking engagements fail in the gaps: the vague brief, the access hunt, the \u201cis it done?\u201d silence. This process removes the gaps. Every step happens in your client portal, where you can watch it happen.',
  },
  agencies: {
    eyebrow: 'for_agencies',
    title: 'Your clients. Your brand. Our measurement layer.',
    intro:
      'Agencies bring SyncOps in when a client\u2019s tracking is broken and nobody on the team owns that layer. We do the server-side work under your brand, at fixed prices you can plan a margin around — and your client never needs to know we exist.',
  },
  contact: {
    eyebrow: 'contact',
    title: 'Start with a short message.',
    intro:
      'No ticket queue, no sales team, no contact form that vanishes into a CRM. Every channel below reaches the architect personally.',
  },
};

export type SeoKey =
  | 'home' | 'about' | 'process' | 'agencies' | 'contact' | 'faq' | 'pricing' | 'quote'
  | 'reviews' | 'case-studies' | 'notes' | 'work' | 'compare' | 'labs'
  | 'status' | 'terms' | 'privacy'
  | 'tools' | 'toolLostConversions' | 'toolUtmBuilder' | 'toolDatalayerValidator' | 'toolTrackingChecker' | 'toolConsentChecker' | 'toolSgtmEstimator' | 'toolSignalLeakage' | 'toolPixelAuditor' | 'toolOgPreviewGenerator' | 'toolImageCompressor' | 'toolRobotsSitemapGenerator' | 'toolDriveDownloadGenerator' | 'toolQrGenerator' | 'pixelAuditorPrivacy' | 'servicePinterest'
  | 'serviceMeta' | 'serviceTiktok' | 'serviceSnapchat' | 'serviceGoogle' | 'serviceMicrosoft' | 'serviceX' | 'serviceReddit';

/**
 * Each public page's Google title + description — the code defaults the
 * console edits. Keep scripts/prerender-meta.mjs in step: it bakes these
 * defaults into the static HTML for crawlers.
 */
export const PAGE_SEO: Record<SeoKey, { title: string; description: string }> = {
  home: {
    title: 'SyncOps Studio — Server-Side Tracking & CAPI Setup, Done For You',
    description: 'SyncOps Studio — elite server-side tracking and Conversions API setup for 7-to-9 figure e-commerce brands, built and verified for you.',
  },
  about: {
    title: 'About — SyncOps Studio',
    description: 'SyncOps Studio is a one-architect measurement studio: server-side tracking and CAPI setup, practised since 2019, 323 Fiverr reviews at 4.9/5, 240+ businesses tracked.',
  },
  process: {
    title: 'How We Work — SyncOps Studio',
    description: 'The SyncOps engagement process: written scoping and free audit, fixed-scope proposal, access checklist and start gate, build, verification on real traffic, and a handover with the keys.',
  },
  agencies: {
    title: 'For Agencies — SyncOps Studio',
    description: 'White-label server-side tracking delivery for agencies: fixed published prices you can mark up, deliverables under your brand, everything built in your client\u2019s own accounts.',
  },
  contact: {
    title: 'Contact — SyncOps Studio',
    description: 'Contact SyncOps Studio: email the architect directly, use live chat, or order through Fiverr. What happens after you write, step by step.',
  },
  faq: {
    title: 'FAQ — SyncOps Studio',
    description: 'Straight answers about server-side tracking with SyncOps Studio: ownership, pricing, timelines, migration, payments, refunds and privacy.',
  },
  pricing: {
    title: 'Pricing — SyncOps Studio',
    description: 'Every SyncOps Studio package and price, in one place: fixed-scope, one-time engineering fees across server-side CAPI setup, analytics setup, app builds and ChatGPT Ads measurement.',
  },
  quote: {
    title: 'Get a Fixed Quote — SyncOps Studio',
    description: 'A shape the published packages do not describe — multi-store, agency roster, custom scope? Request a fixed quote, scoped from the same published rates, within one business day.',
  },
  reviews: {
    title: 'Reviews — SyncOps Studio',
    description: 'What clients say about SyncOps Studio: a public 4.9/5 record across 323 Fiverr reviews, plus reviews from completed studio engagements.',
  },
  'case-studies': {
    title: 'Case Studies — SyncOps Studio',
    description: 'Documented repairs from real engagements: the problem, the diagnosis, the fix, and how it was proven. Plus the studio\u2019s public, verifiable review record.',
  },
  notes: {
    title: 'Field Notes — SyncOps Studio',
    description: 'Field notes from real tracking engagements: what broke, how it was diagnosed, and what fixed it — Meta CAPI, TikTok Events API, Microsoft Ads and more.',
  },
  work: {
    title: 'Work — SyncOps Studio',
    description: 'The SyncOps Studio portfolio: real products engineered and shipped by the studio — the same team and process we bring to client builds.',
  },
  compare: {
    title: 'Compare — SyncOps Studio vs Stape vs PixelFly',
    description: 'An honest comparison of SyncOps Studio with Stape and PixelFly: what each tool really does, where each one stops, and what a hands-on studio adds.',
  },
  labs: {
    title: 'SyncOps Labs — SyncOps Studio',
    description: 'SyncOps Labs: a live Conversions API payload workbench, a first-party DNS generator and server-side tracking masterclasses — the tooling our architects use on client engagements.',
  },
  status: {
    title: 'System Status — SyncOps Studio',
    description: 'SyncOps Studio service status: uptime design targets, the telemetry model, an edge-stream demonstration and incident-response drills.',
  },
  terms: {
    title: 'Terms & Refunds — SyncOps Studio',
    description: 'How a SyncOps Studio engagement works: fixed scope, direct payments, the refund policy, revision rounds, timelines and your data rights.',
  },
  privacy: {
    title: 'Privacy Policy — SyncOps Studio',
    description: 'What data SyncOps Studio collects and why, cookies and Google AdSense advertising, who processes data, and your export and deletion rights.',
  },
  tools: {
    title: 'Free Tracking Tools — SyncOps Studio',
    description: 'Free, ungated tools from SyncOps Studio: a lost-conversions calculator, an ecommerce UTM builder, and more — every estimate shows its formula.',
  },
  toolLostConversions: {
    title: 'Lost-Conversions Calculator — SyncOps Studio',
    description: 'Estimate how many conversions Safari, ad blockers and consent refusals hide from Meta, Google and TikTok — and what server-side tracking could recover.',
  },
  toolUtmBuilder: {
    title: 'UTM Builder for Ecommerce — SyncOps Studio',
    description: 'Build GA4-clean campaign URLs with Shopify, Meta, Google and TikTok presets, lowercase enforcement, bulk mode and CSV export. Free, no sign-up.',
  },
  toolDatalayerValidator: {
    title: 'GA4 dataLayer Validator — SyncOps Studio',
    description: 'Paste a dataLayer.push and check your GA4 ecommerce events against Google’s specification — missing transaction IDs, string values, item errors — free, in your browser.',
  },
  toolTrackingChecker: {
    title: 'Website Tracking Checker — Lite — SyncOps Studio',
    description: 'Free Lite check of your site’s publicly visible tracking: GTM, GA4, Meta, TikTok and more — read from your homepage code and published GTM container, with the evidence shown.',
  },
  toolConsentChecker: {
    title: 'Consent Mode v2 Checker & Generator — SyncOps Studio',
    description: 'Paste your consent snippet and check all four Consent Mode v2 signals — ad_storage, analytics_storage, ad_user_data, ad_personalization — or generate a correct default snippet. Free, in your browser.',
  },
  toolSgtmEstimator: {
    title: 'Server-Side GTM Cost Estimator — SyncOps Studio',
    description: 'What would server-side GTM hosting really cost you? Sessions in, an honest Stape vs Google Cloud Run comparison out — assumptions and sources printed. Free, no sign-up.',
  },
  toolSignalLeakage: {
    title: 'Signal Leakage Estimator — SyncOps Studio',
    description: 'Ad spend and reported ROAS in — an estimate of the revenue your ad platforms never report because browser pixels miss conversions to ITP, iOS privacy and ad blockers. The model is printed on the page. Free, no sign-up.',
  },
  toolPixelAuditor: {
    title: 'Pixel Auditor — SyncOps Studio',
    description: 'Scan your own site’s public source for the pixels and tags it runs — found vs missing across 33 known signatures, with the gaps in plain words and the fix one click away. Plus the free Chrome extension for the full in-browser audit.',
  },
  toolOgPreviewGenerator: {
    title: 'Open Graph & Meta Tag Preview Generator — SyncOps Studio',
    description: 'Preview how your page looks when shared: Google, X, LinkedIn, Facebook, WhatsApp, Slack and Discord cards from the tags you type, plus copy-paste meta tags and plain-words checks. Free, in your browser — no crawl, no fetch.',
  },
  toolImageCompressor: {
    title: 'Image Compressor — SyncOps Studio',
    description: 'Choose a picture and download a smaller one — resized and recompressed in your browser, with the exact bytes before and after and plain-words checks. Free, no sign-up, nothing ever leaves your browser.',
  },
  toolRobotsSitemapGenerator: {
    title: 'Robots.txt & Sitemap Generator — SyncOps Studio',
    description: 'Write the robots rules, paste your page addresses, and download robots.txt and sitemap.xml — with the cross-check that catches a page your sitemap lists and your robots rules block. Free, in your browser — list mode, never a crawl.',
  },
  toolDriveDownloadGenerator: {
    title: 'Google Drive Direct-Download Generator — SyncOps Studio',
    description: 'Paste a Google Drive share link and get the direct download link — Docs, Sheets and Slides as export links, bulk up to 200, with the sharing checklist and warnings. Free, in your browser — a pure string rewrite, never a fetch.',
  },
  toolQrGenerator: {
    title: 'QR Code Generator — SyncOps Studio',
    description: 'Paste a link and download a static QR code — sized for print, with the scan-test guidance and the plain-words checks that say whether it will actually scan. Free, in your browser — never changes, never tracks scans.',
  },
  pixelAuditorPrivacy: {
    title: 'Pixel Auditor Privacy Policy — SyncOps Studio',
    description: 'The SyncOps Pixel Auditor Chrome extension collects no data, makes no network calls, and keeps funnel-walk recordings only in your browser’s session storage. Its full privacy policy.',
  },
  servicePinterest: {
    title: 'Pinterest Tag & Conversions API Setup — SyncOps Studio',
    description: 'Pinterest tag installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Pinterest’s own test tools. Delivered under the published Analytics & Pixel Setup packages, from $590.',
  },
  serviceMeta: {
    title: 'Meta Pixel & Conversions API Setup — SyncOps Studio',
    description: 'Meta Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Events Manager. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.',
  },
  serviceTiktok: {
    title: 'TikTok Pixel & Events API Setup — SyncOps Studio',
    description: 'TikTok pixel plus server-side Events API — the Purchase event fired from the completed order, deduplicated and verified in TikTok’s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.',
  },
  serviceSnapchat: {
    title: 'Snapchat Pixel & Conversions API Setup — SyncOps Studio',
    description: 'Snap Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Snapchat’s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.',
  },
  serviceGoogle: {
    title: 'Google Ads & GA4 Tracking Setup — SyncOps Studio',
    description: 'GA4 and Google Ads conversion tracking through GTM — Enhanced Conversions, Consent Mode v2 and totals reconciled against real orders. Delivered under the published Analytics & Pixel Setup packages, from $590.',
  },
  serviceMicrosoft: {
    title: 'Microsoft Ads UET & Conversion Setup — SyncOps Studio',
    description: 'Microsoft Ads UET tag installation and conversion setup, verified firing clean — plus the documented account-reinstatement appeal method. Delivered under the published Analytics & Pixel Setup packages, from $590.',
  },
  serviceX: {
    title: 'X (Twitter) Pixel & Conversions API Setup — SyncOps Studio',
    description: 'X pixel plus server-side Conversions API on shared event identifiers — each conversion counted once, delivered and verified. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.',
  },
  serviceReddit: {
    title: 'Reddit Pixel & Conversions API Setup — SyncOps Studio',
    description: 'Reddit Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Reddit’s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.',
  },
};

export interface LinkItem {
  label: string;
  to: string;
}

/** Header menu page links — the code defaults the console edits. */
export const NAV_LINKS: LinkItem[] = [
  { label: 'Services', to: '/services' },
  { label: 'Labs', to: '/labs' },
  { label: 'Work', to: '/work' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Compare', to: '/compare' },
  { label: 'Field Notes', to: '/notes' },
  { label: 'About', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

/** Footer "Studio" column links — the code defaults the console edits. */
export const FOOTER_LINKS: LinkItem[] = [
  { label: 'How we work', to: '/process' },
  { label: 'Case studies', to: '/case-studies' },
  { label: 'About the studio', to: '/about' },
  { label: 'Contact', to: '/contact' },
  { label: 'Our work', to: '/work' },
  { label: 'Compare: Studio vs DIY', to: '/compare' },
  { label: 'Terms & Refunds', to: '/terms' },
  { label: 'Privacy Policy', to: '/privacy' },
  { label: 'Field notes', to: '/notes' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Free tools', to: '/tools' },
  { label: 'Reviews', to: '/reviews' },
  { label: 'For agencies', to: '/for-agencies' },
  { label: 'FAQ', to: '/faq' },
  { label: 'Live status', to: '/status' },
  { label: 'SyncOps Labs', to: '/labs' },
];

export interface ProofStat {
  value: string;
  label: string;
}

export const PROOF_STATS: ProofStat[] = [
  { value: '4.9/5', label: 'average rating · 323 Fiverr reviews' },
  { value: '240+', label: 'businesses tracked since 2019' },
  { value: '1', label: 'architect — you always talk to the builder' },
  { value: '2019', label: 'practising on Fiverr since December 2019' },
];

export interface ProofQuote {
  quote: string;
  author: string;
  context: string;
}

export const PROOF_QUOTES: ProofQuote[] = [
  {
    quote: 'Great to work with. Knows how to get the job done.',
    author: 'tanya7474',
    context: 'Fiverr review · United States',
  },
  {
    quote: 'Would highly recommend working with him. He knows his stuff.',
    author: 'bongeka_buhle',
    context: 'Fiverr review · South Africa',
  },
  {
    quote: 'He always does a great job.',
    author: 'smartkft',
    context: 'Fiverr review · Italy · repeat client',
  },
];

export interface PipelineStep {
  title: string;
  desc: string;
  mono: string;
  /** Named deliverables for the stage, rendered as a checklist on the
   * stage card. Optional: console-saved steps predate the field and
   * render without a list rather than breaking. */
  deliverables?: string[];
}

export const PIPELINE_STEPS: PipelineStep[] = [
  {
    title: 'Audit',
    desc: 'Before anything is built, your current tracking is audited: what fires, what is missing, and what is double-counted. The findings are yours either way — if the setup is already healthy, we will say so.',
    mono: 'findings in writing · yours to keep',
    deliverables: [
      'Written audit findings — what fires, what is missing, what double-counts',
      'A fixed-scope proposal with a named deliverable list',
      'An honest recommendation — including “none” if no package is needed',
    ],
  },
  {
    title: 'Provisioning',
    desc: 'The server container and first-party routing are provisioned inside your own accounts — your tag manager, your cloud project or Stape account, your subdomain. The studio builds; you own.',
    mono: 'your accounts · your keys · your subdomain',
    deliverables: [
      'GTM server container in your account (Cloud Run or Stape)',
      'First-party tracking subdomain, routed by CNAME',
      'Consent Mode v2 wiring (ad_storage / ad_user_data)',
    ],
  },
  {
    title: 'Routing & Deduplication',
    desc: 'Browser and server events are routed to each platform over one deterministic event_id, so every conversion is received exactly once — with SHA-256 hashed matching parameters for match quality.',
    mono: 'one event_id · browser + server · counted once',
    deliverables: [
      'Deterministic event_id deduplication core',
      'SHA-256 advanced matching on customer parameters',
      'Server relays per package — Meta CAPI, TikTok Events API, Pinterest CAPI, GA4, Google Ads Enhanced Conversions',
    ],
  },
  {
    title: 'Verification',
    desc: 'Nothing is called done on our word. Events are proven in each platform\u2019s own test log — test events first, then live traffic — under the Verification Guarantee, and the recorded checks are handed over as your verification pack.',
    mono: 'verified in the platform\u2019s test log · or we keep working free',
    deliverables: [
      'Verification pack — the recorded test-log checks for every event',
      'Event Match Quality measured on live traffic and tuned toward 9.0+ on CAPI work — unlimited tuning rounds at no extra charge, and any data gap named in writing',
      'Container exports, documentation and credentials handed over',
    ],
  },
];

/**
 * Fill missing per-stage deliverables on console-saved pipeline steps.
 * The Studio Console step editor has no deliverables field, so a saved
 * step never carries the lists defined above; when the site config is
 * merged (lib/siteConfig.ts), a saved step whose deliverables are
 * missing/empty inherits the list from the code-default step with the
 * exact same title. Steps with their own deliverables — and titles with
 * no matching default — pass through untouched.
 */
export function withDefaultDeliverables(steps: PipelineStep[]): PipelineStep[] {
  return steps.map((step) => {
    if (step.deliverables && step.deliverables.length > 0) return step;
    const fallback = PIPELINE_STEPS.find((d) => d.title === step.title);
    return fallback?.deliverables ? { ...step, deliverables: fallback.deliverables } : step;
  });
}
