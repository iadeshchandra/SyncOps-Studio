/** Studio service lines — the ways clients can work with SyncOps Studio.
 * Each line carries fixed-scope, fixed-price packages (same transparent-pricing
 * playbook as the CAPI tiers). CAPI packages mirror src/data/content.ts PACKAGES. */

export interface ServicePackage {
  id: string;
  name: string;
  price: string; // formatted label, e.g. '$2,400' or 'Custom' — derived from priceUsd on save
  /** The money truth (Batch 6): numeric USD price. Optional only so lines saved before it existed still load — packagePriceUsd() falls back to parsing the label. */
  priceUsd?: number;
  blurb: string;
  features: string[];
}

export interface ServiceLineProof {
  /** Short trust line, e.g. '4.9★ · 323 Fiverr reviews'. Real and verifiable only. */
  text: string;
  url: string;
  urlLabel: string;
}

/** The Verification Guarantee — the studio's workmanship promise on every
 * measurement setup. Bounded on purpose: it promises the events verify in
 * the platform's own test log (work we control), never ad results, revenue
 * or platform approvals (things no honest studio controls). One home for
 * the wording so the pricing page, service pages, FAQ and the Verification
 * Pack PDF can never drift apart. */
export const VERIFICATION_GUARANTEE =
  'Every setup is verified in the platform\u2019s own test log before we call it done. ' +
  'If your events don\u2019t verify, we keep working at no charge until they do. ' +
  'If we can\u2019t make them verify, you get a full refund for that package.';

export interface ServiceLine {
  id: string;
  name: string;
  tagline: string;
  description: string;
  icon: string; // lucide icon name — mapped by components
  packages: ServicePackage[];
  /** Optional trust proof rendered under the description. */
  proof?: ServiceLineProof;
  /** Optional concierge note rendered above the CTA. */
  migrationNote?: string;
  /** Optional assurance line rendered under the packages (the Verification
   * Guarantee on the measurement lines). */
  guarantee?: string;
  /** Storefront visibility (console Services tab): absent/true = shown on
   * every public surface; false = hidden from the homepage, pricing, the
   * hire modal and its own page. Existing orders and the console are
   * unaffected — hiding is a storefront switch, never a deletion. */
  active?: boolean;
}

