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
 *
 * Each route file also carries a STATIC BODY snapshot inside #root:
 * the page's real headline, intro copy, key section headings and
 * primary links, generated below from the same code-default data the
 * app renders (src/data/*.ts, transpiled at load time — see the
 * loader below). Crawlers that do not run JavaScript — and Google's
 * first fetch — otherwise see an empty shell and report soft-404s.
 * The snapshot is plain, visible, semantic HTML (no hiding tricks):
 * React's createRoot owns #root and removes these children on its
 * first render, so visitors never see duplicated content.
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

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

/* ------------------------------------------------------------------ */
/* Static body content, generated from the app's code-default data.   */
/* The .ts data files must load on ANY Node version: CI pins Node 20, */
/* which cannot import TypeScript (no type-stripping), so each file   */
/* is first transpiled with the project's own TypeScript compiler     */
/* (the typescript package, loaded via createRequire) into a temp     */
/* dir of plain .mjs, and those files are imported instead. The set   */
/* is transpiled together into one dir because platforms.ts has one   */
/* value import ('./services') — that specifier is rewritten to the   */
/* transpiled sibling ('./services.mjs') so it resolves inside the    */
/* temp dir; platforms' other imports are type-only and are erased    */
/* by the transpiler, as are all types in the other files (they have  */
/* no imports of their own).                                          */
/* ------------------------------------------------------------------ */
const srcUrl = (p) => new URL(`../src/${p}`, import.meta.url);
const ts = createRequire(import.meta.url)('typescript');
const dataDir = mkdtempSync(join(tmpdir(), 'syncops-prerender-data-'));
for (const name of ['content', 'services', 'articles', 'tools', 'products', 'platforms', 'extensions', 'extMonetization']) {
  const source = readFileSync(srcUrl(`data/${name}.ts`), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: `${name}.ts`,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  writeFileSync(
    join(dataDir, `${name}.mjs`),
    outputText.replace(/(\bfrom\s*['"])\.\/services(['"])/, '$1./services.mjs$2'),
  );
}
const dataImport = (name) => import(pathToFileURL(join(dataDir, `${name}.mjs`)).href);
const contentData = await dataImport('content');
const servicesData = await dataImport('services');
const articlesData = await dataImport('articles');
const toolsData = await dataImport('tools');
const productsData = await dataImport('products');
const platformsData = await dataImport('platforms');
const extensionsData = await dataImport('extensions');
const extMonetizationData = await dataImport('extMonetization');
rmSync(dataDir, { recursive: true, force: true });

const { PAGE_WORDS, PAGE_SEO, PIPELINE_STEPS, PROOF_STATS, PROOF_QUOTES } = contentData;
const { SERVICE_LINES, VERIFICATION_GUARANTEE } = servicesData;
const { DEFAULT_ARTICLES } = articlesData;
const { TOOLS, PIXEL_AUDITOR_COVERAGE, PIXEL_AUDITOR_SIGNATURE_COUNT } = toolsData;
const { DEFAULT_PRODUCTS } = productsData;
const { PLATFORM_PAGES } = platformsData;
const { DEFAULT_EXTENSIONS } = extensionsData;
const { DEFAULT_EXT_PLANS, DEFAULT_EXT_FEATURES, buildExtConfig } = extMonetizationData;

/** Unescape a single-quoted TS string literal captured from source. */
const unesc = (s) => s
  .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/\\'/g, "'")
  .replace(/\\"/g, '"')
  .replace(/\\n/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const litAll = (src, re) => [...src.matchAll(re)].map((m) => unesc(m[1]));

/* Homepage hero defaults live in src/lib/siteConfig.ts, which cannot
 * be imported here (it pulls in Firebase); its literals are extracted
 * from source instead — still the same code defaults, never copies
 * typed by hand. */
const siteConfigSrc = readFileSync(srcUrl('lib/siteConfig.ts'), 'utf8');
const heroLit = (re, label) => {
  const m = siteConfigSrc.match(re);
  if (!m) throw new Error(`prerender: siteConfig literal missing (${label})`);
  return unesc(m[1]);
};
const HERO = {
  eyebrow: heroLit(/heroEyebrow:\s*'((?:[^'\\]|\\.)*)'/, 'heroEyebrow'),
  title: heroLit(/heroTitle:\s*'((?:[^'\\]|\\.)*)'/, 'heroTitle'),
  tagline: heroLit(/studioTagline:\s*'((?:[^'\\]|\\.)*)'/, 'studioTagline'),
  subtitle: heroLit(/heroSubtitle:\s*'((?:[^'\\]|\\.)*)'/, 'heroSubtitle'),
  stats: [...siteConfigSrc.matchAll(/\{ value: '([^']+)', label: '([^']+)' \}/g)]
    .slice(0, 3)
    .map((m) => ({ value: m[1], label: m[2] })),
};

/* FAQ Q&As live in a .tsx component (not importable); extract the
 * string literals from its data arrays in source order. */
const faqSrc = readFileSync(srcUrl('components/FaqList.tsx'), 'utf8');
const FAQ_QS = litAll(faqSrc, /\bq:\s*'((?:[^'\\]|\\.)*)'/g);
const FAQ_AS = litAll(faqSrc, /\ba:\s*'((?:[^'\\]|\\.)*)'/g);
const FAQS = FAQ_QS.map((q, i) => ({ q, a: FAQ_AS[i] ?? '' })).filter((f) => f.a.length > 20);

/* Legal pages keep their section titles in a SECTIONS array inside
 * the page component; extract them the same way. */
const legalTitles = (file) => litAll(readFileSync(srcUrl(`pages/${file}`), 'utf8'), /\btitle:\s*'((?:[^'\\]|\\.)*)'/g);

/* ------------------------- body builders ------------------------- */
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const words = (s, n) => {
  const w = clean(s).split(' ').filter(Boolean);
  return w.length > n ? w.slice(0, n).join(' ') + '…' : clean(s);
};
const pTag = (t) => `<p>${esc(clean(t))}</p>`;
const h2Tag = (t) => `<h2>${esc(clean(t))}</h2>`;
const listOf = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;
const linkList = (items) => listOf(items.map(([href, label, desc]) =>
  `<a href="${escAttr(href)}">${esc(label)}</a>${desc ? ` — ${esc(clean(desc))}` : ''}`));
const section = (heading, inner) => `<section>${h2Tag(heading)}${inner}</section>`;

