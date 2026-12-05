/**
 * Studio Tools — the one editable data file for every free tool.
 *
 * Assumptions, presets and signature-style tables live here (never inside
 * page components) so a number can be corrected in one place. Date-stamp
 * every change: tool pages print TOOLS_UPDATED so visitors — and the
 * studio — can see how fresh the assumptions are.
 */

export const TOOLS_UPDATED = '2026-12-05';
export const TOOLS_UPDATED_LABEL = 'December 2026';

export interface ToolMeta {
  slug: string;
  name: string;
  blurb: string;
  /** One benefit line for menus — what the visitor gets, not what it is. */
  benefit: string;
  status: 'live' | 'soon';
  phase: string;
}

/**
 * Console-set visibility for one tool. 'live' is the tool's normal
 * state; 'soon' shows it as coming soon on the hub (no link, no page
 * in the menus); 'hidden' removes it from the hub, the menus and its
 * own route entirely. The map lives in `platformConfig/public` as
 * `toolVisibility` (see src/lib/siteConfig.ts) — a saved entry wins
 * for its slug, an absent slug keeps its code default, and an unknown
 * slug is ignored. No new collection, no rules change.
 */
export type ToolVisibility = 'live' | 'soon' | 'hidden';

/** Sparse override map: slug → visibility. Empty = every tool uses its code default. */
export type ToolVisibilityMap = Partial<Record<string, ToolVisibility>>;

