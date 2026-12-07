import type { FaqItem } from '../components/FaqList';
import { VERIFICATION_GUARANTEE } from './services';
import type { SeoKey } from './content';

/**
 * Platform service pages — one named page per platform the studio
 * wires (AI Recommendation System, 2026-12-03).
 *
 * These pages are NOT new service lines: the services book is
 * console-managed and its save path drops code-only lines, so a fake
 * per-platform line would vanish. Each platform's setup is honestly
 * delivered under a published line (named in `lineId`), the page says
 * so, renders that line's real packages, and invents no platform
 * price. The pages exist so a buyer (or an AI assistant) looking for
 * one platform's tracking specifically can find, understand and cite
 * the service.
 *
 * Content discipline: problems and delivered items are grounded only
 * in the platform's published case note (where one exists), the
 * ChannelCoverage copy, and the services book. A platform with no case
 * note (Reddit) claims no past job and carries no proof strip.
 */

export interface ProofSegmentLink {
  slug: string;
  text: string;
}

export type ProofSegment = string | ProofSegmentLink;

export interface PlatformPageData {
  /** Short id, also the route's last segment minus '-tracking'. */
  id: string;
  /** Key used for the JSON-LD block ids (`<schemaKey>-service-schema`). */
  schemaKey: string;
  seoKey: SeoKey;
  /** Route, e.g. '/services/meta-tracking'. */
  route: string;
  /** Breadcrumb eyebrow, e.g. 'services / capi / meta'. */
  eyebrow: string;
  /** Service name as clients buy it — the H1. */
  name: string;
  serviceType: string;
  /** One-line schema description. */
  schemaDescription: string;
  /** Short platform name for sentences, e.g. 'Pinterest'. */
  shortName: string;
  /** Mono identifier chip, e.g. 'fbq · Conversions API'. */
  idsChip: string;
  lead: string;
  intro: string;
  problemsHeading: string;
  problems: { title: string; body: string }[];
  delivered: string[];
  /** The published book line this platform is delivered under. */
  lineId: 'capi' | 'analytics';
  /** Optional extra sentence in the packages section naming the other
   * line where part of the scope honestly lives. */
  lineNote?: string;
  /** Proof gallery source notes (runtime, via ProofStrip). Absent =
   * no proof strip — never borrow another platform's proof. */
  proofSlugs?: string[];
  proofMax?: number;
  /** The paragraph under the proof strip, as text/link segments. */
  proofNote?: ProofSegment[];
  faqs: FaqItem[];
}

const ACCESS_FAQ = (account: string): FaqItem => ({
  q: 'What do you need from me to start?',
  a: `Access to your ${account} and your GTM containers (via the encrypted vault — never by email), plus the store or funnel the events belong to. Scoping happens in writing, so every figure and promise stays on the record.`,
});