const NAV_SECTION = section('Explore SyncOps Studio', linkList([
  ['/services/capi', 'Services', 'server-side tracking, analytics and app builds'],
  ['/pricing', 'Pricing', 'every package and price, published'],
  ['/process', 'How we work', 'written scoping, fixed scope, verified delivery'],
  ['/case-studies', 'Case studies', 'documented repairs from real engagements'],
  ['/notes', 'Field notes', 'what broke, how it was diagnosed, what fixed it'],
  ['/tools', 'Free tools', 'calculators and checkers that show their working'],
  ['/contact', 'Contact', 'email the architect directly'],
  ['/quote', 'Get a fixed quote', 'for shapes the packages do not describe'],
]));

function bodyBlock(h1, intro, sections, eyebrow) {
  const inner = `<header>${eyebrow ? `<p>${esc(clean(eyebrow))}</p>` : ''}<h1>${esc(clean(h1))}</h1>${intro ? pTag(intro) : ''}</header><main>${sections.join('')}</main>${NAV_SECTION}`;
  const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean(h1) || text.length < 200) {
    throw new Error(`prerender: body content too thin for h1 "${h1}" (${text.length} chars)`);
  }
  return `<div id="prerender">${inner}</div>`;
}

const faqSection = (faqs, heading = 'Asked straight, answered straight') =>
  section(heading, faqs.map((f) => `<h3>${esc(clean(f.q))}</h3>${pTag(words(f.a, 60))}`).join(''));

const packagesSection = (line, heading = 'Packages and prices') =>
  section(heading, line.packages.map((pkg) =>
    `<h3>${esc(pkg.name)} — ${esc(servicesData.displayPrice(pkg))}</h3>${pTag(pkg.blurb)}${listOf(pkg.features.slice(0, 4).map((f) => esc(clean(f))))}`,
  ).join(''));

const guaranteeSection = () => section('The Verification Guarantee', pTag(VERIFICATION_GUARANTEE));

const serviceLinksSection = (heading = 'Services') =>
  section(heading, linkList(SERVICE_LINES.map((l) => [`/services/${l.id}`, l.name, l.tagline])));

const statsSection = (heading = 'The record') =>
  section(heading, listOf(PROOF_STATS.map((s) => `<strong>${esc(s.value)}</strong> ${esc(clean(s.label))}`)));