export const TOOLS: ToolMeta[] = [
  {
    slug: 'lost-conversions-calculator',
    name: 'Lost-Conversions Calculator',
    blurb:
      'Estimate how many conversions your ad platforms never see — and what recovering a conservative share of them is worth each month.',
    benefit: 'See the revenue your pixels are missing — in about 30 seconds.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'utm-builder',
    name: 'UTM Builder for Ecommerce',
    blurb:
      'Campaign URLs with Shopify, Meta, Google and TikTok presets, lowercase enforcement, bulk mode and CSV export.',
    benefit: 'Campaign links GA4 reads correctly — first time, every time.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'datalayer-validator',
    name: 'GA4 dataLayer Validator',
    blurb: 'Paste a dataLayer event and check it against the GA4 ecommerce specification.',
    benefit: 'Catch the event errors quietly eating your revenue data.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'tracking-checker',
    name: 'Website Tracking Checker — Lite',
    blurb:
      'A scan of your homepage’s publicly visible code and published GTM container for tracking signatures — with the evidence shown.',
    benefit: 'One URL, one honest verdict on your whole tracking setup.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'consent-mode-checker',
    name: 'Consent Mode v2 Checker & Generator',
    blurb: 'Check the four Consent Mode v2 signals in your snippet — and generate a correct default snippet to copy.',
    benefit: 'Check Consent Mode v2 before Google throttles your ads.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'sgtm-cost-estimator',
    name: 'Server-Side GTM Cost Estimator',
    blurb: 'Sessions and events in, an honest monthly hosting-cost range out — before anyone sells you a server.',
    benefit: 'Know what server-side GTM would really cost you each month.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'signal-leakage-estimator',
    name: 'Signal Leakage Estimator',
    blurb:
      'Ad spend and reported ROAS in — an estimate of the revenue your platforms never report because browser pixels missed the conversions, with the model printed.',
    benefit: 'What is signal loss costing you each month? Two numbers, one honest estimate.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'pixel-auditor',
    name: 'Pixel Auditor',
    blurb:
      'Scan your own site’s public source for the pixels and tags it runs — found vs missing across the 33 signatures the Pixel Auditor knows, with the gaps in plain words. Plus the free Chrome extension that audits any page live, in your browser.',
    benefit: 'See every pixel and tag on a page — the real ones, in your own browser.',
    status: 'live',
    phase: 'Free · Chrome extension',
  },
  {
    slug: 'og-preview-generator',
    name: 'Open Graph & Meta Tag Preview Generator',
    blurb:
      'Type in your page’s title, description and image and see the share cards Google, X, LinkedIn, Facebook, WhatsApp, Slack and Discord would show — plus the tags to paste and plain-words checks.',
    benefit: 'See your share cards before you publish — and fix the tags that break them.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'image-compressor',
    name: 'Image Compressor',
    blurb:
      'Choose a picture and download a smaller one — resized and recompressed in your browser, with the exact bytes before and after and the plain-words checks that say what to fix first. Your images never leave this browser.',
    benefit: 'A smaller image, measured honestly — and the page-weight advice that comes with it.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'robots-sitemap-generator',
    name: 'Robots.txt & Sitemap Generator',
    blurb:
      'Write the robots rules, paste your page addresses, and download both files — with the cross-check that catches a page your sitemap lists and your robots rules block. List mode only: the page never crawls your site.',
    benefit: 'Two files search engines can actually use — and the blocked-page clash caught before you publish.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'drive-download-generator',
    name: 'Google Drive Direct-Download Generator',
    blurb:
      'Paste a Google Drive share link and get the link that downloads the file — Docs, Sheets and Slides as export links, bulk up to 200, and the sharing warnings that decide whether anyone can open it. Pure string rewrite: the page never touches Google’s servers.',
    benefit: 'A download link that works for everyone — plus the sharing checklist that proves it.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
  {
    slug: 'qr-generator',
    name: 'QR Code Generator',
    blurb:
      'Paste a link and download a static QR code — sized for print, with the scan-test guidance and the plain-words checks that say whether it will actually scan. Never changes, never tracks scans.',
    benefit: 'A code that works in print — and the UTM tie-in that proves the visit lands in GA4.',
    status: 'live',
    phase: 'Free · no sign-up',
  },
];

/* ------------------------------------------------------------------ */
/* Lost-conversions calculator                                         */
/* ------------------------------------------------------------------ */

/**
 * The model, deliberately conservative and shown on the page:
 *
 *   missed conversions      = monthly orders × missed share
 *   recoverable conversions = missed × recovery band (30–50%)
 *   recoverable revenue     = recoverable conversions × average order value
 *
 * "Missed share" is the portion of real conversions ad platforms fail to
 * record because of Safari/Firefox tracking prevention, ad blockers and
 * consent refusals under browser-only (pixel) tracking. The platform
 * presets below start at the low end of each platform's published loss
 * range (PUBLISHED_LOSS_RANGES) — the visitor can move the slider;
 * nothing is hidden. The recovery band is NOT 100%: server-side
 * tracking recovers a share of the missed events, never all of them.
 */
export const RECOVERY_BAND = { low: 0.3, high: 0.5 } as const;

/**
 * The published per-platform loss ranges both loss tools cite, in the
 * same words in both places — LeadJourney's published table ("Typical
 * conversion loss by platform", from public studies and LeadJourney
 * customer audits): Meta 30–50%, Google 15–35%, LinkedIn 25–45%,
 * TikTok 35–55%, Microsoft 15–30% of real conversions unreported by
 * a browser pixel without a server-side feed. The two tools model the
 * loss differently — the LC presets start at each platform's low end,
 * the SLE models one 25–35% band — but the citation they show is one
 * story, not two.
 */
export const PUBLISHED_LOSS_RANGES =
  'Published loss ranges (LeadJourney, from public studies and customer audits): Meta 30–50%, Google 15–35%, TikTok 35–55% of real conversions go unreported by a browser pixel without a server-side feed.';

export interface PlatformPreset {
  id: string;
  label: string;
  missedShare: number; // 0–1
  note: string;
}

export const PLATFORM_PRESETS: PlatformPreset[] = [
  {
    id: 'meta',
    label: 'Meta (Facebook / Instagram)',
    missedShare: 0.3,
    note: 'Published loss range 30–50% — iOS and Safari weigh heaviest here: Apple’s tracking prevention hits Meta’s browser pixel hardest.',
  },
  {
    id: 'google',
    label: 'Google Ads',
    missedShare: 0.15,
    note: 'Published loss range 15–35% — Google’s own signals and signed-in users soften the loss; blockers and consent refusals still bite.',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    missedShare: 0.35,
    note: 'Published loss range 35–55% — a young, mobile-first audience, mostly in-app browsers and Safari, where browser pixels lose the most.',
  },
  {
    id: 'mixed',
    label: 'A mix of platforms',
    missedShare: 0.3,
    note: 'A blended starting point across Meta, Google and TikTok traffic — the published ranges run 15–55% across the three.',
  },
];

/* ------------------------------------------------------------------ */
/* UTM builder                                                         */
/* ------------------------------------------------------------------ */

export interface UtmPreset {
  id: string;
  label: string;
  source: string;
  medium: string;
  hint: string;
}

export const UTM_PRESETS: UtmPreset[] = [
  { id: 'meta-feed', label: 'Meta — Feed / Stories', source: 'facebook', medium: 'paid_social', hint: 'For Instagram-only placements, use the Meta — Instagram preset so the source stays instagram.' },
  { id: 'meta-ig', label: 'Meta — Instagram', source: 'instagram', medium: 'paid_social', hint: 'Keep the campaign name identical to the Meta campaign for clean GA4 matching.' },
  { id: 'google-search', label: 'Google Ads — Search', source: 'google', medium: 'cpc', hint: 'GA4 expects medium cpc for paid search; do not invent variants.' },
  { id: 'google-pmax', label: 'Google Ads — Performance Max', source: 'google', medium: 'cpc', hint: 'PMax auto-tagging covers most cases; UTMs help inside GA4 reports.' },
  { id: 'tiktok', label: 'TikTok Ads', source: 'tiktok', medium: 'paid_social', hint: 'Mirror the TikTok campaign name so platform and GA4 numbers reconcile.' },
  { id: 'pinterest', label: 'Pinterest Ads', source: 'pinterest', medium: 'paid_social', hint: 'Same paid_social medium as Meta/TikTok keeps channel grouping tidy.' },
  { id: 'klaviyo', label: 'Klaviyo — Campaign', source: 'klaviyo', medium: 'email', hint: 'Use the flow/campaign name as utm_campaign, e.g. bfcm_hero_send.' },
  { id: 'klaviyo-flow', label: 'Klaviyo — Flow', source: 'klaviyo', medium: 'email', hint: 'Name flows once (welcome_series, abandoned_cart) and never rename them.' },
  { id: 'organic-social', label: 'Organic social post', source: 'facebook', medium: 'social', hint: 'Swap the source per network; medium social separates it from paid.' },
];

/* ------------------------------------------------------------------ */
/* GA4 dataLayer validator — the ecommerce spec table                  */
/* ------------------------------------------------------------------ */

/**
 * The GA4 ecommerce event specification the validator checks against
 * (Google's recommended-events reference). Encoded as data so a spec
 * change is a one-line edit here, never a code change.
 *
 * valueCurrency: 'required'  — GA4 needs value + currency to count revenue
 *                'recommended' — revenue reporting is incomplete without them
 *                'optional' — not expected for this event
 */
export interface Ga4EventSpec {
  name: string;
  itemsRequired: boolean;
  transactionId: 'required' | 'none';
  valueCurrency: 'required' | 'recommended' | 'optional';
}

export const GA4_ECOMMERCE_EVENTS: Ga4EventSpec[] = [
  { name: 'view_item_list', itemsRequired: true, transactionId: 'none', valueCurrency: 'optional' },
  { name: 'select_item', itemsRequired: true, transactionId: 'none', valueCurrency: 'optional' },
  { name: 'view_item', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'add_to_wishlist', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'add_to_cart', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'remove_from_cart', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'view_cart', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'begin_checkout', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'add_shipping_info', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'add_payment_info', itemsRequired: true, transactionId: 'none', valueCurrency: 'recommended' },
  { name: 'purchase', itemsRequired: true, transactionId: 'required', valueCurrency: 'required' },
  { name: 'refund', itemsRequired: false, transactionId: 'required', valueCurrency: 'recommended' },
  { name: 'view_promotion', itemsRequired: false, transactionId: 'none', valueCurrency: 'optional' },
  { name: 'select_promotion', itemsRequired: false, transactionId: 'none', valueCurrency: 'optional' },
];

export const GA4_SPEC_SOURCE =
  'Checked against Google’s GA4 ecommerce recommended-events specification (developers.google.com/analytics/devguides/collection/ga4/ecommerce).';

/* ------------------------------------------------------------------ */
/* Lite Tracking Checker — signature table                             */
/* ------------------------------------------------------------------ */

/**
 * What the checker looks for in a homepage's public code and in the
 * published GTM container file. Patterns are regex sources applied to
 * the raw text of both. Keep this table current — signatures rot as
 * platforms change their loaders (see the research report, §5).
 *
 * `core` signatures count toward the public-signals score. A signature
 * is only ever reported Found / Not found in public code / Couldn't
 * check — never as proof a tag fired or a server event arrived.
 */
export interface TrackingSignature {
  id: string;
  label: string;
  kind: 'platform' | 'infrastructure' | 'consent' | 'server-signal';
  core: boolean;
  patterns: string[];
  /** Regex source with one capture group: the public ID, shown as evidence. */
  idPattern?: string;
  foundNote: string;
  missingNote: string;
  fixNote: string;
}

export const TRACKING_SIGNATURES: TrackingSignature[] = [
  {
    id: 'gtm',
    label: 'Google Tag Manager',
    kind: 'infrastructure',
    core: false,
    patterns: ['googletagmanager\\.com/gtm\\.js', 'GTM-[A-Z0-9]{4,}'],
    idPattern: '(GTM-[A-Z0-9]{4,})',
    foundNote: 'A GTM container is installed — the container’s published contents can be checked below.',
    missingNote: 'No GTM container reference in the public code read. Tracking may be hard-coded, app-injected, or on another page.',
    fixNote: 'Install one GTM container and route tags through it, so tracking can be audited and changed without code releases.',
  },
  {
    id: 'ga4',
    label: 'Google Analytics 4',
    kind: 'platform',
    core: true,
    patterns: ['G-[A-Z0-9]{6,}', 'gtag\\(/config', 'googletagmanager\\.com/gtag/js'],
    idPattern: '(G-[A-Z0-9]{6,})',
    foundNote: 'A GA4 measurement ID is present in public code or the published container.',
    missingNote: 'No GA4 measurement ID found in the public code read. It may load later, via an app, or after consent.',
    fixNote: 'Install GA4 (directly or via GTM) and verify pageviews and ecommerce events in DebugView.',
  },
  {
    id: 'meta',
    label: 'Meta (Facebook) Pixel',
    kind: 'platform',
    core: true,
    patterns: ['connect\\.facebook\\.net', 'fbq\\('],
    idPattern: "fbq\\(\\s*['\"]init['\"]\\s*,\\s*['\"](\\d{6,20})['\"]",
    foundNote: 'The Meta Pixel base code is present, with the pixel ID shown as evidence.',
    missingNote: 'No Meta Pixel found in the public code read. On Shopify it may live in the Facebook app’s pixel sandbox, which public code cannot see.',
    fixNote: 'Install the pixel via GTM or the platform app, then verify PageView and ecommerce events in Events Manager’s Test Events.',
  },
  {
    id: 'google-ads',
    label: 'Google Ads tag',
    kind: 'platform',
    core: true,
    patterns: ['AW-\\d{6,}', 'googleadservices\\.com'],
    idPattern: '(AW-\\d{6,})',
    foundNote: 'A Google Ads account ID is present in public code or the published container.',
    missingNote: 'No Google Ads tag found in the public code read. Conversions may be imported from GA4 instead — a legitimate setup this check cannot see.',
    fixNote: 'Either tag conversions directly or import GA4 conversions deliberately — and confirm which one is primary, to avoid double counting.',
  },
  {
    id: 'tiktok',
    label: 'TikTok Pixel',
    kind: 'platform',
    core: true,
    patterns: ['analytics\\.tiktok\\.com', 'ttq\\.load'],
    idPattern: "ttq\\.load\\(\\s*['\"]([A-Z0-9]{10,})['\"]",
    foundNote: 'The TikTok pixel base code is present, with the pixel ID shown as evidence.',
    missingNote: 'No TikTok pixel found in the public code read.',
    fixNote: 'Install the TikTok pixel via GTM or the Shopify app and verify events in TikTok’s Test Events.',
  },
  {
    id: 'pinterest',
    label: 'Pinterest Tag',
    kind: 'platform',
    core: true,
    patterns: ['s\\.pinimg\\.com/ct/core\\.js', 'pintrk\\('],
    idPattern: "pintrk\\(\\s*['\"]load['\"]\\s*,\\s*['\"](\\d{6,20})['\"]",
    foundNote: 'The Pinterest tag base code is present.',
    missingNote: 'No Pinterest tag found in the public code read.',
    fixNote: 'Install the Pinterest tag and verify PageVisit and Checkout in Pinterest’s Tag Helper / event history.',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn Insight Tag',
    kind: 'platform',
    core: false,
    patterns: ['px\\.ads\\.linkedin\\.com', '_linkedin_partner_id'],
    foundNote: 'The LinkedIn Insight Tag is present in public code.',
    missingNote: 'No LinkedIn Insight Tag found in the public code read.',
    fixNote: 'Only needed if you advertise on LinkedIn; install via GTM and verify in Campaign Manager.',
  },
  {
    id: 'uet',
    label: 'Microsoft Ads (UET)',
    kind: 'platform',
    core: false,
    patterns: ['bat\\.bing\\.com'],
    foundNote: 'The Microsoft UET tag is present in public code.',
    missingNote: 'No UET tag found in the public code read.',
    fixNote: 'Only needed if you advertise on Microsoft Ads; the tag is also the base for UET consent mode and Clarity.',
  },
  {
    id: 'x',
    label: 'X (Twitter) Pixel',
    kind: 'platform',
    core: false,
    patterns: ['static\\.ads-twitter\\.com'],
    foundNote: 'The X pixel base code is present in public code.',
    missingNote: 'No X pixel found in the public code read.',
    fixNote: 'Only needed if you advertise on X; install via GTM and verify in X’s Pixel Helper.',
  },
  {
    id: 'consent-banner',
    label: 'Consent banner (CMP)',
    kind: 'consent',
    core: false,
    patterns: ['cookiebot\\.com', 'cdn\\.cookielaw\\.org', 'app\\.cookieyes\\.com', 'complianz', 'termly\\.io'],
    foundNote: 'A known consent-management platform’s script is present (Cookiebot, OneTrust, CookieYes, Complianz or Termly).',
    missingNote: 'No known CMP script found in the public code read. A custom or app-provided banner would not match these signatures.',
    fixNote: 'A CMP that actually blocks tags before consent — and sends Consent Mode signals — is the part that matters, not the banner’s looks.',
  },
];

/** The four Consent Mode v2 keys, checked in container + page code. */
export const CONSENT_MODE_KEYS = ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization'] as const;

export const CHECKER_HONEST_COPY =
  'This free Lite check scans your homepage’s publicly visible code and published GTM container for tracking signatures. It shows which pixels and tags are installed and configured, and whether we can see signs of server-side tracking and Consent Mode v2. It cannot see events that only fire at checkout or purchase, whether tags actually fired for a real visitor, or whether Meta or TikTok received and deduplicated your server events — that requires a full audit with account access and a test purchase. Treat “not found” as “not found in public homepage code”, not “not installed”.';

/* ------------------------------------------------------------------ */
/* Consent Mode v2 checker & generator (Phase 4)                       */
/* ------------------------------------------------------------------ */

export interface ConsentKeySpec {
  key: string;
  label: string;
  why: string;
}

/** The four signals Consent Mode v2 added/required — since March 2024,
 *  EEA advertisers need all four for ads personalisation and remarketing
 *  features to keep working. */
export const CONSENT_V2_KEYS: ConsentKeySpec[] = [
  { key: 'ad_storage', label: 'Ad storage', why: 'Controls advertising cookies — remarketing lists and ad measurement depend on it.' },
  { key: 'analytics_storage', label: 'Analytics storage', why: 'Controls analytics cookies — GA4 falls back to modelled, cookieless data when denied.' },
  { key: 'ad_user_data', label: 'Ad user data', why: 'Tells Google whether user data may be sent for advertising purposes. New in v2 — the one most snippets miss.' },
  { key: 'ad_personalization', label: 'Ad personalization', why: 'Tells Google whether the data may drive personalised ads and remarketing. New in v2.' },
];

/** Optional, older storage keys — legal to set, never required by v2. */
export const CONSENT_OPTIONAL_KEYS: ConsentKeySpec[] = [
  { key: 'functionality_storage', label: 'Functionality storage', why: 'Site functionality such as language or region preferences.' },
  { key: 'personalization_storage', label: 'Personalization storage', why: 'Content personalisation such as product recommendations.' },
  { key: 'security_storage', label: 'Security storage', why: 'Security features such as authentication — usually always granted.' },
];

/** EEA country codes + the UK — the regions a v2 default normally scopes to. */
export const EEA_REGION_CODES = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO', 'GB',
];