export const PLATFORM_PAGES: PlatformPageData[] = [
  {
    id: 'pinterest',
    schemaKey: 'pinterest',
    seoKey: 'servicePinterest',
    route: '/services/pinterest-tracking',
    eyebrow: 'services / analytics / pinterest',
    name: 'Pinterest Tag & Conversions API Setup',
    serviceType: 'Pinterest Tag and Conversions API setup',
    schemaDescription:
      'Pinterest tag installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Pinterest’s own test tools. Delivered under the Analytics & Pixel Setup packages.',
    shortName: 'Pinterest',
    idsChip: 'pintrk · Conversions API',
    lead: 'Pinterest, measured on both sides — the browser tag and the server API behind it, deduplicated on one event_id, and proven in Pinterest’s own test tools before anything goes live.',
    intro:
      'This is a done-for-you setup service, delivered by the architect who built the documented Pinterest CAPI engagement for a Kajabi course business — not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a browser-only Pinterest setup loses',
    problems: [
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
    ],
    delivered: [
      'Pinterest tag (pintrk) installed and verified — through GTM, in your own container',
      'Server-side Pinterest Conversions API, built in matched web and server GTM containers',
      'One shared event_id on every browser/server pair, so Pinterest deduplicates instead of double-counting',
      'The full funnel wired: page views, sign-ups and checkouts, each carrying its identifiers',
      'Every event held in test mode and verified in Pinterest’s own test tools before anything publishes',
      'Handover: both containers, the event map, and the recorded verification checks',
    ],
    lineId: 'analytics',
    proofSlugs: ['pinterest-capi-kajabi-deduplication'],
    proofMax: 3,
    proofNote: [
      'From the documented engagement: ',
      {
        slug: 'pinterest-capi-kajabi-deduplication',
        text: 'Every checkout, counted once: Pinterest CAPI for a Kajabi course business',
      },
      ' — delivered with both containers verified event by event, and the client rated the delivered work 4.7 out of 5.',
    ],
    faqs: [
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
      ACCESS_FAQ('Pinterest advertiser account'),
    ],
  },
  {
    id: 'meta',
    schemaKey: 'meta',
    seoKey: 'serviceMeta',
    route: '/services/meta-tracking',
    eyebrow: 'services / capi / meta',
    name: 'Meta Pixel & Conversions API Setup',
    serviceType: 'Meta Pixel and Conversions API setup',
    schemaDescription:
      'Meta Pixel installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Meta Events Manager. Delivered under the Server-Side Tracking & CAPI Setup packages.',
    shortName: 'Meta',
    idsChip: 'fbq · Conversions API',
    lead: 'Meta, measured on both sides — the browser pixel and the server API behind it, deduplicated on one event_id, and proven in Events Manager before anything goes live.',
    intro:
      'This is a done-for-you setup service, delivered by the architect who rebuilt the documented Meta CAPI engagement for a furniture retailer selling online from Uruguay — not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a half-wired Meta setup loses',
    problems: [
      {
        title: 'The server tag sits on the wrong trigger',
        body: 'In the documented repair behind this page, the pixel fired and the dashboard looked alive — but the server-side Conversions API tag was attached to a trigger that key funnel events never hit, so server events for those steps never reached Meta at all.',
      },
      {
        title: 'Match quality pays for thin data',
        body: 'Event Match Quality on the events that did arrive sat at 4.4 out of 10 — Meta grading the server data as weak, because click IDs and customer identifiers were not being forwarded with the events that carried them.',
      },
      {
        title: 'Checkout and purchase have no server backup',
        body: 'With the server half contributing almost nothing, checkout and purchase were browser-only events — exposed to exactly the iOS and ad-blocker losses that server-side events exist to cover.',
      },
      {
        title: 'The naive fix double-counts',
        body: 'Bolt server events onto a live pixel without pairing them on the same event_id and every purchase arrives twice. Meta then optimises on doubled data — worse than incomplete data, because it looks healthy.',
      },
    ],
    delivered: [
      'Meta Pixel (fbq) installed and verified through GTM, in your own container',
      'Server-side Conversions API in your server GTM container, on the correct trigger for every funnel event',
      'Browser and server events paired on the same event_id, so Meta deduplicates instead of double-counting',
      'Click IDs (fbc/fbp) and customer identifiers forwarded from the web container, with the full advanced-matching set sent wherever the shopper’s identity exists',
      'Event Match Quality measured on live traffic and tuned toward 9.0+ on Server-Side Tracking & CAPI Setup work — unlimited tuning rounds at no extra charge',
      'Test event logs and a QA verification pass before anything is called done, with both containers handed over',
    ],
    lineId: 'capi',
    lineNote:
      'Only need the browser side — Meta Pixel and GA4 wired cleanly through GTM, without the server build? That is Pixel Foundation under Analytics & Pixel Setup, at $590.',
    proofSlugs: ['meta-capi-events-manager-proof'],
    proofMax: 2,
    proofNote: [
      'From the documented repair: ',
      {
        slug: 'meta-capi-events-manager-proof',
        text: 'The server events that never arrived: a Meta Conversions API repair',
      },
      ' — in Events Manager, PageView and ViewContent now arrive from both browser and server, and their match quality rose from 4.4 to 5.0 out of 10 on live traffic.',
    ],
    faqs: [
      {
        q: 'I already have the Meta Pixel. Why add the Conversions API?',
        a: 'Because the pixel alone only reports what survives the browser — iOS restrictions and ad blockers remove a share of those events before Meta ever sees them. And a pixel can look healthy while the server half contributes nothing: in the documented repair behind this page, the dashboard looked alive while the CAPI tag sat on a trigger key events never hit. The Conversions API gives each event a second, server-side path; with a shared event_id the two paths merge into one conversion.',
      },
      {
        q: 'What is Event Match Quality — and what score will I get?',
        a: 'Event Match Quality is Meta’s 0–10 grade for how well your server events carry the identifiers Meta matches on. In the documented repair it sat at 4.4 and rose to 5.0 on live traffic once click IDs and customer identifiers were forwarded properly. On CAPI work the studio tunes the score toward 9.0+ — the tuning rounds are unlimited and free — and where a store\u2019s own data cannot carry it there, that gap is named in writing. The score is measured on your live traffic, not promised from a screenshot.',
      },
      {
        q: 'Will running both double-count my conversions?',
        a: 'Not if it is built properly — and double-counting is exactly what the test stage exists to catch. Each browser event and its server twin carry the same event_id, which is the key Meta uses to deduplicate the pair. Events are watched landing in Events Manager’s test tools before anything publishes; a purchase that lands twice in testing is a warning, not a result, and it gets fixed before anything goes live.',
      },
      {
        q: 'How much does Meta setup cost?',
        a: 'There is no separate Meta price, and we are not inventing one here. The full pixel + Conversions API build is delivered under our published Server-Side Tracking & CAPI Setup packages — Single-Platform CAPI Setup at $2,400, Omnichannel CAPI Setup at $5,800, Enterprise Tracking Build at $12,000. Browser-pixel-only scope sits under Analytics & Pixel Setup, from $590. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For Meta that means, concretely: events are watched in Events Manager’s own test tools — did each event fire on the right trigger, carry its identifiers, and match its browser twin’s event_id exactly — and match quality is then read on live traffic.`,
      },
      ACCESS_FAQ('Meta advertiser account and dataset'),
    ],
  },
  {
    id: 'tiktok',
    schemaKey: 'tiktok',
    seoKey: 'serviceTiktok',
    route: '/services/tiktok-tracking',
    eyebrow: 'services / capi / tiktok',
    name: 'TikTok Pixel & Events API Setup',
    serviceType: 'TikTok Pixel and Events API setup',
    schemaDescription:
      'TikTok pixel installation plus server-side Events API — the Purchase event fired from the completed order, deduplicated and verified in TikTok’s own test tools. Delivered under the Server-Side Tracking & CAPI Setup packages.',
    shortName: 'TikTok',
    idsChip: 'ttq · Events API',
    lead: 'TikTok, measured on both sides — the browser pixel and the Events API behind it, so a purchase is recorded when a payment completes, not when a page happens to load.',
    intro:
      'This is a done-for-you setup service, delivered by the architect who repaired the documented TikTok engagement for an online academy selling courses through its own WooCommerce store — not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a page-dependent TikTok setup loses',
    problems: [
      {
        title: 'The Purchase event depends on a page load',
        body: 'In the documented repair behind this page, the Purchase event was wired to the order-confirmation page — a page customers never actually reach after paying, between payment gateways returning buyers to different screens and redirects that drop the page entirely.',
      },
      {
        title: 'Three days of orders, zero purchases',
        body: 'The pixel was installed correctly, orders came in every day — and over three days of live orders, TikTok recorded not one Purchase. The campaigns were optimising against data that said nothing had ever sold.',
      },
      {
        title: 'The event that matters most was browser-only',
        body: 'A browser event fires only if a specific page loads in a specific browser. Blocked scripts, dropped tags and abandoned confirmation pages each delete a sale TikTok never hears about — the exact gap the server-side Events API exists to close.',
      },
      {
        title: 'The naive fix double-counts',
        body: 'Bolt server events onto a live pixel without pairing them on one event_id and every purchase arrives twice. TikTok then optimises on doubled data — worse than incomplete data, because it looks healthy.',
      },
    ],
    delivered: [
      'TikTok pixel (ttq) installed and verified through GTM, in your own container',
      'Server-side TikTok Events API, so the Purchase event fires from the completed order itself — not from a confirmation page loading',
      'Purchase events carrying the order’s real value and identifiers',
      'Browser and server events paired on one event_id, so TikTok deduplicates instead of double-counting',
      'Every event proven in TikTok’s own test tools before anything is called done',
      'Handover: the containers, the event map, and the recorded verification checks',
    ],
    lineId: 'capi',
    proofSlugs: ['tiktok-purchase-that-never-fired'],
    proofMax: 3,
    proofNote: [
      'From the documented repair: ',
      {
        slug: 'tiktok-purchase-that-never-fired',
        text: 'The Purchase event that never fired: a TikTok Events API repair',
      },
      ' — Purchase events began landing in TikTok from real orders, proven in the platform’s own event data, so the campaigns could finally optimise against actual sales.',
    ],
    faqs: [
      {
        q: 'My TikTok pixel is installed. Why are Purchases missing?',
        a: 'The most common cause we find is the one in the documented repair: the Purchase event is wired to the order-confirmation page, and customers never actually reach that page — payment gateways return buyers to different screens, redirects intervene, and many buyers simply never land on it. An event that depends on a specific page loading is an event designed to go missing. The fix is to fire Purchase from the completed order itself, server-side.',
      },
      {
        q: 'What does the Events API change?',
        a: 'It gives the conversion a second path that does not depend on the browser at all. In the documented repair, the Purchase event moved off the confirmation page and fired from the completed order through the TikTok Events API, with the order’s real value and identifiers attached — so a purchase is recorded when a payment completes, not when a page happens to load.',
      },
      {
        q: 'Will running both double-count my conversions?',
        a: 'Not if it is built properly. Each browser event and its server twin carry the same event_id, which is the key TikTok uses to deduplicate the pair. Events are proven in TikTok’s own test tools before anything is called done; a purchase that lands twice in testing is a warning, not a result, and it gets fixed first.',
      },
      {
        q: 'How much does TikTok setup cost?',
        a: 'There is no separate TikTok price, and we are not inventing one here. TikTok pixel + Events API work is delivered under our published Server-Side Tracking & CAPI Setup packages — Single-Platform CAPI Setup at $2,400, Omnichannel CAPI Setup at $5,800, Enterprise Tracking Build at $12,000. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For TikTok that means, concretely: events are watched in TikTok’s own test tools first, and the Purchase event is then proven against real completed orders — the standard the documented repair was held to.`,
      },
      {
        q: 'My store is not a WooCommerce academy. Does this still apply?',
        a: 'Yes. The documented engagement happened to be a WooCommerce course store; the method — pixel plus server-side Events API, deduplicated — is platform-agnostic. The studio works with Shopify, WooCommerce, Wix, Squarespace, ClickFunnels, GoHighLevel and custom headless builds — if GTM can run on it, the same setup applies.',
      },
      ACCESS_FAQ('TikTok advertiser account'),
    ],
  },
  {
    id: 'snapchat',
    schemaKey: 'snapchat',
    seoKey: 'serviceSnapchat',
    route: '/services/snapchat-tracking',
    eyebrow: 'services / capi / snapchat',
    name: 'Snapchat Pixel & Conversions API Setup',
    serviceType: 'Snapchat Pixel and Conversions API setup',
    schemaDescription:
      'Snap Pixel installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Snapchat’s own test tools. Delivered under the Server-Side Tracking & CAPI Setup packages.',
    shortName: 'Snapchat',
    idsChip: 'snaptr · Conversions API',
    lead: 'Snapchat, measured on both sides — the Snap Pixel and the server-side Conversions API behind it, deduplicated on one event_id, and proven in Snapchat’s own test tools before anything goes live.',
    intro:
      'This is a done-for-you setup service. The studio’s Snapchat pixel work is documented in its own case note — an installation verified event by event in Snapchat’s Test Events — and the server-side half is wired under the same verification discipline as its documented Meta, TikTok and Pinterest work. Not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a browser-only Snapchat setup loses',
    problems: [
      {
        title: 'The browser pixel alone flies half-blind',
        body: 'A Snap Pixel on its own is a browser event — and iOS restrictions and ad blockers quietly thin browser events out. Snapchat receives only what survives that thinning, and optimises on it.',
      },
      {
        title: 'No server half at all',
        body: 'Without the Conversions API there is no second path for a conversion to travel. Every blocked or dropped tag is a sale Snapchat never hears about — the exact gap server-side events exist to close.',
      },
      {
        title: 'The naive fix double-counts',
        body: 'Bolt server events onto a live pixel without a shared event_id and every purchase arrives twice. Snapchat then optimises on doubled data — worse than incomplete data, because it looks healthy.',
      },
      {
        title: 'Thin events teach the wrong lesson',
        body: 'Snapchat matches your funnel events against your campaigns. Events that arrive thin, late or duplicated teach the optimisation the wrong lesson — and the reports still look plausible while it happens.',
      },
    ],
    delivered: [
      'Snap Pixel (snaptr) installed and verified through GTM, in your own container',
      'Server-side Snapchat Conversions API, built in your server GTM container',
      'One shared event_id on every browser/server pair, so Snapchat deduplicates instead of double-counting',
      'The full funnel wired — page views, sign-ups and purchases, each carrying its identifiers',
      'Every event verified in Snapchat’s own test tools before anything is called done',
      'Handover: the containers, the event map, and the recorded verification checks',
    ],
    lineId: 'capi',
    proofSlugs: ['snapchat-pixel-test-events-proof'],
    proofMax: 3,
    proofNote: [
      'From the published note: ',
      {
        slug: 'snapchat-pixel-test-events-proof',
        text: 'Received and marked valid: a Snapchat Pixel installation, proven in Test Events',
      },
      ' — in Snapchat’s own Test Events, Purchase, Page View and Add Cart arrived via the Snap Pixel and were marked Valid, with the Pixel Helper confirming the same events firing on the live store.',
    ],
    faqs: [
      {
        q: 'I already have the Snap Pixel. Why add the Conversions API?',
        a: 'Because the pixel alone only reports what survives the browser. iOS restrictions and ad blockers remove a share of those events before Snapchat ever sees them, and there is no way to know which share on any given day. The Conversions API gives each event a second, server-side path. With a shared event_id the two paths merge into one conversion.',
      },
      {
        q: 'Will running both double-count my conversions?',
        a: 'Not if it is built properly — and double-counting is exactly what the test stage exists to catch. Each browser event and its server twin carry the same event_id, which is the key Snapchat uses to deduplicate the pair. Every event is watched landing in Snapchat’s own test tools before anything publishes; a purchase that lands twice in testing is a warning, not a result, and it gets fixed first.',
      },
      {
        q: 'How much does Snapchat setup cost?',
        a: 'There is no separate Snapchat price, and we are not inventing one here. Snapchat pixel + Conversions API work is delivered under our published Server-Side Tracking & CAPI Setup packages — Single-Platform CAPI Setup at $2,400, Omnichannel CAPI Setup at $5,800, Enterprise Tracking Build at $12,000. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For Snapchat that means, concretely: events are watched inside Snapchat’s own test tools — did each event fire on the right trigger, carry its identifiers, and match its browser twin’s event_id exactly — before anything is called done.`,
      },
      {
        q: 'Can I see a documented Snapchat engagement?',
        a: 'Yes — a Snapchat Pixel installation is documented in the studio’s case notes: the pixel was installed on a Shopify store and verified in Snapchat’s own Test Events, where Purchase, Page View and Add Cart all arrived via the Snap Pixel and were marked Valid, with the Pixel Helper confirming the same events on the live store. That note documents the pixel half; the server-side Conversions API half is held to the same test-first standard and the same Verification Guarantee.',
      },
      ACCESS_FAQ('Snapchat advertiser account'),
    ],
  },
  {
    id: 'google',
    schemaKey: 'google',
    seoKey: 'serviceGoogle',
    route: '/services/google-tracking',
    eyebrow: 'services / analytics / google',
    name: 'Google Ads & GA4 Tracking Setup',
    serviceType: 'Google Ads and GA4 tracking setup',
    schemaDescription:
      'GA4 and Google Ads conversion tracking through GTM — Enhanced Conversions, Consent Mode v2, and totals reconciled against real orders. Delivered under the Analytics & Pixel Setup packages.',
    shortName: 'Google',
    idsChip: 'gtag · Enhanced Conversions',
    lead: 'Google, measured against the ground truth — GA4 and Google Ads wired through GTM, Enhanced Conversions sending what the browser cannot, and the totals reconciled against your real orders.',
    intro:
      'This is a done-for-you setup service, delivered by the architect behind the studio’s published GA4 reconciliation note and its documented Merchant Center recovery — not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a drifting Google setup loses',
    problems: [
      {
        title: 'GA4 and Google Ads never agree — and nobody knows which part is broken',
        body: 'Some of the gap is by design: the two systems count different things, by different rules, over different windows. The rest is data loss. The design gap wobbles around a stable ratio; a gap that suddenly widens is broken tracking — and only reconciling against real orders separates the two.',
      },
      {
        title: 'Consent mode, wired wrong, quietly deletes data',
        body: 'Consent Mode decides what Google may measure after a visitor answers the banner. A banner that defaults wrong or fires in the wrong order loses events before they are ever sent — and the dashboards blame the campaigns instead.',
      },
      {
        title: 'Enhanced Conversions never switched on — or sending thin data',
        body: 'Without Enhanced Conversions, Google Ads grades your conversions without the hashed customer identifiers that let it match them to signed-in users. The conversions still show; they just work less hard than they should.',
      },
      {
        title: 'Merchant Center reads a different store than shoppers see',
        body: 'In the documented recovery behind this page, the store’s product data disagreed with its landing pages — and Google suspended the account for “misrepresentation”, with Shopping ads and free listings dead, and no clue which trust check had failed.',
      },
    ],
    delivered: [
      'GA4 (gtag) installed and verified through GTM, in your own container, with standard events mapped to your funnel',
      'Google Ads conversion tracking wired alongside GA4, with the counting rules set deliberately — not left at defaults',
      'Enhanced Conversions sending SHA-256 hashed customer identifiers with each conversion',
      'Consent Mode v2 wiring (ad_storage / ad_user_data), so the banner’s answer is honoured and modelled data has something to stand on',
      'Conversion totals reconciled against your real orders, splitting the by-design gap from the data-loss gap',
      'Merchant Center product data checked against your landing pages — titles, prices, availability and identifiers agreeing',
    ],
    lineId: 'analytics',
    lineNote:
      'Need the server side at full strength — a GA4 Measurement Protocol validation setup and Enhanced Conversions inside a server container? That is the Omnichannel CAPI Setup under Server-Side Tracking & CAPI Setup, from $2,400.',
    proofSlugs: ['ga4-google-ads-conversions-dont-match', 'gmc-misrepresentation-recovery'],
    proofMax: 3,
    proofNote: [
      'From the published notes: ',
      {
        slug: 'ga4-google-ads-conversions-dont-match',
        text: 'Why GA4 and Google Ads conversions don’t match',
      },
      ' — and ',
      {
        slug: 'gmc-misrepresentation-recovery',
        text: 'Suspended for “misrepresentation”: a Google Merchant Center recovery',
      },
      ', where the suspension was lifted on review and the store’s products were approved to show on Google again.',
    ],
    faqs: [
      {
        q: 'Why don’t my GA4 and Google Ads numbers match?',
        a: 'They were never counting the same thing. GA4 reports conversions against the date they happened, with its own attribution model; Google Ads reports against the date of the click, inside your configured window, and favours its own ads. That design gap is permanent and stable. The recoverable part is data loss — events that never arrive — and it behaves differently: it steps and widens. Your orders are the ground truth that tells you which part of the gap is yours to fix; the published note behind this page walks the split in full.',
      },
      {
        q: 'What are Enhanced Conversions?',
        a: 'A way for Google Ads to match conversions it would otherwise lose. Alongside each conversion, your setup sends customer identifiers — email, phone — hashed with SHA-256 before they leave your container, so Google can match the conversion to a signed-in user without ever receiving the plain data. It is part of the studio’s server-side packages and is wired here wherever your funnel collects those identifiers.',
      },
      {
        q: 'Do I need Consent Mode?',
        a: 'If you advertise to visitors in Europe, yes — Consent Mode v2 is how Google’s tags respect the banner’s answer while still modelling what it may. The Analytics & Pixel Setup packages include consent-mode implementation, and the studio’s field notes cover how basic versus advanced consent mode changes what Google can measure. Wired wrong, consent mode quietly deletes data; wired right, it is a compliance feature, not a leak.',
      },
      {
        q: 'How much does Google tracking setup cost?',
        a: 'There is no separate Google price, and we are not inventing one here. GA4 + Google Ads setup is delivered under our published Analytics & Pixel Setup packages — Pixel Foundation at $590, Full-Funnel Tracking at $1,490, Measurement Partner at $2,900. Server-side depth (a GA4 Measurement Protocol validation setup inside a server container) sits under Server-Side Tracking & CAPI Setup. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For Google that means, concretely: a QA pass with test traffic through every event, and the conversion totals reconciled against your real orders — the two systems will still differ by design, and you will know exactly which part of the difference that is.`,
      },
      {
        q: 'My Merchant Center is suspended for misrepresentation. Can you help?',
        a: 'That is documented work here. A misrepresentation review is a verification exercise: the reviewer compares what your website says, what your feed says, and what Google’s own data says, and suspends when they disagree. The method is to audit all three the way the reviewer does — business identity and contact details, shipping, returns and payment policies, product data against landing pages — fix first, and only then request the review. In the documented recovery, the suspension was lifted on review and the products were approved to show again.',
      },
      ACCESS_FAQ('Google Ads and GA4 accounts'),
    ],
  },
  {
    id: 'microsoft',
    schemaKey: 'microsoft',
    seoKey: 'serviceMicrosoft',
    route: '/services/microsoft-tracking',
    eyebrow: 'services / analytics / microsoft',
    name: 'Microsoft Ads UET & Conversion Setup',
    serviceType: 'Microsoft Ads UET tag and conversion setup',
    schemaDescription:
      'Microsoft Ads UET tag installation and conversion setup, verified firing clean — plus the documented account-reinstatement appeal method. Delivered under the Analytics & Pixel Setup packages.',
    shortName: 'Microsoft Ads',
    idsChip: 'uetq · UET',
    lead: 'Microsoft Ads, measured from the day the account opens — the UET tag installed and verified firing clean, with conversion goals the campaigns can actually optimise against.',
    intro:
      'This is a done-for-you setup service, delivered by the architect who documented the Microsoft Ads reinstatement behind this page — a suspended account brought back in about one business day, with UET measurement following so the reopened account does not run blind.',
    problemsHeading: 'What an unmeasured Microsoft account loses',
    problems: [
      {
        title: 'A reinstated account that runs blind',
        body: 'In the documented engagement behind this page, the account came back — campaigns able to run again — but an account without conversion tracking is spending without learning. The UET measurement had to follow the reinstatement, or the reopened account would optimise on clicks alone.',
      },
      {
        title: 'The UET tag missing, doubled, or firing on the wrong pages',
        body: 'Microsoft’s measurement stands or falls on one tag. Absent, it records nothing; pasted twice, it double-reports; firing on the wrong pages, it teaches the campaigns that page views are purchases. Each failure is quiet — the spend looks normal while it happens.',
      },
      {
        title: 'Browser-only measurement leaks conversions',
        body: 'The UET tag is a browser event, and every blocked script or dropped tag is a conversion Microsoft never learns about. The campaigns then optimise on whatever partial data survived.',
      },
      {
        title: 'A suspension answered with argument instead of evidence',
        body: 'The documented account was suspended with no actionable explanation, and the support trail led in circles. To the platform, a suspension is a documentation check — reviewers reverse it when the file answers their questions, not when a message is polite or urgent.',
      },
    ],
    delivered: [
      'UET tag (uetq) installed through GTM, in your own container, and verified firing clean',
      'Conversion goals defined for your funnel, each checked against a real action on the site before it is trusted',
      'Where the account itself is suspended, the documented appeal method: an evidence pack built from your business’s own facts — its legal identity, what it advertises and why that complies, and the flagged activity answered point by point',
      'Tag-firing QA across the funnel, so the tag fires once, in the right order, on the pages that matter',
      'Every conversion verified before anything is called done, under the Verification Guarantee',
      'Handover: the tag and goal map, and the recorded verification checks',
    ],
    lineId: 'analytics',
    proofSlugs: ['microsoft-ads-account-reinstated'],
    proofMax: 2,
    proofNote: [
      'From the documented engagement: ',
      {
        slug: 'microsoft-ads-account-reinstated',
        text: 'Suspended on Monday, reinstated in a day: a Microsoft Ads appeal, documented',
      },
      ' — the account was reinstated in about one business day, and the UET tag was verified firing clean after the reinstatement.',
    ],
    faqs: [
      {
        q: 'What is the UET tag, and why does it matter?',
        a: 'UET (Universal Event Tracking) is Microsoft Advertising’s measurement tag — the one tag through which the platform sees your visitors and conversions. Without it, or with it firing wrong, your Bing campaigns optimise on clicks and impressions alone. The documented engagement behind this page makes the point from the other side: even a successfully reinstated account runs blind until its UET measurement is in place and verified.',
      },
      {
        q: 'My Microsoft Ads account is suspended. Can you get it back?',
        a: 'Nobody honest can promise that — platform approvals are the platform’s decision, and the studio’s guarantee covers its measurement work, never an approval. What can be done is the documented method: build the appeal as an evidence pack rather than an argument — the business’s legal identity and how it operates, what it advertises and why that complies with Microsoft’s policies, and the activity that likely triggered the flag addressed point by point, written for your one account with its own facts. In the documented case, the account was reinstated in about one business day, against an honestly-set expectation of several.',
      },
      {
        q: 'How much does Microsoft Ads tracking setup cost?',
        a: 'There is no separate Microsoft price, and we are not inventing one here. UET and conversion setup is delivered under our published Analytics & Pixel Setup packages — Pixel Foundation at $590, Full-Funnel Tracking at $1,490, Measurement Partner at $2,900. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For Microsoft that means, concretely: the UET tag is watched firing on the real funnel and each conversion goal is checked against a real action before it is trusted — the same standard applied after the documented reinstatement.`,
      },
      {
        q: 'I already advertise on Google. Is Microsoft measurement the same setup?',
        a: 'No — and assuming it carries over is how accounts end up unmeasured. Microsoft uses its own tag (UET) and its own conversion goals inside Microsoft Advertising; nothing about a correct Google setup creates them. The studio wires the Microsoft side natively, in your own Microsoft account and your own GTM container.',
      },
      ACCESS_FAQ('Microsoft Advertising account'),
    ],
  },
  {
    id: 'x',
    schemaKey: 'x',
    seoKey: 'serviceX',
    route: '/services/x-tracking',
    eyebrow: 'services / capi / x',
    name: 'X (Twitter) Pixel & Conversions API Setup',
    serviceType: 'X (Twitter) Pixel and Conversions API setup',
    schemaDescription:
      'X pixel installation plus server-side Conversions API on shared event identifiers — each conversion counted once, delivered and verified. Delivered under the Server-Side Tracking & CAPI Setup packages.',
    shortName: 'X',
    idsChip: 'twq · Conversions API',
    lead: 'X, measured on both sides — the browser pixel and the server-side Conversions API behind it, sharing the same event identifiers, so each conversion is counted once.',
    intro:
      'This is a done-for-you setup service, delivered by the architect behind the studio’s documented X engagement — server-side X measurement built back in 2022, before CAPI was fashionable, and rated 5.0 out of 5 by the client.',
    problemsHeading: 'What a pixel-only X setup loses',
    problems: [
      {
        title: 'The pixel is the only signal',
        body: 'In the documented engagement behind this page, an advertiser running paid campaigns on X tracked conversions with the browser pixel alone. It was the only signal the campaigns had.',
      },
      {
        title: 'Every blocked tag is a sale X never learns about',
        body: 'A browser pixel reports only what survives the browser. Every blocked script and dropped tag was a conversion the platform never learned about — silently, with the spend looking normal.',
      },
      {
        title: 'Campaigns optimise on partial data',
        body: 'What survives the thinning is not a fair sample of what sold. The campaigns optimised on partial data — confident reports built on whichever conversions happened to make it through.',
      },
      {
        title: 'The naive fix double-counts',
        body: 'Add server events beside a live pixel without a shared identifier and the two arrive as strangers: the same sale counts twice. The shared identifier is what does the merging work — without it, doubled data; with it, one conversion.',
      },
    ],
    delivered: [
      'X pixel installed and verified across the funnel — checked on each funnel step, not just the home page',
      'Server-side Conversions API events for the same conversions, sent from the server',
      'Browser and server events sharing the same event identifiers, so X merges the pair into one conversion instead of counting it twice',
      'Each server event matched against its browser twin in verification, before anything is called done',
      'The full setup delivered under the same Verification Guarantee as every measurement line',
      'Handover: the containers, the event map, and the recorded verification checks',
    ],
    lineId: 'capi',
    proofSlugs: ['x-twitter-pixel-capi-integration'],
    proofMax: 3,
    proofNote: [
      'From the documented engagement: ',
      {
        slug: 'x-twitter-pixel-capi-integration',
        text: 'X ads with a server-side memory: pixel + Conversions API, deduplicated',
      },
      ' — the setup was delivered and verified, and the client rated the work 5.0 out of 5.',
    ],
    faqs: [
      {
        q: 'I already have the X pixel. Why add the Conversions API?',
        a: 'Because the pixel alone only reports what survives the browser — every blocked or dropped tag is a conversion X never learns about, and the campaigns optimise on partial data. The Conversions API gives each conversion a second, server-side path. Sharing the same event identifiers, the two paths merge into one conversion instead of counting it twice.',
      },
      {
        q: 'How does deduplication work on X?',
        a: 'The browser event and the server event arrive as strangers unless they carry the same identifier. With the same event identifier on both, the platform can see they describe a single conversion and keeps one copy. In the documented engagement, verification followed that logic: the pixel was checked on each funnel step, then each server event was matched against its browser twin.',
      },
      {
        q: 'How long has the studio done X measurement?',
        a: 'The documented engagement dates from 2022 — server-side X events on shared identifiers, delivered and verified, with the client rating the work 5.0 out of 5. It is in the archive because the method has not changed: two paths, one identifier, counted once, proven before it is called done.',
      },
      {
        q: 'How much does X setup cost?',
        a: 'There is no separate X price, and we are not inventing one here. X pixel + Conversions API work is delivered under our published Server-Side Tracking & CAPI Setup packages — Single-Platform CAPI Setup at $2,400, Omnichannel CAPI Setup at $5,800, Enterprise Tracking Build at $12,000. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For X that means, concretely: the pixel is checked on each funnel step, and each server event is matched against its browser twin — the verification routine the documented 2022 engagement was held to.`,
      },
      ACCESS_FAQ('X advertiser account'),
    ],
  },
  {
    id: 'reddit',
    schemaKey: 'reddit',
    seoKey: 'serviceReddit',
    route: '/services/reddit-tracking',
    eyebrow: 'services / capi / reddit',
    name: 'Reddit Pixel & Conversions API Setup',
    serviceType: 'Reddit Pixel and Conversions API setup',
    schemaDescription:
      'Reddit Pixel installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Reddit’s own test tools. Delivered under the Server-Side Tracking & CAPI Setup packages.',
    shortName: 'Reddit',
    idsChip: 'rdt · Conversions API',
    lead: 'Reddit, measured on both sides — the Reddit Pixel and the server-side Conversions API behind it, deduplicated on one event_id, and proven in Reddit’s own test tools before anything goes live.',
    intro:
      'This is a done-for-you setup service. Reddit is one of the channels the studio wires on both sides — browser pixel and server API — under the same verification discipline as its documented Meta, TikTok and Pinterest work. Not a plugin, not a platform subscription, and not a tutorial.',
    problemsHeading: 'What a browser-only Reddit setup loses',
    problems: [
      {
        title: 'The browser pixel alone flies half-blind',
        body: 'A Reddit Pixel on its own is a browser event — and iOS restrictions and ad blockers quietly thin browser events out. Reddit receives only what survives that thinning, and optimises on it.',
      },
      {
        title: 'No server half at all',
        body: 'Without the Conversions API there is no second path for a conversion to travel. Every blocked or dropped tag is a sale Reddit never hears about — the exact gap server-side events exist to close.',
      },
      {
        title: 'The naive fix double-counts',
        body: 'Bolt server events onto a live pixel without a shared event_id and every purchase arrives twice. Reddit then optimises on doubled data — worse than incomplete data, because it looks healthy.',
      },
      {
        title: 'Thin events teach the wrong lesson',
        body: 'Reddit matches your funnel events against your campaigns. Events that arrive thin, late or duplicated teach the optimisation the wrong lesson — and the reports still look plausible while it happens.',
      },
    ],
    delivered: [
      'Reddit Pixel (rdt) installed and verified through GTM, in your own container',
      'Server-side Reddit Conversions API, built in your server GTM container',
      'One shared event_id on every browser/server pair, so Reddit deduplicates instead of double-counting',
      'The full funnel wired — page views, sign-ups and purchases, each carrying its identifiers',
      'Every event verified in Reddit’s own test tools before anything is called done',
      'Handover: the containers, the event map, and the recorded verification checks',
    ],
    lineId: 'capi',
    faqs: [
      {
        q: 'I already have the Reddit Pixel. Why add the Conversions API?',
        a: 'Because the pixel alone only reports what survives the browser. iOS restrictions and ad blockers remove a share of those events before Reddit ever sees them, and there is no way to know which share on any given day. The Conversions API gives each event a second, server-side path. With a shared event_id the two paths merge into one conversion.',
      },
      {
        q: 'Will running both double-count my conversions?',
        a: 'Not if it is built properly — and double-counting is exactly what the test stage exists to catch. Each browser event and its server twin carry the same event_id, which is the key Reddit uses to deduplicate the pair. Every event is watched landing in Reddit’s own test tools before anything publishes; a purchase that lands twice in testing is a warning, not a result, and it gets fixed first.',
      },
      {
        q: 'How much does Reddit setup cost?',
        a: 'There is no separate Reddit price, and we are not inventing one here. Reddit pixel + Conversions API work is delivered under our published Server-Side Tracking & CAPI Setup packages — Single-Platform CAPI Setup at $2,400, Omnichannel CAPI Setup at $5,800, Enterprise Tracking Build at $12,000. The free audit exists to answer which fits honestly, including when the answer is none of them.',
      },
      {
        q: 'How is the work verified?',
        a: `${VERIFICATION_GUARANTEE} For Reddit that means, concretely: events are watched inside Reddit’s own test tools — did each event fire on the right trigger, carry its identifiers, and match its browser twin’s event_id exactly — before anything is called done.`,
      },
      {
        q: 'Can I see a documented Reddit engagement?',
        a: 'Not yet — the studio has not published a Reddit case note, and this page will not borrow another platform’s proof. What you can check is the method and the record: the same both-sides, deduplicated, test-first build is documented in the Meta, TikTok and Pinterest case notes, and every Reddit setup is held to the same Verification Guarantee.',
      },
      ACCESS_FAQ('Reddit advertiser account'),
    ],
  },
];

export function getPlatformPage(id: string): PlatformPageData {
  return PLATFORM_PAGES.find((p) => p.id === id) ?? PLATFORM_PAGES[0];
}