function articleBodySections(article) {
  const paras = String(article.body ?? '')
    .split(/\n\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !s.startsWith('[')); // drop [cta:] / [video:] blocks
  const out = [];
  let budget = 150;
  let heads = 0;
  for (const para of paras) {
    if (budget <= 0) break;
    const isHead = /^#{1,3}\s/.test(para) || (para.length <= 90 && !/[a-z]/.test(para.replace(/\[.*?\]/g, '')) && /[A-Z]/.test(para));
    if (isHead && heads < 4) {
      out.push(h2Tag(para.replace(/^#{1,3}\s*/, '')));
      heads += 1;
    } else {
      const text = words(para, Math.max(budget, 0));
      out.push(pTag(text));
      budget -= clean(para).split(' ').length;
    }
  }
  return [section('From the note', out.join(''))];
}

const TOOL_HEADS = {
  'lost-conversions-calculator': ['How many conversions are your ads not seeing?', 'Safari and Firefox tracking prevention, ad blockers and consent refusals mean a share of your real orders never reaches Meta, Google or TikTok — so their algorithms optimise against a partial picture. This calculator estimates that invisible share and what server-side tracking could recover. It is an estimate with its formula printed below, not a measurement.'],
  'utm-builder': ['UTM builder for ecommerce campaigns', 'Google’s own builder makes one link at a time with no memory of your channels. This one carries the source/medium pairs GA4 actually groups by, enforces the lowercase discipline that keeps reports clean, and builds a whole campaign’s links in bulk.'],
  'datalayer-validator': ['GA4 dataLayer Validator', 'Paste a dataLayer.push from your site — a purchase, an add_to_cart, any ecommerce event — and see it checked line by line against Google’s GA4 ecommerce specification. Everything runs in your browser: nothing you paste is sent anywhere or stored.'],
  'tracking-checker': ['What tracking can the public see on your site?', 'Enter your site and this check reads the same public code every visitor’s browser downloads — your homepage source and your published GTM container — and shows, with evidence, which pixels and tags are installed, which are missing from public view, and which it honestly cannot judge.'],
  'consent-mode-checker': ['Consent Mode v2 Checker & Generator', 'Since March 2024, Google requires four consent signals for ads features in the EEA — and the two new ones (ad_user_data and ad_personalization) are missing from most snippets we audit. Paste yours to check it, or generate a correct one.'],
  'sgtm-cost-estimator': ['Server-Side GTM Cost Estimator', '“How much does server-side tagging cost to run?” has two honest answers — a managed host that charges per request, or Google Cloud servers you run yourself at a mostly fixed cost. Put your traffic in and see both, with the assumptions printed.'],
  'signal-leakage-estimator': ['How much revenue are your pixels failing to report?', 'Your ad platforms only optimise on the conversions they receive — and browser pixels lose a share of them to Safari and Firefox tracking prevention, iOS privacy rules and ad blockers. Two numbers you already know — your ad spend and your reported ROAS — are enough to model what that missing share is worth. It is a model with its assumptions printed below, not a measurement of your store.'],
  'pixel-auditor': ['Which pixels and tags is your site running — and which is it missing?', 'Enter your site and the quick source scan reads its publicly served code — the homepage source and the published GTM container — then lines it up against the 33 tracking signatures the Pixel Auditor knows: found, not found, and honestly marked where a source read cannot judge. The gaps come back in plain words, and the fix is one click from the results. The full audit — the free Chrome extension — does the same job inside your browser, where runtime-injected tags are visible too.'],
  'og-preview-generator': ['Preview how your page looks when shared', 'Type in your page’s title, description, image and address and see the share cards Google, X, LinkedIn, Facebook, WhatsApp, Slack and Discord would show — plus the tags to paste and the checks that say what to fix first. This page does not crawl or fetch your URL: the preview is built from the tags you enter.'],
  'image-compressor': ['Make your image smaller, on your device', 'Choose a picture, pick a size and a format, and download the smaller file — with the exact bytes before and after, and the plain-words checks that say what to fix first. Your images never leave this browser: compression happens on your device.'],
  'robots-sitemap-generator': ['Your robots.txt and sitemap, from a pasted list', 'Write the robots rules, paste your page addresses, and download both files — with the cross-check that catches a page your sitemap lists and your robots rules block. This page never crawls your site: you paste the URLs, it builds the files.'],
  'drive-download-generator': ['Turn a Google Drive share link into a direct download', 'Paste the share link and get the link that downloads the file — Docs, Sheets and Slides as export links, bulk up to 200. This page never fetches, opens or checks anything on Google’s servers: it rewrites the link you paste, in your browser.'],
  'qr-generator': ['Turn a link into a QR code that never changes', 'Paste the link and download a static QR code — sized for print, with the scan-test guidance and the plain-words checks that say whether it will actually scan. This code never changes and never tracks scans: a code that changes or counts scans needs a server, and this page has none.'],
};

function bodyFor(route) {
  const path = route.path;
  const seoIntro = route.description;

  const line = SERVICE_LINES.find((l) => path === `/services/${l.id}`);
  if (line) {
    const others = PLATFORM_PAGES.filter((pl) => pl.lineId === line.id);
    const sections = [packagesSection(line), guaranteeSection()];
    if (others.length) {
      sections.push(section('Platform setup pages', linkList(others.map((pl) => [pl.route, pl.name, pl.lead]))));
    }
    sections.push(serviceLinksSection('All services'));
    return bodyBlock(line.name, `${line.tagline}. ${line.description}`, sections);
  }

  const plat = PLATFORM_PAGES.find((pl) => pl.route === path);
  if (plat) {
    const parent = SERVICE_LINES.find((l) => l.id === plat.lineId);
    return bodyBlock(plat.name, plat.intro, [
      section(plat.problemsHeading, plat.problems.map((pr) => `<h3>${esc(clean(pr.title))}</h3>${pTag(pr.body)}`).join('')),
      section('The setup, item by item', listOf(plat.delivered.map((d) => esc(clean(d))))),
      guaranteeSection(),
      section(`Delivered under ${parent.name}`, pTag(`This service is delivered under the studio's ${parent.name} packages — the same packages, the same prices, the same Verification Guarantee.`) + linkList([[`/services/${parent.id}`, `${parent.name} — packages and prices`, parent.tagline]])),
      faqSection(plat.faqs.slice(0, 3)),
    ], plat.eyebrow);
  }

  if (path.startsWith('/notes/')) {
    const article = DEFAULT_ARTICLES.find((a) => a.id === path.slice('/notes/'.length));
    if (!article) throw new Error(`prerender: no article data for ${path}`);
    return bodyBlock(article.title, article.excerpt, [
      ...articleBodySections(article),
      section('More field notes', linkList([['/notes', 'Field Notes', 'repairs and guides from real engagements'], ['/case-studies', 'Case studies', 'documented repairs with the proof attached']])),
    ]);
  }

  if (path === '/tools/pixel-auditor') {
    // The funnel page gets a hand-shaped snapshot: the scan first,
    // what it returns, and the two exits — generated from the same
    // code data (TOOLS, the coverage table, SERVICE_LINES) the app
    // renders, like every other snapshot here.
    const [h1, intro] = TOOL_HEADS['pixel-auditor'];
    return bodyBlock(h1, intro, [
      section('Scan your own site first', pTag('The quick source scan reads your homepage source and your published GTM container — the same public code every visitor’s browser downloads — and checks it against the signatures below. It reads the page’s code as served: tags injected at runtime and the events a page fires are only visible to the full audit in your browser. The scan is never scored — a source read is not an audit.')),
      section('Found vs missing, and the gaps in plain words', pTag('Results come back as found in the source, not found in the source, or honestly marked where a source read cannot judge — followed by a plain-words summary of what the gaps cost: the platforms that are optimising on partial data, the server-side half no source can see, and the consent signals that may be missing.')),
      section('Two ways forward from the results', linkList([
        ['/services/capi', 'Server-Side Tracking & CAPI Setup', 'the fix when the pixels are installed but the server half is missing'],
        ['/services/analytics', 'Analytics & Pixel Setup', 'the fix when the browser basics themselves are missing'],
        ['/services/deep-test', 'Deep Test for AI-Built Apps', 'not sure — have everything verified in the platforms’ own test tools'],
      ]) + pTag('Or take the free Pixel Auditor Chrome extension: the full audit runs in your own browser, on any page you visit. It is in final testing — the launch list on the page is the way in, with one announcement email when it reaches the Chrome Web Store.')),
      section(`What the auditor recognises — ${PIXEL_AUDITOR_SIGNATURE_COUNT} signatures`, PIXEL_AUDITOR_COVERAGE.map((g) =>
        `<h3>${esc(clean(g.category))}</h3>${listOf(g.entries.map((e) => esc(clean(e.name))))}`,
      ).join('')),
      section('All free tools', linkList(TOOLS.map((t) => [`/tools/${t.slug}`, t.name, t.blurb]))),
    ]);
  }

  if (path.startsWith('/tools/')) {
    const tool = TOOLS.find((t) => path === `/tools/${t.slug}`);
    if (!tool) throw new Error(`prerender: no tool data for ${path}`);
    const [h1, intro] = TOOL_HEADS[tool.slug] ?? [tool.name, tool.blurb];
    return bodyBlock(h1, intro, [
      section('What it does', pTag(tool.blurb) + pTag(tool.benefit)),
      section('All free tools', linkList(TOOLS.map((t) => [`/tools/${t.slug}`, t.name, t.blurb]))),
    ]);
  }

  /* Extensions — snapshots generated from the code-default records, the
   * same data the hub and detail pages render. Only records that are
   * live in the defaults get a route at all (see the route table);
   * console-born records join on the next push, like every static
   * surface. The install snapshot states the record's honest store
   * state — never a fake store button. */
  const liveExtensions = DEFAULT_EXTENSIONS.filter(
    (e) => e.visibility.visible && !e.visibility.archived,
  );
  if (path === '/extensions') {
    return bodyBlock('SyncOps Extensions', 'Free Chrome extensions from SyncOps Studio — small, honest tools that show you what your tracking is actually doing. Every SyncOps extension runs locally in your browser, collects no data, and says plainly what it can and cannot see. No account, no sign-up, nothing sent anywhere.', [
      section('Extensions', linkList(liveExtensions.map((e) => [
        `/extensions/${e.identity.slug}`,
        e.identity.name,
        `${e.identity.tagline} — ${e.identity.shortDescription}`,
      ]))),
      section('Two ways in — and we label which is which', pTag('When an extension is in the Chrome Web Store, its card shows an Add to Chrome button and installation is one click. Before store approval, an extension is offered as a direct download instead. Installing it means turning on Chrome’s Developer mode and choosing Load unpacked — about a minute, with step-by-step instructions on the extension’s page. We never dress that up as one-click: if a card does not show an Add to Chrome button, it is not in the Store yet.')),
      section('Private by design', pTag('SyncOps extensions are built to inspect, not to collect. They run on your machine, hold no account, and transmit nothing. Each extension has its own plain-language privacy page, linked from its card — what it accesses, what it stores locally, and for how long.')),
      section('An extension sees the browser side. The server side needs a different check.', pTag('Browser pixels are only half of modern tracking. The server-side half — Conversions API — cannot be seen from a browser at all; it is verified inside each platform’s own test tools and with a structured audit. That is what the SyncOps Deep Test is for.') + linkList([['/services/deep-test', 'Deep Test for AI-Built Apps', 'the server-side half, verified in the platforms’ own test tools']])),
    ], 'extensions');
  }
  if (path.startsWith('/extensions/')) {
    const rec = liveExtensions.find((e) => path === `/extensions/${e.identity.slug}`);
    if (!rec) throw new Error(`prerender: no live extension record for ${path}`);
    const d = rec.distribution;
    const storeLine = d.store_status === 'live' && d.store_url
      ? `Available in the Chrome Web Store: ${d.store_url}`
      : d.store_status === 'in-review'
        ? 'Store listing in review — the direct download below is the way in today.'
        : `${d.store_chip_text} — not yet in the Chrome Web Store. The direct download is the way in today.`;
    const zipLine = d.zip_url
      ? `${d.download_label}: ${d.zip_url}`
      : 'The download file appears here when the verified release is published.';
    return bodyBlock(rec.pageContent.hero.headline, rec.pageContent.hero.subline, [
      section('What it checks', pTag(rec.pageContent.hero.coverageSummary)),
      section('Install it', pTag(storeLine) + pTag(zipLine) +
        rec.pageContent.installSteps.map((s) => `<h3>${esc(clean(s.title))}</h3>${pTag(s.body)}`).join('')),
      section('Use it', rec.pageContent.useSteps.map((s) => `<h3>${esc(clean(s.title))}</h3>${pTag(s.body)}`).join('')),
      ...(DEFAULT_EXT_PLANS.plansPublished && DEFAULT_EXT_PLANS.plans.some((pl) => pl.active)
        ? [section('Pricing', DEFAULT_EXT_PLANS.plans.map((pl) => pl.active
            ? `<h3>${esc(clean(pl.name))}${DEFAULT_EXT_PLANS.defaultPlanId === pl.id ? ' (default plan)' : ''}</h3>` +
              pTag(pl.price > 0 ? `${esc(clean(pl.currency))} ${pl.price} ${pl.period === 'monthly' ? 'per month' : pl.period === 'yearly' ? 'per year' : 'one-time'}` : 'Free') +
              listOf((DEFAULT_EXT_PLANS.featureMatrix[pl.id] ?? []).map((fid) => esc(clean((DEFAULT_EXT_FEATURES[rec.identity.slug]?.features ?? []).find((f) => f.id === fid)?.label ?? fid))))
            : '').join(''))]
        : []),
      section('What it cannot see — stated plainly', listOf(rec.pageContent.honesty.limits.map((l) => esc(clean(l)))) + listOf(rec.pageContent.honesty.privacy.map((l) => esc(clean(l))))),
      section(rec.pageContent.orderDoor.headline, pTag(rec.pageContent.orderDoor.body) + linkList([[rec.pageContent.orderDoor.url, rec.pageContent.orderDoor.ctaLabel, '']])),
      faqSection(rec.seo.faq.slice(0, 3), 'Questions'),
    ], rec.identity.name);
  }

  if (path.startsWith('/work/')) {
    const product = DEFAULT_PRODUCTS.find((pr) => path === `/work/${pr.id}`);
    if (!product) throw new Error(`prerender: no product data for ${path}`);
    return bodyBlock(product.heroHeadline || product.name, product.heroSubcopy || product.description, [
      section(product.name, pTag(product.description)),
      section('Why it exists', listOf((product.whyPoints ?? []).slice(0, 4).map((w) => esc(clean(typeof w === 'string' ? w : w.title ?? ''))))),
      section('More work', linkList([['/work', 'Work', 'every product the studio has shipped']])),
    ]);
  }

  if (path.startsWith('/privacy/')) {
    const rec = liveExtensions.find(
      (e) => path === `/privacy/${e.identity.slug}` && e.privacyPolicy.enabled,
    );
    if (!rec) throw new Error(`prerender: no enabled privacy policy for ${path}`);
    const pol = rec.privacyPolicy;
    return bodyBlock(`Privacy Policy — ${rec.identity.name}`, pol.intro, [
      section('The short version', pTag(pol.summary)),
      section('Limited Use disclosure', pTag(pol.limitedUse)),
      section('Sections', listOf(pol.sections.map((s) => esc(clean(s.heading))))),
      section('Last updated', pTag(pol.updatedAt)),
    ], rec.identity.name);
  }

  switch (path) {
    case '/about': {
      const w = PAGE_WORDS.about;
      return bodyBlock(w.title, w.intro, [
        statsSection(),
        section('What clients say', PROOF_QUOTES.slice(0, 2).map((q) => `<blockquote>${pTag(q.quote)}<p>— ${esc(clean(q.author))}, ${esc(clean(q.context))}</p></blockquote>`).join('')),
        serviceLinksSection(),
      ]);
    }
    case '/process': {
      const w = PAGE_WORDS.process;
      return bodyBlock(w.title, w.intro, [
        section('The SyncOps pipeline', PIPELINE_STEPS.map((s) => `<h3>${esc(clean(s.title))}</h3>${pTag(s.desc)}`).join('')),
        guaranteeSection(),
      ]);
    }
    case '/for-agencies': {
      const w = PAGE_WORDS.agencies;
      return bodyBlock(w.title, w.intro, [statsSection(), serviceLinksSection()]);
    }
    case '/contact': {
      const w = PAGE_WORDS.contact;
      return bodyBlock(w.title, w.intro, [
        section('Ways to reach the studio', linkList([
          ['mailto:iadeshchandra@gmail.com', 'iadeshchandra@gmail.com', 'email the architect directly'],
          ['/quote', 'Get a fixed quote', 'scoped from the published rates, within one business day'],
          ['https://www.fiverr.com/adesh_chandra', 'SyncOps Studio on Fiverr', 'the public review record lives there'],
        ])),
      ]);
    }
    case '/pricing':
      return bodyBlock('Every package, every price', seoIntro, [
        ...SERVICE_LINES.map((l) => packagesSection(l, `${l.name} — ${l.tagline}`)),
        guaranteeSection(),
      ]);
    case '/services':
      return bodyBlock('Every service, one page', seoIntro, [
        serviceLinksSection('Service lines'),
        section('Platform setup pages', linkList(PLATFORM_PAGES.map((pl) => [pl.route, pl.name, pl.lead]))),
        guaranteeSection(),
      ]);
    case '/faq':
      return bodyBlock('Questions, answered straight', seoIntro, [faqSection(FAQS, 'Frequently asked questions')]);
    case '/case-studies': {
      const cases = DEFAULT_ARTICLES.filter((a) => a.problem || a.category === 'Case Notes');
      return bodyBlock('Documented repairs, not testimonials with charts',
        'Each report below is a real engagement with the client’s details removed: what was broken, how it was found, what fixed it, and the proof it worked. The numbers we claim anywhere are the ones you can check.', [
          section('From the repair bench', cases.map((a) =>
            `<h3>${esc(clean(a.title))}</h3>${pTag(a.excerpt)}${a.problem ? pTag(`Before — the problem: ${a.problem}`) : ''}${a.result ? pTag(`The result: ${a.result}`) : ''}<p><a href="/notes/${escAttr(a.id)}">Read the full report</a></p>`,
          ).join('')),
          section('The review record', pTag('The studio’s public, verifiable review record — 4.9/5 across 323 Fiverr reviews — is collected on the Reviews page.') + linkList([['/reviews', 'Reviews', 'what clients say, in public']])),
        ]);
    }
    case '/reviews':
      return bodyBlock('Rated by the people who paid', seoIntro, [
        statsSection(),
        section('What clients say', PROOF_QUOTES.map((q) => `<blockquote>${pTag(q.quote)}<p>— ${esc(clean(q.author))}, ${esc(clean(q.context))}</p></blockquote>`).join('')),
      ]);
    case '/notes':
      return bodyBlock('Notes from the measurement layer.',
        'What we learn auditing and rebuilding tracking stacks for a living — signal loss, match quality, consent, and the plumbing in between.', [
          section('Field notes', [...DEFAULT_ARTICLES].filter((a) => a.published !== false).sort((x, y) => (x.order ?? 0) - (y.order ?? 0)).map((a) =>
            `<h3>${esc(clean(a.title))}</h3>${pTag(a.excerpt)}<p><a href="/notes/${escAttr(a.id)}">Read the note</a></p>`,
          ).join('')),
        ]);
    case '/tools':
      return bodyBlock('Tools that show their working', seoIntro, [
        section('Free tools', linkList(TOOLS.map((t) => [`/tools/${t.slug}`, t.name, t.blurb]))),
      ]);
    case '/work':
      return bodyBlock('Work', 'Real software, shipped. Every product below was engineered by the studio — this is what we can build for you.', [
        section('Products', linkList(DEFAULT_PRODUCTS.filter((pr) => pr.published !== false).map((pr) => [`/work/${pr.id}`, pr.name, `${pr.tagline} — ${pr.description}`]))),
      ]);
    case '/compare':
      return bodyBlock('Done-for-you vs DIY server-side tracking',
        'Stape and PixelFly sell hosting and platforms — infrastructure you configure, run and maintain yourself. SyncOps Studio sells none of that: no servers, no hosting, no subscription to a platform.', [
          section('The difference', pTag('SyncOps Studio is a done-for-you service: you hire the architect, and the setup is built, verified and handed over in your own accounts. The platforms sell the infrastructure and leave the architecture to you.')),
          serviceLinksSection(),
        ]);
    case '/status':
      return bodyBlock('System Status', seoIntro, [
        section('Telemetry nodes', pTag('The studio’s telemetry model: what is watched, how uptime is designed for, and how incidents are drilled before they happen.')),
        section('Edge stream — simulated', pTag('A demonstration of the edge event stream — labelled as simulated, because the studio does not publish invented live data.')),
        section('Incident drills', pTag('Incident-response drills: the failure modes that are rehearsed so a real outage is a procedure, not a surprise.')),
      ]);
    case '/labs':
      return bodyBlock('Build the payload. Own the signal.',
        'The same tooling our Lead Architects use on client engagements: a live Conversions API payload workbench and a first-party DNS generator. Everything runs in your browser — no data leaves this page until you dispatch it yourself.', [
          section('Architectural deep dives', pTag('Masterclasses and workbenches on server-side tracking: payload anatomy, first-party DNS, deduplication and verification — the tooling the studio uses on client engagements.')),
          section('Free tools', linkList(TOOLS.map((t) => [`/tools/${t.slug}`, t.name, t.blurb]))),
        ]);
    case '/quote':
      return bodyBlock('A fixed quote for a shape the packages don’t describe', seoIntro, [serviceLinksSection('Start from a published package')]);
    case '/terms':
      return bodyBlock('Terms & Refunds', seoIntro, [
        section('Sections', listOf(legalTitles('Terms.tsx').map((t) => esc(clean(t))))),
        section('The engagement', pTag('How a SyncOps Studio engagement works: fixed scope, direct payments, the refund policy, revision rounds, timelines and your data rights — the full terms are on this page.')),
      ]);
    case '/privacy':
      return bodyBlock('Privacy Policy', seoIntro, [
        section('Sections', listOf(legalTitles('Privacy.tsx').map((t) => esc(clean(t))))),
        section('Who we are', pTag('What data SyncOps Studio collects and why, cookies and Google AdSense advertising, who processes data, and your export and deletion rights — the full policy is on this page.')),
      ]);
    default:
      return bodyBlock(route.crumbName, seoIntro, [serviceLinksSection()]);
  }
}

function homeBody() {
  const sections = [
    section('The studio', pTag(HERO.tagline)),
    section('The record', listOf(HERO.stats.map((s) => `<strong>${esc(s.value)}</strong> ${esc(clean(s.label))}`))),
    serviceLinksSection('What the studio does'),
    section('Platform setup pages', linkList(PLATFORM_PAGES.map((pl) => [pl.route, pl.name, pl.lead]))),
    section('Free tools', linkList(TOOLS.map((t) => [`/tools/${t.slug}`, t.name, t.blurb]))),
    section('How we work', PIPELINE_STEPS.map((s) => `<h3>${esc(clean(s.title))}</h3>${pTag(words(s.desc, 40))}`).join('')),
    guaranteeSection(),
  ];
  /* Styled first paint (mobile-LCP batch): the snapshot hero carries
   * the real hero's metrics — values copied from Hero.tsx classes
   * (max-w-7xl px-4 sm:px-6, pt-20 lg:pt-28, h-display text-4xl
   * sm:text-5xl lg:text-6xl leading-[1.05], subtitle mt-6 max-w-xl
   * text-base sm:text-lg leading-relaxed text-slate-400, eyebrow
   * 11px mono tracking-[0.28em] cyan) and index.html's shell — so the
   * first paint IS the LCP element at final size instead of an
   * unstyled block the browser re-stamps after the bundle lands.
   * Text stays byte-identical to the code defaults; semantic
   * structure below the hero is unchanged for crawlers. */
  const hero = `<header style="background:#020617;color:#e2e8f0;font-family:Inter,ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif">`
    + `<style>`
    + `#prerender .snap-wrap{max-width:80rem;margin:0 auto;padding:5rem 1rem 4rem}`
    + `@media(min-width:640px){#prerender .snap-wrap{padding-left:1.5rem;padding-right:1.5rem}}`
    + `@media(min-width:1024px){#prerender .snap-wrap{padding-top:7rem}#prerender .snap-hero{max-width:36rem}}`
    + `#prerender .snap-eyebrow{margin:0 0 1.25rem;font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:.28em;text-transform:uppercase;color:rgba(34,211,238,.9)}`
    + `#prerender .snap-h1{margin:0;font-size:2.25rem;line-height:1.05;font-weight:900;letter-spacing:-.025em;color:#f8fafc}`
    + `@media(min-width:640px){#prerender .snap-h1{font-size:3rem}}`
    + `@media(min-width:1024px){#prerender .snap-h1{font-size:3.75rem}}`
    + `#prerender .snap-sub{margin:1.5rem 0 0;max-width:36rem;font-size:1rem;line-height:1.625;color:#94a3b8}`
    + `@media(min-width:640px){#prerender .snap-sub{font-size:1.125rem}}`
    + `</style>`
    + `<div class="snap-wrap"><div class="snap-hero">`
    + `<p class="snap-eyebrow">${esc(clean(HERO.eyebrow))}</p>`
    + `<h1 class="snap-h1">${esc(clean(HERO.title))}</h1>`
    + `<p class="snap-sub">${esc(clean(HERO.subtitle))}</p>`
    + `</div></div></header>`;
  const inner = `${hero}<main>${sections.join('')}</main>${NAV_SECTION}`;
  const text = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean(HERO.title) || text.length < 200) {
    throw new Error(`prerender: body content too thin for home (${text.length} chars)`);
  }
  return `<div id="prerender" style="background:#020617">${inner}</div>`;
}

/* Replace the hidden homepage loading shell inside #root with the
 * route's static body snapshot. The shell markup ends with the root
 * close tag right before the shell-unhide inline script. */
const SHELL_RE = /<div id="shell"[\s\S]*?<\/div><\/div>(?=\s*<script>if\(location\.pathname)/;
function injectBody(html, bodyHtml, label) {
  if (!SHELL_RE.test(html)) throw new Error(`prerender: shell anchor missing (${label})`);
  return html.replace(SHELL_RE, `${bodyHtml}</div>`);
}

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
  html = injectBody(html, bodyFor(route), route.path);
  const out = join(dist, route.path.replace(/^\//, '') + '.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log('prerendered', route.path);
}

const P = (path, title, description, extra = {}) => ({ path, title, description, crumbName: title.replace(/ — SyncOps Studio$/, ''), ...extra });

const routes = [
  P('/status', 'System Status — SyncOps Studio', 'SyncOps Studio service status: uptime design targets, the telemetry model, an edge-stream demonstration and incident-response drills.'),
  P('/labs', 'SyncOps Labs — SyncOps Studio', 'SyncOps Labs: a live Conversions API payload workbench, a first-party DNS generator and server-side tracking masterclasses — the tooling our architects use on client engagements.'),
  P('/work', 'Work — SyncOps Studio', 'The SyncOps Studio portfolio: real products engineered and shipped by the studio — the same team and process we bring to client builds.'),
  P('/compare', 'Compare — SyncOps Studio vs Stape vs PixelFly', 'An honest comparison of SyncOps Studio with Stape and PixelFly: what each tool really does, where each one stops, and what a hands-on studio adds.'),
  P('/terms', 'Terms & Refunds — SyncOps Studio', 'How a SyncOps Studio engagement works: fixed scope, direct payments, the refund policy, revision rounds, timelines and your data rights.'),
  P('/privacy', 'Privacy Policy — SyncOps Studio', 'What data SyncOps Studio collects and why, cookies and Google AdSense advertising, who processes data, and your export and deletion rights.'),
  P('/about', 'About — SyncOps Studio', 'SyncOps Studio is a one-architect measurement studio: server-side tracking and CAPI setup, practised since 2019, 323 Fiverr reviews at 4.9/5, 240+ businesses tracked.'),
  P('/contact', 'Contact — SyncOps Studio', 'Contact SyncOps Studio: email the architect directly, use live chat, or order through Fiverr. What happens after you write, step by step.'),
  P('/case-studies', 'Case Studies — SyncOps Studio', "Documented repairs from real engagements: the problem, the diagnosis, the fix, and how it was proven. Plus the studio's public, verifiable review record."),
  P('/services', 'Services — SyncOps Studio', 'Every SyncOps Studio service on one page: server-side tracking and CAPI setup, analytics and pixel setup, AI app builds, ChatGPT Ads measurement, Deep Test and Measurement Assurance — fixed scope, published prices.'),
  P('/faq', 'FAQ — SyncOps Studio', 'Straight answers about server-side tracking with SyncOps Studio: ownership, pricing, timelines, migration, payments, refunds and privacy.'),
  P('/process', 'How We Work — SyncOps Studio', 'The SyncOps engagement process: written scoping and free audit, fixed-scope proposal, access checklist and start gate, build, verification on real traffic, and a handover with the keys.'),
  P('/for-agencies', 'For Agencies — SyncOps Studio', "White-label server-side tracking delivery for agencies: fixed published prices you can mark up, deliverables under your brand, everything built in your client's own accounts."),
  P('/pricing', 'Pricing — SyncOps Studio', 'Every SyncOps Studio package and price, in one place: fixed-scope, one-time engineering fees across server-side CAPI setup, analytics setup, app builds and ChatGPT Ads measurement.'),
  P('/quote', 'Get a Fixed Quote — SyncOps Studio', 'A shape the published packages do not describe — multi-store, agency roster, custom scope? Request a fixed quote, scoped from the same published rates, within one business day.'),
  P('/tools', 'Free Tracking Tools — SyncOps Studio', 'Free, ungated tools from SyncOps Studio: a lost-conversions calculator, an ecommerce UTM builder, and more — every estimate shows its formula.'),
  P('/tools/lost-conversions-calculator', 'Lost-Conversions Calculator — SyncOps Studio', 'Estimate how many conversions Safari, ad blockers and consent refusals hide from Meta, Google and TikTok — and what server-side tracking could recover.'),
  P('/tools/utm-builder', 'UTM Builder for Ecommerce — SyncOps Studio', 'Build GA4-clean campaign URLs with Shopify, Meta, Google and TikTok presets, lowercase enforcement, bulk mode and CSV export. Free, no sign-up.'),
  P('/tools/datalayer-validator', 'GA4 dataLayer Validator — SyncOps Studio', 'Paste a dataLayer.push and check your GA4 ecommerce events against Google’s specification — missing transaction IDs, string values, item errors — free, in your browser.'),
  P('/tools/tracking-checker', 'Website Tracking Checker — Lite — SyncOps Studio', 'Free Lite check of your site’s publicly visible tracking: GTM, GA4, Meta, TikTok and more — read from your homepage code and published GTM container, with the evidence shown.'),
  P('/tools/consent-mode-checker', 'Consent Mode v2 Checker & Generator — SyncOps Studio', 'Paste your consent snippet and check all four Consent Mode v2 signals — ad_storage, analytics_storage, ad_user_data, ad_personalization — or generate a correct default snippet. Free, in your browser.'),
  P('/tools/sgtm-cost-estimator', 'Server-Side GTM Cost Estimator — SyncOps Studio', 'What would server-side GTM hosting really cost you? Sessions in, an honest Stape vs Google Cloud Run comparison out — assumptions and sources printed. Free, no sign-up.'),
  P('/tools/signal-leakage-estimator', 'Signal Leakage Estimator — SyncOps Studio', 'Ad spend and reported ROAS in — an estimate of the revenue your ad platforms never report because browser pixels miss conversions to ITP, iOS privacy and ad blockers. The model is printed on the page. Free, no sign-up.'),
  P('/tools/pixel-auditor', 'Pixel Auditor — SyncOps Studio', 'Scan your own site’s public source for the pixels and tags it runs — found vs missing across 33 known signatures, with the gaps in plain words and the fix one click away. Plus the free Chrome extension for the full in-browser audit.'),
  P('/tools/og-preview-generator', 'Open Graph & Meta Tag Preview Generator — SyncOps Studio', 'Preview how your page looks when shared: Google, X, LinkedIn, Facebook, WhatsApp, Slack and Discord cards from the tags you type, plus copy-paste meta tags and plain-words checks. Free, in your browser — no crawl, no fetch.'),
  P('/tools/image-compressor', 'Image Compressor — SyncOps Studio', 'Choose a picture and download a smaller one — resized and recompressed in your browser, with the exact bytes before and after and plain-words checks. Free, no sign-up, nothing ever leaves your browser.'),
  P('/tools/robots-sitemap-generator', 'Robots.txt & Sitemap Generator — SyncOps Studio', 'Write the robots rules, paste your page addresses, and download robots.txt and sitemap.xml — with the cross-check that catches a page your sitemap lists and your robots rules block. Free, in your browser — list mode, never a crawl.'),
  P('/tools/drive-download-generator', 'Google Drive Direct-Download Generator — SyncOps Studio', 'Paste a Google Drive share link and get the direct download link — Docs, Sheets and Slides as export links, bulk up to 200, with the sharing checklist and warnings. Free, in your browser — a pure string rewrite, never a fetch.'),
  P('/tools/qr-generator', 'QR Code Generator — SyncOps Studio', 'Paste a link and download a static QR code — sized for print, with the scan-test guidance and the plain-words checks that say whether it will actually scan. Free, in your browser — never changes, never tracks scans.'),
  P('/reviews', 'Reviews — SyncOps Studio', 'What clients say about SyncOps Studio: a public 4.9/5 record across 323 Fiverr reviews, plus reviews from completed studio engagements.'),
  P('/notes', 'Field Notes — SyncOps Studio', 'Field notes from real tracking engagements: what broke, how it was diagnosed, and what fixed it — Meta CAPI, TikTok Events API, Microsoft Ads and more.'),
  P('/services/capi', 'Server-Side Tracking & CAPI Setup — SyncOps Studio', 'Server-side tagging and Conversions API setup for 7–9 figure e-commerce brands.', { service: 'Server-Side Tracking & CAPI Setup' }),
  P('/services/analytics', 'Analytics & Pixel Setup — SyncOps Studio', 'Web analytics and tracking-pixel setup across the major ad platforms.', { service: 'Analytics & Pixel Setup' }),
  P('/services/appdev', 'AI-Accelerated App Builds — SyncOps Studio', 'We build any app on demand to your requirements using AI-accelerated engineering.', { service: 'AI-Accelerated App Builds' }),
  P('/services/chatgpt-ads', 'ChatGPT Ads Measurement — SyncOps Studio', "ChatGPT Ads measurement for advertisers on OpenAI's new channel: the Measurement Pixel and server-side signal setup.", { service: 'ChatGPT Ads Measurement' }),
  P('/services/deep-test', 'Deep Test for AI-Built Apps — SyncOps Studio', 'A full independent audit for apps built with AI tools: every flow walked, database rules probed, a danger-ranked plain-words report.', { service: 'Deep Test for AI-Built Apps' }),
  P('/services/assurance', 'Measurement Assurance — SyncOps Studio', 'A monthly service retainer: every live event re-tested monthly in each platform\u2019s own test tools, drift flagged in plain words, small repairs included.', { service: 'Measurement Assurance' }),
  P('/services/pinterest-tracking', 'Pinterest Tag & Conversions API Setup — SyncOps Studio', 'Pinterest tag installation plus server-side Conversions API, deduplicated on one shared event_id and verified in Pinterest\u2019s own test tools. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Pinterest Tag & Conversions API Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/meta-tracking', 'Meta Pixel & Conversions API Setup — SyncOps Studio', 'Meta Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Events Manager. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.', { service: 'Meta Pixel & Conversions API Setup', crumbParent: { name: 'Server-Side Tracking & CAPI Setup', path: '/services/capi' } }),
  P('/services/tiktok-tracking', 'TikTok Pixel & Events API Setup — SyncOps Studio', 'TikTok pixel plus server-side Events API — the Purchase event fired from the completed order, deduplicated and verified in TikTok\u2019s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.', { service: 'TikTok Pixel & Events API Setup', crumbParent: { name: 'Server-Side Tracking & CAPI Setup', path: '/services/capi' } }),
  P('/services/snapchat-tracking', 'Snapchat Pixel & Conversions API Setup — SyncOps Studio', 'Snap Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Snapchat\u2019s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.', { service: 'Snapchat Pixel & Conversions API Setup', crumbParent: { name: 'Server-Side Tracking & CAPI Setup', path: '/services/capi' } }),
  P('/services/google-tracking', 'Google Ads & GA4 Tracking Setup — SyncOps Studio', 'GA4 and Google Ads conversion tracking through GTM — Enhanced Conversions, Consent Mode v2 and totals reconciled against real orders. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Google Ads & GA4 Tracking Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/microsoft-tracking', 'Microsoft Ads UET & Conversion Setup — SyncOps Studio', 'Microsoft Ads UET tag installation and conversion setup, verified firing clean — plus the documented account-reinstatement appeal method. Delivered under the published Analytics & Pixel Setup packages, from $590.', { service: 'Microsoft Ads UET & Conversion Setup', crumbParent: { name: 'Analytics & Pixel Setup', path: '/services/analytics' } }),
  P('/services/x-tracking', 'X (Twitter) Pixel & Conversions API Setup — SyncOps Studio', 'X pixel plus server-side Conversions API on shared event identifiers — each conversion counted once, delivered and verified. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.', { service: 'X (Twitter) Pixel & Conversions API Setup', crumbParent: { name: 'Server-Side Tracking & CAPI Setup', path: '/services/capi' } }),
  P('/services/reddit-tracking', 'Reddit Pixel & Conversions API Setup — SyncOps Studio', 'Reddit Pixel plus server-side Conversions API, deduplicated on one shared event_id and verified in Reddit\u2019s own test tools. Delivered under the published Server-Side Tracking & CAPI Setup packages, from $2,400.', { service: 'Reddit Pixel & Conversions API Setup', crumbParent: { name: 'Server-Side Tracking & CAPI Setup', path: '/services/capi' } }),
  P('/extensions', 'Chrome Extensions — SyncOps Studio', 'Free Chrome extensions from SyncOps Studio. Honest, local-first tools that show you what your tracking is actually doing — no data collected, ever.'),
  ...DEFAULT_EXTENSIONS
    .filter((e) => e.visibility.visible && !e.visibility.archived)
    .map((e) => P(`/extensions/${e.identity.slug}`, e.seo.title, e.seo.metaDescription, {
      crumbParent: { name: 'Extensions', path: '/extensions' },
      crumbName: e.identity.name,
    })),
  ...DEFAULT_EXTENSIONS
    .filter((e) => e.visibility.visible && !e.visibility.archived && e.privacyPolicy.enabled)
    .map((e) => P(`/privacy/${e.identity.slug}`, `Privacy Policy — ${e.identity.name} — SyncOps Studio`, e.privacyPolicy.summary, {
      crumbParent: { name: 'Extensions', path: '/extensions' },
      crumbName: `${e.identity.name} Privacy Policy`,
    })),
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
  ['x-twitter-pixel-capi-integration', 'X ads with a server-side memory: pixel + Conversions API, deduplicated', "From 2022 practice: an X advertiser's pixel was the only signal. How we added server-side Conversions API events on shared IDs, each conversion counted once.", '2026-12-01'],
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

/* Public monetization config per live extension (CONSOLE-SYSTEM-SPEC
 * §1), at the fixed URL the extension reads when a gated feature is
 * used or a key is activated: /api/ext-config/<slug>.json. Built here
 * from the CODE DEFAULTS (src/data/extMonetization.ts) — the shipped
 * state: no plans, enforcement off. Once the owner saves plans in the
 * console, Firestore holds the truth; the Cloudflare Worker
 * (ext-api-worker.js) serves this same shape live from Firestore, and
 * this static snapshot remains the build-time fallback. The shape
 * carries plan names + feature IDs only — NO prices, ever. */
for (const ext of DEFAULT_EXTENSIONS.filter(
  (e) => e.visibility.visible && !e.visibility.archived,
)) {
  const config = buildExtConfig(
    DEFAULT_EXT_PLANS,
    DEFAULT_EXT_FEATURES[ext.identity.slug] ?? { features: [], registryVersion: '' },
    ext.distribution.current_version,
  );
  const out = join(dist, 'api', 'ext-config', `${ext.identity.slug}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(config, null, 2));
  console.log(`ext config: /api/ext-config/${ext.identity.slug}.json`);
}

/* The homepage's route file is dist/index.html itself; its head meta
 * is already the homepage's own, so only the body snapshot is added. */
const homeHtml = injectBody(shell, homeBody(), '/')
  .replace(/<title>.*?<\/title>/, `<title>${esc(PAGE_SEO.home.title)}</title>`)
  .replace(/<meta name="description" content="[^"]*" \/>/,
    `<meta name="description" content="${escAttr(PAGE_SEO.home.description)}" />`);
if (!homeHtml.includes(`<title>${esc(PAGE_SEO.home.title)}</title>`)
  || !homeHtml.includes(`content="${escAttr(PAGE_SEO.home.description)}"`)) {
  throw new Error('prerender: homepage title/description missing from served HTML');
}
writeFileSync(join(dist, 'index.html'), homeHtml);
console.log('prerendered /');
console.log(`prerender-meta: ${routes.length} routes + home done`);