export const CONSENT_SPEC_SOURCE =
  'Checked against Google\'s Consent Mode v2 specification and setup guide (support.google.com), November 2026.';

/* ------------------------------------------------------------------ */
/* Server-side GTM cost estimator (Phase 4)                            */
/* ------------------------------------------------------------------ */

export interface StapePlan {
  name: string;
  /** Monthly incoming-request allowance. */
  requests: number;
  /** USD per month, billed monthly. */
  monthly: number;
  /** USD per month, billed annually. */
  annual: number;
}

/** Stape's published plans. A "request" is every incoming hit to the
 *  container — including the gtm.js / gtag.js script loads — and one
 *  incoming hit that fans out to GA4 + Meta + TikTok inside the
 *  container still counts as ONE request. */
export const STAPE_PLANS: StapePlan[] = [
  { name: 'Free', requests: 10_000, monthly: 0, annual: 0 },
  { name: 'Pro', requests: 500_000, monthly: 20, annual: 17 },
  { name: 'Business', requests: 5_000_000, monthly: 100, annual: 83 },
  { name: 'Enterprise', requests: 20_000_000, monthly: 200, annual: 167 },
];

/** Google Cloud Run, self-hosted: Google's own cost guidance puts one
 *  tagging server at about $45/month, and recommends at least two for
 *  production (plus a preview server) — about $135/month all-in. The
 *  cost is mostly fixed (always-on servers), not per-request. */
