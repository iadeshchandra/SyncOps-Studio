/**
 * Post-build meta prerendering.
 *
 * The app is a client-rendered SPA: the raw HTML for every route is the
 * same small shell, so crawlers that do not run JavaScript (Bing, social
 * scrapers, AI search) would see the homepage's title and description on
 * every page. This script clones the built shell into per-route folders
 * (dist/<route>.html — Firebase Hosting serves the exact static file
 * at the clean URL, no redirect, before the SPA rewrite) with that route's real title, description,
 * canonical and social tags baked in, plus JSON-LD structured data
 * (BreadcrumbList everywhere, Article on field notes, Service on service
 * pages). The app itself is untouched and renders exactly as before.
 *
 * The route table mirrors the usePageMeta strings in src/pages and the
 * data in src/data (services, articles, products). If a page's meta
 * changes, change it here too.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ORIGIN = 'https://syncopsstudio.web.app';
const dist = new URL('../dist/', import.meta.url).pathname;
const shell = readFileSync(join(dist, 'index.html'), 'utf8');

const ORG = {
  '@type': 'Organization',
  name: 'SyncOps Studio',
  url: ORIGIN + '/',
  logo: ORIGIN + '/og-image.png',
  email: 'iadeshchandra@gmail.com',
  sameAs: ['https://www.fiverr.com/adesh_chandra'],
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

function render(route) {
  const url = ORIGIN + route.path;
  let html = shell;
  const swap = (pattern, replacement, label) => {
    if (!pattern.test(html)) throw new Error(`prerender: anchor missing for ${label} (${route.path})`);
    html = html.replace(pattern, replacement);
  };
  swap(/<title>.*?<\/title>/, `<title>${esc(route.title)}</title>`, 'title');
  swap(/<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${escAttr(route.description)}" />`, 'description');
  swap(/<link rel="canonical" href="[^"]*" \/>/,
    `<link rel="canonical" href="${url}" />`, 'canonical');
  swap(/<meta property="og:title" content="[^"]*" \/>/,
    `<meta property="og:title" content="${escAttr(route.title)}" />`, 'og:title');
  swap(/<meta property="og:description" content="[^"]*" \/>/,
    `<meta property="og:description" content="${escAttr(route.description)}" />`, 'og:description');
  swap(/<meta property="og:url" content="[^"]*" \/>/,
    `<meta property="og:url" content="${url}" />`, 'og:url');
  swap(/<meta name="twitter:title" content="[^"]*" \/>/,
    `<meta name="twitter:title" content="${escAttr(route.title)}" />`, 'twitter:title');
  swap(/<meta name="twitter:description" content="[^"]*" \/>/,
    `<meta name="twitter:description" content="${escAttr(route.description)}" />`, 'twitter:description');

  const crumbs = [{ '@type': 'ListItem', position: 1, name: 'Home', item: ORIGIN + '/' }];
  if (route.crumbParent) {
    crumbs.push({ '@type': 'ListItem', position: 2, name: route.crumbParent.name, item: ORIGIN + route.crumbParent.path });
  }
  crumbs.push({ '@type': 'ListItem', position: crumbs.length + 1, name: route.crumbName, item: url });
  const graphs = [{ '@type': 'BreadcrumbList', itemListElement: crumbs }];
  if (route.article) {
    graphs.push({
      '@type': 'Article',
      headline: route.article.headline,
      description: route.description,
      datePublished: route.article.date,
      author: ORG,
      publisher: ORG,
      mainEntityOfPage: url,
    });
  }
  if (route.service) {
    graphs.push({
      '@type': 'Service',
      name: route.service,
      description: route.description,
      provider: ORG,
      url,
    });
  }
  const ld = graphs
    .map((g) => `    <script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...g })}</script>`)
    .join('\n');
  html = html.replace('  </head>', ld + '\n  </head>');
  const out = join(dist, route.path.replace(/^\//, '') + '.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log('prerendered', route.path);
}

const P = (path, title, description, extra = {}) => ({ path, title, description, crumbName: title.replace(/ — SyncOps Studio$/, ''), ...extra });

const routes = [
  P('/status', 'System Status — SyncOps Studio', 'SyncOps Studio infrastructure: uptime design targets, the telemetry model, an edge-stream demonstration and incident-response drills.'),
  P('/labs', 'SyncOps Labs — SyncOps Studio', 'SyncOps Labs: a live Conversions API payload workbench, a first-party DNS generator and server-side tracking masterclasses — the tooling our architects use on client engagements.'),
  P('/work', 'Work — SyncOps Studio', 'The SyncOps Studio portfolio: real products engineered and shipped by the studio — the same team and process we bring to client builds.'),
  P('/compare', 'Compare — SyncOps Studio vs Stape vs PixelFly', 'An honest comparison of SyncOps Studio with Stape and PixelFly: what each tool really does, where each one stops, and what a hands-on studio adds.'),
  P('/terms', 'Terms & Refunds — SyncOps Studio', 'How a SyncOps Studio engagement works: fixed scope, direct payments, the refund policy, revision rounds, timelines and your data rights.'),
  P('/privacy', 'Privacy Policy — SyncOps Studio', 'What data SyncOps Studio collects and why, cookies and Google AdSense advertising, who processes data, and your export and deletion rights.'),
  P('/about', 'About — SyncOps Studio', 'SyncOps Studio is a one-architect measurement studio: server-side tracking and CAPI infrastructure, practised since 2019, 320+ Fiverr reviews at 4.9/5, 240+ businesses tracked.'),
  P('/contact', 'Contact — SyncOps Studio', 'Contact SyncOps Studio: email the architect directly, use live chat, or order through Fiverr. What happens after you write, step by step.'),
  P('/case-studies', 'Case Studies — SyncOps Studio', "Documented repairs from real engagements: the problem, the diagnosis, the fix, and how it was proven. Plus the studio's public, verifiable review record."),
  P('/faq', 'FAQ — SyncOps Studio', 'Straight answers about server-side tracking with SyncOps Studio: ownership, pricing, timelines, migration, payments, refunds and privacy.'),
  P('/process', 'How We Work — SyncOps Studio', 'The SyncOps engagement process: architecture call and free audit, fixed-scope proposal, access checklist and start gate, build, verification on real traffic, and a handover with the keys.'),
  P('/for-agencies', 'For Agencies — SyncOps Studio', "White-label server-side tracking delivery for agencies: fixed published prices you can mark up, deliverables under your brand, everything built in your client's own accounts."),
  P('/pricing', 'Pricing — SyncOps Studio', 'Every SyncOps Studio package and price, in one place: fixed-scope, one-time engineering fees across CAPI infrastructure, analytics setup, app builds and ChatGPT Ads measurement.'),
  P('/quote', 'Get a Fixed Quote — SyncOps Studio', 'A shape the published packages do not describe — multi-store, agency roster, custom scope? Request a fixed quote, scoped from the same published rates, within one business day.'),
  P('/tools', 'Free Tracking Tools — SyncOps Studio', 'Free, ungated tools from SyncOps Studio: a lost-conversions calculator, an ecommerce UTM builder, and more — every estimate shows its formula.'),
  P('/tools/lost-conversions-calculator', 'Lost-Conversions Calculator — SyncOps Studio', 'Estimate how many conversions Safari, ad blockers and consent refusals hide from Meta, Google and TikTok — and what server-side tracking could recover.'),
  P('/tools/utm-builder', 'UTM Builder for Ecommerce — SyncOps Studio', 'Build GA4-clean campaign URLs with Shopify, Meta, Google and TikTok presets, lowercase enforcement, bulk mode and CSV export. Free, no sign-up.'),
  P('/tools/datalayer-validator', 'GA4 dataLayer Validator — SyncOps Studio', 'Paste a dataLayer.push and check your GA4 ecommerce events against Google’s specification — missing transaction IDs, string values, item errors — free, in your browser.'),
  P('/tools/tracking-checker', 'Website Tracking Checker — Lite — SyncOps Studio', 'Free Lite check of your site’s publicly visible tracking: GTM, GA4, Meta, TikTok and more — read from your homepage code and published GTM container, with the evidence shown.'),
  P('/tools/consent-mode-checker', 'Consent Mode v2 Checker & Generator — SyncOps Studio', 'Paste your consent snippet and check all four Consent Mode v2 signals — ad_storage, analytics_storage, ad_user_data, ad_personalization — or generate a correct default snippet. Free, in your browser.'),
  P('/tools/sgtm-cost-estimator', 'Server-Side GTM Cost Estimator — SyncOps Studio', 'What would server-side GTM hosting really cost you? Sessions in, an honest Stape vs Google Cloud Run comparison out — assumptions and sources printed. Free, no sign-up.'),
  P('/tools/signal-leakage-estimator', 'Signal Leakage Estimator — SyncOps Studio', 'Ad spend and reported ROAS in — an estimate of the revenue your ad platforms never report because browser pixels miss conversions to ITP, iOS privacy and ad blockers. The model is printed on the page. Free, no sign-up.'),
  P('/tools/pixel-auditor', 'Pixel Auditor — SyncOps Studio', 'A free Chrome extension that audits every pixel and tag on any page you visit — 33 signatures, fired events, duplicate warnings and a funnel-walk coverage matrix. Plus a quick source scan of your own site, right here.'),
  P('/privacy/pixel-auditor', 'Pixel Auditor Privacy Policy — SyncOps Studio', 'The SyncOps Pixel Auditor Chrome extension collects no data, makes no network calls, and keeps funnel-walk recordings only in your browser’s session storage. Its full privacy policy.'),
  P('/reviews', 'Reviews — SyncOps Studio', 'What clients say about SyncOps Studio: a public 4.9/5 record across 320+ Fiverr reviews, plus reviews from completed studio engagements.'),
  P('/notes', 'Field Notes — SyncOps Studio', 'Field notes from real tracking engagements: what broke, how it was diagnosed, and what fixed it — Meta CAPI, TikTok Events API, Microsoft Ads and more.'),
  P('/services/capi', 'CAPI Infrastructure — SyncOps Studio', 'Server-side tagging and Conversions API infrastructure for 7–9 figure e-commerce brands.', { service: 'CAPI Infrastructure' }),
  P('/services/analytics', 'Analytics & Pixel Setup — SyncOps Studio', 'Web analytics and tracking-pixel setup across the major ad platforms.', { service: 'Analytics & Pixel Setup' }),
  P('/services/appdev', 'AI-Accelerated App Builds — SyncOps Studio', 'We build any app on demand to your requirements using AI-accelerated engineering.', { service: 'AI-Accelerated App Builds' }),
  P('/services/chatgpt-ads', 'ChatGPT Ads Measurement — SyncOps Studio', "ChatGPT Ads measurement for advertisers on OpenAI's new channel: the Measurement Pixel and server-side signal setup.", { service: 'ChatGPT Ads Measurement' }),
  P('/services/deep-test', 'Deep Test for AI-Built Apps — SyncOps Studio', 'A full independent audit for apps built with AI tools: every flow walked, database rules probed, a danger-ranked plain-words report.', { service: 'Deep Test for AI-Built Apps' }),
  P('/services/assurance', 'Measurement Assurance — SyncOps Studio', 'A monthly service retainer: every live event re-tested monthly in each platform\u2019s own test tools, drift flagged in plain words, small repairs included.', { service: 'Measurement Assurance' }),
  P('/services/pinterest-tracking', 'Pinterest Tag & Conversions API Setup — SyncOps Studio', 'Pinterest tag installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Pinterest\u2019s own test tools. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Pinterest Tag & Conversions API Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/meta-tracking', 'Meta Pixel & Conversions API Setup — SyncOps Studio', 'Meta Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Events Manager. Delivered under the published CAPI Infrastructure packages, from $2,400.', { service: 'Meta Pixel & Conversions API Setup', crumbParent: { name: 'CAPI Infrastructure', path: '/services/capi' } }),
  P('/services/tiktok-tracking', 'TikTok Pixel & Events API Setup — SyncOps Studio', 'TikTok pixel plus server-side Events API — the Purchase event fired from the completed order, deduplicated and verified in TikTok\u2019s own test tools. Delivered under the published CAPI Infrastructure packages, from $2,400.', { service: 'TikTok Pixel & Events API Setup', crumbParent: { name: 'CAPI Infrastructure', path: '/services/capi' } }),
  P('/services/snapchat-tracking', 'Snapchat Pixel & Conversions API Setup — SyncOps Studio', 'Snap Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Snapchat\u2019s own test tools. Delivered under the published CAPI Infrastructure packages, from $2,400.', { service: 'Snapchat Pixel & Conversions API Setup', crumbParent: { name: 'CAPI Infrastructure', path: '/services/capi' } }),
  P('/services/google-tracking', 'Google Ads & GA4 Tracking Setup — SyncOps Studio', 'GA4 and Google Ads conversion tracking through GTM — Enhanced Conversions, Consent Mode v2 and totals reconciled against real orders. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Google Ads & GA4 Tracking Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/microsoft-tracking', 'Microsoft Ads UET & Conversion Setup — SyncOps Studio', 'Microsoft Ads UET tag installation and conversion setup, verified firing clean — plus the documented account-reinstatement appeal method. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Microsoft Ads UET & Conversion Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/x-tracking', 'X (Twitter) Pixel & Conversions API Setup — SyncOps Studio', 'X pixel plus server-side Conversions API on shared event identifiers — each conversion counted once, delivered and verified. Delivered under the published CAPI Infrastructure packages, from $2,400.', { service: 'X (Twitter) Pixel & Conversions API Setup', crumbParent: { name: 'CAPI Infrastructure', path: '/services/capi' } }),
  P('/services/reddit-tracking', 'Reddit Pixel & Conversions API Setup — SyncOps Studio', 'Reddit Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Reddit\u2019s own test tools. Delivered under the published CAPI Infrastructure packages, from $2,400.', { service: 'Reddit Pixel & Conversions API Setup', crumbParent: { name: 'CAPI Infrastructure', path: '/services/capi' } }),
  P('/work/sanatani-bandhan', 'Sanatani Bandhan — SyncOps Studio', 'The operating system for Dharmic institutions — a SyncOps Studio product.', { crumbParent: { name: 'Work', path: '/work' } }),
  P('/work/xtrivo', 'XTRIVO — SyncOps Studio', 'One download engine, every platform — a SyncOps Studio product.', { crumbParent: { name: 'Work', path: '/work' } }),
  P('/work/prooflist', 'ProofList — SyncOps Studio', 'Leads you can actually email — a SyncOps Studio product.', { crumbParent: { name: 'Work', path: '/work' } }),
];

const notes = [
  ['why-your-roas-fell', "Why your ROAS fell — and why it isn't your media buyer's fault", 'Spend steady, but ROAS fell? The buying is rarely the problem — signal loss is. How server-side tracking restores the conversions platforms stopped seeing.', '2026-11-10'],
  ['emq-explained', 'EMQ explained: the score that decides how hard your data works', "Event Match Quality is Meta's 0–10 verdict on your server-side data. What the score measures, which identifiers raise it, and how to read your Purchase score.", '2026-10-27'],
  ['tiktok-purchase-that-never-fired', 'The Purchase event that never fired: a TikTok Events API repair', 'Real orders, zero Purchases in TikTok for three days. How a TikTok Events API repair moved the Purchase event from the thank-you page to the order itself.', '2026-11-20'],
  ['microsoft-ads-account-reinstated', 'Suspended on Monday, reinstated in a day: a Microsoft Ads appeal, documented', 'A Microsoft Ads account suspended on Monday was reinstated in about a business day. The evidence pack that did it — and the UET tracking that has to follow.', '2026-11-25'],
  ['deduplication-explained', 'One purchase, counted once: deduplication, explained honestly', 'Run a pixel and a server API together and every purchase arrives twice. Deduplication merges the pair into one event — here is how it works and what breaks it.', '2026-11-28'],
  ['meta-capi-events-manager-proof', 'The server events that never arrived: a Meta Conversions API repair', 'The pixel fired and the dashboard looked alive, but the server-side Conversions API tag sat on the wrong trigger. The repair, and the Events Manager proof.', '2026-11-04'],
  ['chatgpt-ads-measurement-guide', 'ChatGPT Ads, measured properly: a plain-English guide to the pixel, the API and the proof', "ChatGPT Ads reporting is only as good as the signals you send. The pixel, the server-side Conversions API, and the proof routine that shows it works.", '2026-12-01'],
  ['pinterest-capi-kajabi-deduplication', 'Every checkout, counted once: Pinterest CAPI for a Kajabi course business', 'A Kajabi course business advertised on Pinterest with browser events only. How server-side Pinterest CAPI, one shared event_id, and test-first proof fixed it.', '2026-11-12'],
  ['gmc-misrepresentation-recovery', 'Suspended for "misrepresentation": a Google Merchant Center recovery', 'A Google Merchant Center suspension for misrepresentation is usually a checklist, not a verdict. What Google checks, what we fixed, and how the review passed.', '2026-11-25'],
  ['x-twitter-pixel-capi-integration', 'X ads with a server-side memory: pixel + Conversions API, deduplicated', "From 2022 practice: an X advertiser's pixel was the only signal. How we added server-side Conversions API events on shared IDs, each conversion counted once.", '2022-12-01'],
  ['meta-capi-events-not-showing', 'Meta CAPI Events Not Showing in Events Manager? Check the Token, Dataset and Test Code First', 'Meta CAPI events not showing in Events Manager usually means never sent, rejected, or sent to the wrong dataset. The checks that separate the three, in order.', '2026-12-02'],
  ['ga4-google-ads-conversions-dont-match', "Why GA4 and Google Ads Conversions Don't Match — and Which Part of the Gap Is Broken Tracking", 'GA4 and Google Ads conversions never match exactly — part of the gap is design, part is broken tracking. How to split the two and reconcile against real orders.', '2026-12-02'],
  ['ga4-consent-mode-explained', 'GA4 Consent Mode Explained: Basic vs Advanced, Denied Pings and Modelling', 'GA4 consent mode decides what Google can measure after a visitor answers the banner. Basic vs advanced, denied pings, modelling, and the checks that prove it.', '2026-12-02'],
  ['snapchat-pixel-test-events-proof', 'Received and marked valid: a Snapchat Pixel installation, proven in Test Events', 'A Snapchat Pixel installation for a Shopify store, proven in Snapchat\u2019s own Test Events: Purchase, Page View and Add Cart all received and marked Valid.', '2026-12-03'],
];
for (const [slug, title, description, date] of notes) {
  routes.push(P(`/notes/${slug}`, `${title} — SyncOps Studio`, description, {
    crumbParent: { name: 'Field Notes', path: '/notes' },
    crumbName: title,
    article: { headline: title, date },
  }));
}

for (const r of routes) render(r);
console.log(`prerender-meta: ${routes.length} routes done`);