/** The numeric USD price of a package: priceUsd when present, else parsed from the label. */
export function packagePriceUsd(pkg: ServicePackage): number {
  if (typeof pkg.priceUsd === 'number' && Number.isFinite(pkg.priceUsd)) return pkg.priceUsd;
  const n = Number(String(pkg.price ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** The one display label for a package's price, derived from the number: $2,400 — or Custom when 0. */
export function displayPrice(pkg: ServicePackage): string {
  const usd = packagePriceUsd(pkg);
  return usd > 0 ? `$${usd.toLocaleString('en-US')}` : 'Custom';
}

export const SERVICE_LINES: ServiceLine[] = [
  {
    id: 'capi',
    name: 'Server-Side Tracking & CAPI Setup',
    tagline: 'Tracking that proves itself.',
    description:
      'Server-side tagging and Conversions API setup for 7–9 figure e-commerce brands. ' +
      'Deterministic deduplication, first-party data pipelines, and SLA-backed handovers — ' +
      'attribution your media buying can finally trust.',
    icon: 'Satellite',
    proof: {
      text: '4.9/5 from 323 Fiverr reviews · 240+ businesses tracked since 2019',
      url: 'https://www.fiverr.com/adesh_chandra',
      urlLabel: 'Read the reviews',
    },
    migrationNote:
      'On Stape, PixelFly or plain GTM? We migrate your tracking to a done-for-you server-side setup — free with any package.',
    guarantee: VERIFICATION_GUARANTEE,
    packages: [
      {
        id: 'single-capi-node',
        name: 'Single-Platform CAPI Setup',
        price: '$2,400',
        priceUsd: 2400,
        blurb: 'One network, fully server-side. The fastest path to honest attribution.',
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
      },
      {
        id: 'omnichannel-stack',
        name: 'Omnichannel CAPI Setup',
        price: '$5,800',
        priceUsd: 5800,
        blurb: 'Every network, one dedup core. Built for brands spending $50k+/mo.',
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
      },
      {
        id: 'enterprise-cloud-run',
        name: 'Enterprise Tracking Build',
        price: '$12,000',
        priceUsd: 12000,
        blurb: 'Our most complete tracking build for 8–9 figure portfolios and agencies.',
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
      },
    ],
  },
  {
    id: 'analytics',
    name: 'Analytics & Pixel Setup',
    tagline: 'Every platform, measured right',
    description:
      'Web analytics and tracking-pixel setup across the major ad platforms. ' +
      'GTM architecture, consent-mode compliance, and event QA — so every dollar of ' +
      'spend is measured once, correctly, everywhere.',
    icon: 'Radar',
    proof: {
      text: '4.9/5 from 323 Fiverr reviews · the same hands that set up 240+ businesses',
      url: 'https://www.fiverr.com/adesh_chandra',
      urlLabel: 'Read the reviews',
    },
    guarantee: VERIFICATION_GUARANTEE,
    packages: [
      {
        id: 'pixel-foundation',
        name: 'Pixel Foundation',
        price: '$590',
        priceUsd: 590,
        blurb: 'Core tracking done right — Meta + GA4 wired cleanly through GTM.',
        features: [
          'Meta Pixel + GA4 via Google Tag Manager',
          'Consent-mode basics (GDPR / DMA ready)',
          'Standard events mapped to your funnel',
          'QA checklist with test traffic verification',
          'Handover doc + 7-day support window',
        ],
      },
      {
        id: 'full-funnel-tracking',
        name: 'Full-Funnel Tracking',
        price: '$1,490',
        priceUsd: 1490,
        blurb: 'Every network, one source of truth — pixels plus server-side CAPI lite.',
        features: [
          'Meta + Google Ads + TikTok + Pinterest pixels',
          'Server-side CAPI lite relay for key events',
          'Full consent-mode implementation',
          'Custom event architecture for your funnel',
          'Event QA pass across all destinations',
        ],
      },
      {
        id: 'measurement-partner',
        name: 'Measurement Partner',
        price: '$2,900',
        priceUsd: 2900,
        blurb: 'Tracking as a managed capability — dashboards, reviews, priority support.',
        features: [
          'Everything in Full-Funnel Tracking',
          'Custom analytics dashboards',
          'Monthly measurement health review',
          'Priority support channel',
          'Quarterly tracking roadmap session',
        ],
      },
    ],
  },
  {
    id: 'appdev',
    name: 'AI-Accelerated App Builds',
    tagline: 'Custom software in weeks, not quarters',
    description:
      'We build any app on demand to your requirements using AI-accelerated engineering — ' +
      'human-architected, shipped fast, and maintained after launch. Every product in our ' +
      'portfolio was built this way.',
    icon: 'AppWindow',
    packages: [
      {
        id: 'mvp-sprint',
        name: 'MVP Sprint',
        price: '$4,900',
        priceUsd: 4900,
        blurb: 'A scoped, working MVP in 2 weeks — real software, real users.',
        features: [
          'Scoped MVP delivered in 2 weeks',
          'Production web app, deployed + hosted',
          'Admin basics and content management',
          'Launch support and handover docs',
          'You own 100% of the code',
        ],
      },
      {
        id: 'product-build',
        name: 'Product Build',
        price: '$12,000',
        priceUsd: 12000,
        blurb: 'A full product in 4–6 weeks — auth, payments, admin, QA, handover.',
        features: [
          'Full product build, 4–6 weeks',
          'Auth, payments, and admin console',
          'QA pass + architecture handover',
          'Analytics and tracking wired in',
          '30-day post-launch fix window',
        ],
      },
      {
        id: 'studio-partner',
        name: 'Studio Partner',
        price: 'Custom',
        priceUsd: 0,
        blurb: 'Dedicated build-and-operate partnership with a monthly care plan.',
        features: [
          'Dedicated build + operate engagement',
          'Monthly care plan (hosting, updates, monitoring)',
          'Product roadmap co-ownership',
          'Priority build queue',
          'Quarterly architecture reviews',
        ],
      },
    ],
  },
  {
    id: 'chatgpt-ads',
    name: 'ChatGPT Ads Measurement',
    tagline: 'The new channel, measured like Meta',
    description:
      "ChatGPT Ads measurement for advertisers on OpenAI's new channel: the Measurement Pixel, " +
      'the server-side Conversions API, and one deduplication core — so ChatGPT optimises on ' +
      'conversions that actually happened, counted once. Built by the same hands as our Meta CAPI work.',
    icon: 'Bot',
    proof: {
      text: '4.9/5 from 323 Fiverr reviews · 240+ businesses tracked since 2019',
      url: 'https://www.fiverr.com/adesh_chandra',
      urlLabel: 'Read the reviews',
    },
    guarantee: VERIFICATION_GUARANTEE,
    packages: [
      {
        id: 'chatgpt-ads-addon',
        name: 'ChatGPT Ads Signal Add-On',
        price: '$490',
        priceUsd: 490,
        blurb: 'For existing tracking clients: pixel live and verified on your current stack.',
        features: [
          'OpenAI Measurement Pixel via GTM, debug-verified',
          'Standard events mapped (purchase, lead, sign-up)',
          'oppref click-reference survival check end-to-end',
          'CSP allowlist for OpenAI measurement domains',
          'One conversion event configured in Ads Manager',
          'Handover note with event map + QA evidence',
        ],
      },
      {
        id: 'chatgpt-ads-setup',
        name: 'ChatGPT Ads Measurement Setup',
        price: '$890',
        priceUsd: 890,
        blurb: 'Pixel + Conversions API, deduplicated — the full signal stack for the new channel.',
        features: [
          'Everything in Signal Add-On',
          'Conversions API via GTM server / Stape, validate-first',
          'Pixel + CAPI deduplication on one shared event_id',
          'Advanced matching: SHA-256 hashed identifiers',
          'Consent wiring — pixel held until consent where a CMP runs',
          'Duplicate-count test proven on real transactions',
        ],
      },
      {
        id: 'chatgpt-ads-partner',
        name: 'ChatGPT Ads Measurement Partner',
        price: '$1,900',
        priceUsd: 1900,
        blurb: 'Setup plus blended reporting and 30 days of signal health.',
        features: [
          'Everything in Measurement Setup',
          'Looker Studio report blending ChatGPT Ads + Meta + Google',
          'Per-market currency/timezone reporting discipline',
          'Partner hookups: Hightouch / Tealium / LiveRamp where present',
          'Campaign-readiness review: hints, creative spec, bot access',
          '30-day signal-health monitoring',
        ],
      },
    ],
  },
  {
    id: 'deep-test',
    name: 'Deep Test for AI-Built Apps',
    tagline: 'Built by AI? Now prove it works.',
    description:
      'A full independent audit for apps built with AI tools, no-code builders, or small teams moving fast. ' +
      'Every screen walked, every flow clicked, database rules probed as a stranger — and a plain-words ' +
      'report that ranks every finding by danger, with the fix spelled out. AI apps fail in predictable ' +
      'patterns; this test looks for exactly those patterns.',
    icon: 'ScanSearch',
    proof: {
      text: '4.9/5 from 323 Fiverr reviews · 240+ businesses served since 2019',
      url: 'https://www.fiverr.com/adesh_chandra',
      urlLabel: 'Read the reviews',
    },
    packages: [
      {
        id: 'deep-test-essentials',
        name: 'Essentials Test',
        price: '$490',
        priceUsd: 490,
        blurb: 'The core flows, the security probes, the truthfulness checks — the cracks that hurt first.',
        features: [
          'Report within 48 hours — at least 10 verified findings, or the test is free',
          '\u201cVerified findings\u201d means reproduced, evidence-backed issues — never guesses or padding',
          'Full walk of the core flows (up to ~15 screens, every state)',
          'Security probes: stranger and signed-in read/write tests on your main data',
          'Truthfulness checks — "saved" states, placeholder data shown as real',
          'Money path walked to the payment boundary',
          'Account flows: sign-up, verification, reset, duplicates',
          'Danger-ranked findings report in plain words, with fixes',
        ],
      },
      {
        id: 'deep-test-full',
        name: 'Full Deep Test',
        price: '$1,490',
        priceUsd: 1490,
        blurb: 'The complete method: every screen, every rule, every role — plus the floor test.',
        features: [
          'Report within 4 business days — at least 20 verified findings, or the test is free',
          '\u201cVerified findings\u201d means reproduced, evidence-backed issues — never guesses or padding',
          'Everything in Essentials Test, across the whole app — no screen cap',
          'Full database-rules audit: every collection, every role, the wrong-user tests',
          'Floor test: weak phone, weak network, interrupted connections',
          'Experience review: first five seconds, navigation, wording, accessibility basics',
          'One-page scorecard across the seven test areas',
          'Evidence pack: screens + steps to reproduce every finding',
          'One written clarification round on the report',
        ],
      },
      {
        id: 'deep-test-verify',
        name: 'Deep Test + Fix & Verify',
        price: '$2,900',
        priceUsd: 2900,
        blurb: 'The full test, then we come back and prove the fixes actually fixed it.',
        features: [
          'Everything in Full Deep Test',
          'Covered by the Verification Guarantee: fixes are re-tested, and if a fix does not verify we keep working at no charge until the re-test passes — if it cannot be made to pass, a full refund for this package',
          'Fix guidance notes on every critical and serious finding',
          'A full verification re-test after your fixes: every finding re-walked',
          'Each finding closed out as fixed or still open — no honour system',
          'Final clean summary you can show partners, buyers, or investors',
        ],
      },
    ],
  },
  {
    id: 'assurance',
    name: 'Measurement Assurance',
    tagline: 'Your measurement, re-tested every month by the architect',
    description:
      'Tracking drifts: tags get edited, consent banners change, platforms rename events, ' +
      'and a setup that verified in January can be quietly broken by March. Measurement ' +
      'Assurance is a monthly service — not hosting, not a platform subscription. The same ' +
      'architect who builds measurement re-tests yours every month in each platform\u2019s own ' +
      'test tools, flags what drifted in plain words, and repairs the small breaks before ' +
      'they cost you a month of optimisation.',
    icon: 'ShieldCheck',
    guarantee: VERIFICATION_GUARANTEE,
    packages: [
      {
        id: 'assurance-monthly',
        name: 'Assurance — Monthly',
        price: '$99',
        priceUsd: 99,
        blurb:
          '$99/month, billed monthly, cancel anytime. A monthly expert service ' +
          'retainer — you are paying for the architect\u2019s re-testing and care, ' +
          'never for servers or hosting.',
        features: [
          '$99/month, billed monthly, cancel anytime — a service retainer, not infrastructure',
          'Every live event re-tested monthly in each platform\u2019s own test tools',
          'Broken or drifted events flagged with a plain-words note in your client portal',
          'Small tag and pixel repairs included — the fixes that don\u2019t need a new project',
          'A one-page monthly proof note: what was checked, what was found, what was fixed',
          'The Verification Guarantee applies to every re-test',
        ],
      },
    ],
  },
];

export function getServiceLine(id: string): ServiceLine {
  return SERVICE_LINES.find((l) => l.id === id) ?? SERVICE_LINES[0];
}