export const CLOUD_RUN_USD = { perServer: 45, testTotal: 45, productionTotal: 135 };

/** Working assumption for the sessions mode — script loads plus the
 *  events of a typical visit. Adjustable in the tool. */
export const DEFAULT_REQUESTS_PER_SESSION = 8;

export const SGTM_PRICING_SOURCE =
  'Stape plan prices from Stape\'s own pricing page; Cloud Run figures from Google\'s server-side tagging cost guidance. Checked November 2026 — hosting prices change, so treat these as planning figures, not quotes.';

/* ------------------------------------------------------------------ */
/* Signal leakage estimator                                            */
/* ------------------------------------------------------------------ */

/**
 * The model, printed on the page and deliberately simple:
 *
 *   reported revenue  = monthly ad spend × reported ROAS
 *   true revenue      = reported revenue ÷ (1 − loss rate)
 *   leakage           = true revenue − reported revenue
 *
 * The reported figure is treated as the CAPTURED share of reality: if a
 * platform reports 70% of the conversions that happened, reality is the
 * reported number divided by 0.70. The loss rate is the share of
 * conversions browser pixels typically miss to Safari/Firefox tracking
 * prevention (ITP/ETP), iOS privacy rules and ad blockers. The 25–35%
 * band below is an industry estimate range — the model's own declared
 * assumption, shown on the page — NOT a measurement of any visitor's
 * store. The published per-platform ranges (PUBLISHED_LOSS_RANGES)
 * are cited alongside it on the page, so the two loss tools tell one
 * story. The visitor picks where in the band their audience likely sits;
 * the band edges (25% / 35%) frame every result. An audit measures the
 * real number; this tool models it.
 */
export const LEAKAGE_BAND = { low: 0.25, high: 0.35 } as const;

export interface LeakageRatePreset {
  id: string;
  label: string;
  rate: number; // 0–1
  note: string;
}

export const LEAKAGE_RATE_PRESETS: LeakageRatePreset[] = [
  {
    id: 'conservative',
    label: 'Conservative — 25%',
    rate: 0.25,
    note: 'The gentle end of the range: a desktop- and Android-heavy audience, where browser pixels survive best.',
  },
  {
    id: 'typical',
    label: 'Typical — 30%',
    rate: 0.3,
    note: 'The middle of the range most mixed ecommerce traffic lands in — a blend of Safari, iOS and blocked sessions.',
  },
  {
    id: 'heavy-ios',
    label: 'Heavy iOS audience — 35%',
    rate: 0.35,
    note: 'The heavy end: an iPhone-first audience on Safari and in-app browsers, where pixel loss runs highest.',
  },
];

export const LEAKAGE_HONEST_COPY =
  'This estimator models signal loss with one declared assumption: browser pixels typically miss 25–35% of conversions to ITP, iOS privacy rules and ad blockers — an industry estimate range, not a measurement of your store. The maths treats your reported revenue as the captured share of reality (at a 30% loss, reported ÷ 0.70 = reality). Your real loss depends on your audience’s browsers, devices and consent rates; an audit measures it on your own accounts instead of modelling it. ' +
  PUBLISHED_LOSS_RANGES;

/* ------------------------------------------------------------------ */
/* Pixel Auditor (Chrome extension)                                    */
/* ------------------------------------------------------------------ */

/**
 * The extension's signature library, mirrored for the front-door page.
 * Source of truth is the extension's signatures.js — 33 signatures,
 * counted from that file on 2026-12-02 (Ad platform 14, Analytics 7,
 * Tag manager 1, Experience & CRM 5, Consent 3, Chat 3). If the
 * extension learns a new signature, update this table in the same
 * change or the page will understate the coverage. Google Tag Manager
 * containers are detected separately in the extension (its
 * infrastructure row, not a signature), and are listed here under Tag
 * managers with that distinction printed.
 */
export const PIXEL_AUDITOR_SIGNATURE_COUNT = 33;

export interface AuditorCoverageEntry {
  name: string;
  /** The page-side handle a human recognises (fbq, ttq…). */
  identifier: string;
}

export interface AuditorCoverageGroup {
  category: string;
  /** Signature count from signatures.js (GTM containers excluded). */
  signatureCount: number;
  entries: AuditorCoverageEntry[];
}

export const PIXEL_AUDITOR_COVERAGE: AuditorCoverageGroup[] = [
  {
    category: 'Ad platforms',
    signatureCount: 14,
    entries: [
      { name: 'Meta', identifier: 'fbq' },
      { name: 'Google Ads & GA4', identifier: 'gtag' },
      { name: 'TikTok', identifier: 'ttq' },
      { name: 'Pinterest', identifier: 'pintrk' },
      { name: 'Snapchat', identifier: 'snaptr' },
      { name: 'Reddit', identifier: 'rdt' },
      { name: 'Bing UET', identifier: 'uetq' },
      { name: 'X (Twitter)', identifier: 'twq' },
      { name: 'LinkedIn Insight', identifier: 'lintrk' },
      { name: 'Quora Pixel', identifier: 'qp' },
      { name: 'Taboola', identifier: '_tfa' },
      { name: 'Outbrain', identifier: 'obApi' },
      { name: 'Criteo', identifier: 'criteo_q' },
      { name: 'Amazon Ads', identifier: 'amazon-adsystem' },
    ],
  },
  {
    category: 'Analytics',
    signatureCount: 7,
    entries: [
      { name: 'Segment', identifier: 'analytics' },
      { name: 'Adobe Analytics / Launch', identifier: '_satellite' },
      { name: 'Matomo', identifier: '_paq' },
      { name: 'Plausible', identifier: 'plausible' },
      { name: 'Mixpanel', identifier: 'mixpanel' },
      { name: 'Amplitude', identifier: 'amplitude' },
      { name: 'Heap', identifier: 'heap' },
    ],
  },
  {
    category: 'Tag managers',
    signatureCount: 1,
    entries: [
      { name: 'Google Tag Manager', identifier: 'GTM- containers' },
      { name: 'Tealium', identifier: 'utag' },
    ],
  },
  {
    category: 'Experience & CRM',
    signatureCount: 5,
    entries: [
      { name: 'Klaviyo', identifier: '_learnq' },
      { name: 'Microsoft Clarity', identifier: 'clarity' },
      { name: 'Hotjar', identifier: 'hj' },
      { name: 'FullStory', identifier: 'FS' },
      { name: 'HubSpot', identifier: '_hsq' },
    ],
  },
  {
    category: 'Consent',
    signatureCount: 3,
    entries: [
      { name: 'OneTrust', identifier: 'OneTrust' },
      { name: 'Cookiebot', identifier: 'Cookiebot' },
      { name: 'Usercentrics', identifier: 'UC_UI' },
    ],
  },
  {
    category: 'Chat',
    signatureCount: 3,
    entries: [
      { name: 'Tawk.to', identifier: 'Tawk_API' },
      { name: 'Intercom', identifier: 'Intercom' },
      { name: 'Crisp', identifier: '$crisp' },
    ],
  },
];

/** The label that must sit on the quick source scan, verbatim — it is
 *  what keeps a source read from ever being mistaken for a full audit. */
export const SOURCE_SCAN_LABEL =
  'Quick source scan — reads the page’s code as served. Tags injected at runtime (for example by GTM) and the events a page fires are only visible to the full audit in your browser.';

export const PIXEL_AUDITOR_HONEST_COPY =
  'The Pixel Auditor sees browser-side pixels only — the tags a page loads in your browser, the IDs they carry and the events they fire while you watch. The server-side half, Conversions API, cannot be seen from any browser: server events travel server-to-server, invisible from outside. That half is verified inside each platform’s own test tools, with account access and a test purchase — which is what the studio’s Deep Test does. The auditor says this on its own face, and this page says it too.';

export const PIXEL_AUDITOR_EVENTS = [
  'PageView',
  'ViewContent',
  'AddToCart',
  'InitiateCheckout',
  'AddPaymentInfo',
  'Purchase',
  'Lead',
  'CompleteRegistration',
  'Search',
] as const;
