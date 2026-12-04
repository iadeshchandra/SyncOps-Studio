/**
 * Extensions CMS — the record model.
 *
 * One record per extension, in five blocks + a store-listing mirror,
 * exactly the shape of the seed record the Pixel Auditor workstream
 * shipped (site-handoff/pixel-auditor-seed-record.json). Every public
 * surface — the /extensions hub, the /extensions/<slug> page, the
 * header mega menu, the sitemap and the prerender snapshots — renders
 * from these records (console saves in the `extensions` collection win
 * over these compiled-in defaults; see lib/extensions.ts).
 *
 * The four distribution switch fields (store_status, store_url,
 * current_version, zip_url) are the single source of truth for install
 * state: one console save flips every surface. While store_status is
 * not 'live', no store URL exists and none may be rendered anywhere.
 */

export type StoreStatus = 'pre-store' | 'in-review' | 'live';

/** Public visibility derived from the visibility block. */
export type ExtensionStatus = 'live' | 'hidden' | 'archived';

export interface ExtensionStep {
  n: number;
  title: string;
  body: string;
  screenshotRef?: string;
}

export interface ExtensionScreenshot {
  ref: string;
  filename: string;
  subject: string;
  alt: string;
  caption: string;
  /** e.g. 'pending-owner-chrome-capture' until a real capture exists. */
  status: string;
  /** Site URL of the real capture. Absent until one exists — a shot
   *  without a URL is never rendered (no placeholders, ever). */
  url?: string;
}

export interface ExtensionChangelogEntry {
  version: string;
  /** ISO date, or null until the release actually ships. */
  date: string | null;
  notes: string;
}

export interface ExtensionTroubleshooting {
  problem: string;
  fix: string;
}

export interface ExtensionFaq {
  q: string;
  a: string;
}

export interface ExtensionRecord {
  identity: {
    slug: string;
    name: string;
    tagline: string;
    shortDescription: string;
    /** Site asset path or URL for the product icon. */
    icon: string;
    version: string;
    browsers: string[];
    priceLabel: string;
    category: string;
  };
  visibility: {
    visible: boolean;
    archived: boolean;
    order: number;
    featured: boolean;
  };
  distribution: {
    store_status: StoreStatus;
    store_url: string | null;
    current_version: string;
    zip_url: string | null;
    github_repo_url: string | null;
    download_label: string;
    store_chip_text: string;
    /** ISO date the store_status last changed (stamped by the save
     *  path in lib/extensions.ts). The brief's in-review watcher reads
     *  this — the record's only honest clock for "how long has this
     *  been in review". Null when never changed since seeding. */
    store_status_changed_at: string | null;
    changelog: ExtensionChangelogEntry[];
  };
  pageContent: {
    hero: {
      headline: string;
      subline: string;
      coverageSummary: string;
    };
    installSteps: ExtensionStep[];
    useSteps: ExtensionStep[];
    funnelWalk: string;
    updateNote: string;
    removeLine: string;
    troubleshooting: ExtensionTroubleshooting[];
    honesty: {
      limits: string[];
      privacy: string[];
    };
    orderDoor: {
      headline: string;
      body: string;
      ctaLabel: string;
      url: string;
    };
    screenshots: ExtensionScreenshot[];
  };
  seo: {
    title: string;
    metaDescription: string;
    canonical: string;
    faq: ExtensionFaq[];
  };
  storeListingMirror: {
    name: string;
    shortDescription: string;
    longDescription: string;
    category: string;
    categoryFallback: string;
    language: string;
    audience: string;
    privacyDeclarations: {
      collectsUserData: boolean;
      summary: string;
      dataSoldToThirdParties: boolean;
      dataTransferredToThirdParties: boolean;
      dataUsedForUnrelatedPurposes: boolean;
      dataUsedForCreditworthinessOrLending: boolean;
    };
    permissionJustifications: { permission: string; justification: string }[];
    privacyPolicyUrl: string;
  };
  /** The extension's own privacy policy, composed in the console and
   *  rendered at /privacy/<slug>. The route exists only while
   *  `enabled` is true. `limitedUse` carries the verbatim Chrome Web
   *  Store Limited Use sentence — never paraphrased. Body strings use
   *  a light format: blank line = new paragraph, lines starting "- "
   *  are bullets, **bold** and `code` are honoured. */
  privacyPolicy: {
    enabled: boolean;
    updatedAt: string;
    summary: string;
    intro: string;
    limitedUse: string;
    sections: { heading: string; body: string }[];
  };
}

/* ------------------------------------------------------------------ */
/* Derived state                                                       */
/* ------------------------------------------------------------------ */

export function extensionStatus(rec: ExtensionRecord): ExtensionStatus {
  if (rec.visibility.archived) return 'archived';
  if (!rec.visibility.visible) return 'hidden';
  return 'live';
}

export function isLiveExtension(rec: ExtensionRecord): boolean {
  return extensionStatus(rec) === 'live';
}

/** The public page path for a record. */
export function extensionPath(rec: ExtensionRecord): string {
  return `/extensions/${rec.identity.slug}`;
}

export function slugifyExtension(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'extension'
  );
}

/** An empty record skeleton — the console's "New extension" start and
 *  the normaliser's merge base. */
export function blankExtension(order = 0): ExtensionRecord {
  return {
    identity: {
      slug: '',
      name: '',
      tagline: '',
      shortDescription: '',
      icon: '',
      version: '1.0.0',
      browsers: ['Chrome'],
      priceLabel: 'Free',
      category: '',
    },
    visibility: { visible: false, archived: false, order, featured: false },
    distribution: {
      store_status: 'pre-store',
      store_url: null,
      current_version: '1.0.0',
      zip_url: null,
      github_repo_url: null,
      download_label: 'Download the extension (.zip)',
      store_chip_text: 'Store listing in preparation',
      store_status_changed_at: null,
      changelog: [],
    },
    pageContent: {
      hero: { headline: '', subline: '', coverageSummary: '' },
      installSteps: [],
      useSteps: [],
      funnelWalk: '',
      updateNote: '',
      removeLine: '',
      troubleshooting: [],
      honesty: { limits: [], privacy: [] },
      orderDoor: { headline: '', body: '', ctaLabel: '', url: '/services/deep-test' },
      screenshots: [],
    },
    seo: { title: '', metaDescription: '', canonical: '', faq: [] },
    storeListingMirror: {
      name: '',
      shortDescription: '',
      longDescription: '',
      category: '',
      categoryFallback: '',
      language: 'English',
      audience: '',
      privacyDeclarations: {
        collectsUserData: false,
        summary: '',
        dataSoldToThirdParties: false,
        dataTransferredToThirdParties: false,
        dataUsedForUnrelatedPurposes: false,
        dataUsedForCreditworthinessOrLending: false,
      },
      permissionJustifications: [],
      privacyPolicyUrl: '',
    },
    privacyPolicy: {
      enabled: false,
      updatedAt: '',
      summary: '',
      intro: '',
      limitedUse: '',
      sections: [],
    },
  };
}

/* ------------------------------------------------------------------ */
/* Code-default records                                                */
/* ------------------------------------------------------------------ */

/**
 * The Pixel Auditor record — converted field-for-field from the seed
 * record (site-handoff/pixel-auditor-seed-record.json, itself sourced
 * from content pack v2 + store/STORE-LISTING.md + manifest.json).
 * Integrator mappings, per the seed notes:
 *  - identity.icon: the seed's package-relative 'icons/icon128.png'
 *    is embedded as a base64 data URI of that exact file's bytes
 *    (the repo's push channel cannot carry binary assets; the
 *    console can replace it with a hosted URL at any time).
 *  - distribution.zip_url / github_repo_url were filled only after
 *    the live Release / repo was verified (2026-12-04, extension
 *    chat handoff, both URLs read back 200) — never constructed.
 *    store_url stays null until the store listing is actually
 *    public. While zip_url is null the page renders NO download
 *    button (a button to a 404 is worse than none).
 *  - The seed's *_note annotation fields are integrator instructions,
 *    not record data; they live in SEED-RECORD-NOTES.md, not here.
 */
export const PIXEL_AUDITOR_EXTENSION: ExtensionRecord = {
  identity: {
    slug: 'pixel-auditor',
    name: 'SyncOps Pixel Auditor',
    tagline: 'See which ad pixels are really on this page',
    shortDescription:
      'Audit every pixel & tag on a page — 30+ platforms, duplicates & events, plus funnel-walk coverage. Honest about CAPI limits.',
    icon: 'data:image/png;base64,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',
    version: '3.2.0',
    browsers: ['Chrome'],
    priceLabel: 'Free',
    category: 'Developer Tools',
  },
  visibility: {
    visible: true,
    archived: false,
    order: 1,
    featured: true,
  },
  distribution: {
    store_status: 'pre-store',
    store_url: null,
    current_version: '3.2.0',
    zip_url:
      'https://github.com/iadeshchandra/syncops-pixel-auditor/releases/download/v3.2.0/syncops-pixel-auditor-v3.2.0.zip',
    github_repo_url: 'https://github.com/iadeshchandra/syncops-pixel-auditor',
    download_label: 'Download the extension (.zip)',
    store_chip_text: 'Store listing in preparation',
    store_status_changed_at: null,
    changelog: [
      {
        version: '3.2.0',
        date: '2026-12-05',
        notes:
          'Console-Controlled Feature Flags (dormant). Internal groundwork only: the extension now carries a feature-ID registry and an entitlement reader whose plans, prices and rules live entirely in the studio console — nothing is hardcoded, nothing about behaviour, pricing or the interface changes, and every feature remains free for everyone.',
      },
      {
        version: '3.1.1',
        date: '2026-12-04',
        notes:
          'Privacy & Fairness Fixes. Saved history and reports now strip event parameter values before storage (names and shapes only). Health score fairness: no Consent Mode deduction on pages without Google tags, and a tag proven blocked can no longer be scored as fired-while-denied. Store listing and privacy package rebuilt for submission.',
      },
      {
        version: '3.1.0',
        date: '2026-12-04',
        notes: 'Blocked-state detection (present but not running) + studio credit pack.',
      },
      {
        version: '3.0.0',
        date: '2026-12-04',
        notes:
          'The Complete Extension: tech-stack profiler (261 technologies) + side panel workspace, live event watcher, cross-page ID consistency, reject-all consent test, duplicate explainer, Shopify checkout-era check, Tag Gateway + Enhanced Conversions detection, PII privacy scan, JSON-LD sanity, dataLayer timeline, fix-steps library, journey templates, re-check reminders, validator links, dark mode, history import/export.',
      },
      {
        version: '2.1.0',
        date: '2026-12-04',
        notes:
          'Wave 1 Quality & Proof: payload validator, Consent Mode v2 decoder, health score with published rubric, local history + before/after diff, white-label client report, CSV/JSON export, dedup readiness, can\'t-see checklist.',
      },
      {
        version: '2.0.0',
        date: '2026-12-04',
        notes:
          'First public release. 33-signature audit across six families with three-signal detection (page globals, loader scripts, page resource log), exact pixel and container IDs, duplicate and multiple-ID warnings, standard events observed, unidentified third-party scripts listed by hostname, and the funnel walk with its platforms × funnel-events coverage matrix. Browser-side only — cannot see server-side Conversions API, and says so on its face.',
      },
    ],
  },
  pageContent: {
    hero: {
      headline: 'See which pixels and tags are really on your page — in one click.',
      subline:
        'Pixel Auditor inspects the page you are looking at, in your own browser, and reports the browser tags that are actually installed — across 33 known signatures, with exact IDs, duplicates flagged, and the events each tag genuinely saw. Then it walks your whole funnel and shows you the coverage matrix.',
      coverageSummary:
        '33 known signatures in six families — Ad platforms 14 (Meta, Google Ads & GA4, TikTok, Pinterest, Snapchat, Reddit, Bing UET / Microsoft Ads, X / Twitter, LinkedIn Insight, Quora, Taboola, Outbrain, Criteo, Amazon Ads) · Analytics 7 (Segment, Adobe Analytics / Launch, Matomo, Plausible, Mixpanel, Amplitude, Heap) · Tag managers 1 (Tealium — plus Google Tag Manager containers, detected as infrastructure, not counted in the 33) · Experience & CRM 5 (Klaviyo, Microsoft Clarity, Hotjar, FullStory, HubSpot) · Consent 3 (OneTrust, Cookiebot, Usercentrics) · Chat 3 (Tawk.to, Intercom, Crisp). Free · Chrome · No account, no sign-up, nothing collected. Plus a tech-stack profiler: 261 technologies recognised from our own fingerprint set — store platforms, themes, apps, payment and analytics tools — shown beside the pixel audit in the side panel.',
    },
    installSteps: [
      {
        n: 1,
        title: 'Download the ZIP and unzip it.',
        body: "You get one folder. Keep it somewhere it can stay — Chrome loads the extension from this folder, so don't delete or move it afterwards.",
        screenshotRef: 'I-1',
      },
      {
        n: 2,
        title: 'Open chrome://extensions',
        body: "Type or paste chrome://extensions into Chrome's address bar and press Enter.",
        screenshotRef: 'I-2',
      },
      {
        n: 3,
        title: 'Turn on Developer mode (top-right)',
        body: 'Use the Developer mode toggle at the top right of that page.',
        screenshotRef: 'I-3',
      },
      {
        n: 4,
        title: 'Click “Load unpacked” and select the folder that contains manifest.json',
        body: 'The Load unpacked button appears once Developer mode is on. In the folder picker, select the unzipped folder — the one that contains manifest.json.',
        screenshotRef: 'I-4',
      },
      {
        n: 5,
        title: 'Pin the icon',
        body: "Click the puzzle-piece icon on Chrome's toolbar, then the pin next to SyncOps Pixel Auditor, so it's always one click away.",
        screenshotRef: 'I-5',
      },
    ],
    useSteps: [
      {
        n: 1,
        title: 'Open any page',
        body: 'Your store, a product page, a checkout, any site you want to check.',
      },
      {
        n: 2,
        title: 'Click the Pixel Auditor icon',
        body: "On Chrome's toolbar (you pinned it in step 5 of the install — it's the green pulse).",
      },
      {
        n: 3,
        title: 'Click “Audit this page.”',
        body: 'You get the result on the spot: found or missing for every known tag, the exact pixel and container IDs installed (GA4 and Google Ads IDs reported separately, never lumped together), the standard events observed on the page — only the ones that genuinely fired — warnings that matter (including the same pixel installed twice), unidentified third-party scripts listed by hostname, and which signals proved each tag. One click on Copy audit report copies the whole audit as plain text.',
      },
    ],
    funnelWalk:
      "The funnel walk — the whole journey, not one page. In the popup's Funnel walk box: type a domain and click Start funnel walk (Chrome asks for permission for that domain only — allow it); walk the funnel like a buyer — home, product, cart, checkout — with every page audited as it loads; then click Stop & build report. You get a coverage matrix — platforms × funnel events — showing exactly which platform saw your AddToCart, and which never saw your Purchase. Stopping the walk removes the recording scripts and the domain permission. Steps you did not visit are not audited — and the report says so. The walk report copies as plain text too, matrix included.",
    updateNote:
      'How updates reach you depends on how you installed. From the Chrome Web Store: nothing to do — Chrome updates the extension automatically. From the direct download: direct installs don\'t auto-update. When a new version is released, updating takes a minute: (1) download the new ZIP (the button in the Install section always serves the current version) and unzip it; (2) open chrome://extensions and remove the old install — click Remove on the SyncOps Pixel Auditor card; (3) click Load unpacked and select the new folder — the one that contains manifest.json. The popup carries a small version line — “v3.2.0 — check for updates” — that links back to the extension page; if the version shown on the page is higher than the one in your popup, an update is waiting.',
    removeLine:
      'To remove Pixel Auditor, open chrome://extensions, find SyncOps Pixel Auditor, and click Remove — it collected nothing while it was installed, so there is nothing left behind to clean up.',
    troubleshooting: [
      {
        problem: "The folder won't select — or Chrome says the folder is invalid",
        fix: 'You picked the wrong folder. Load unpacked needs the folder that contains manifest.json — not the .zip file itself, and not a folder one level above or below it. Unzip the download first, open the unzipped folder, and check you can see manifest.json inside it; then select that folder.',
      },
      {
        problem: 'Chrome shows a Developer-mode extension warning when it starts',
        fix: "That's normal for direct installs. Chrome reminds you that an extension loaded through Developer mode is installed — it is not an error, and nothing is wrong with the extension. You can dismiss it. The Chrome Web Store version doesn't show this warning.",
      },
      {
        problem: 'There is no Developer mode toggle',
        fix: "You're not on desktop Chrome. The toggle exists only in Chrome on a computer — it isn't there on a phone or tablet, and on a managed work computer your IT admin may have switched Developer mode off entirely. Use a personal computer, or — once its listing is live — install from the Chrome Web Store instead, which needs no Developer mode.",
      },
    ],
    honesty: {
      limits: [
        'This auditor sees browser-side pixels on the page — in a single-page audit, and on the pages you visit during a funnel walk.',
        "The server-side half — Conversions API — cannot be seen from a browser. It is verified inside each platform's own test tools. Any tool that claims to confirm your CAPI from a browser scan is guessing; this one tells you so on its face.",
        'It also cannot see pixels inside cross-origin iframes, or events that fire after you click Audit. Events listed are the ones observed during your visit or walk — steps you did not visit are not audited.',
      ],
      privacy: [
        "Audits run only when you click. Funnel-walk recordings live in your browser's session storage, on your machine only, and disappear when you stop the walk or close the browser.",
        'No data is collected, nothing is sent anywhere — the extension makes no network calls at all — and there is nothing to sign up for.',
      ],
    },
    orderDoor: {
      headline: 'Want the server-side half checked properly?',
      body: "Pixel Auditor covers the browser side, honestly and for free. The server-side half — Conversions API — can't be seen from a browser at all; checking it properly means verifying it inside each platform's own test tools, as a structured audit, with the findings in writing. That is the Deep Test.",
      ctaLabel: 'Get the server-side half checked → Deep Test',
      url: '/services/deep-test',
    },
    screenshots: [
      {
        ref: 'H-1',
        filename: 'pixel-auditor-hero-full-result.webp',
        subject: 'test/fixture.html audited: “7 of 7 channels found”, all seven rows with IDs, events and signal chips',
        alt: 'Pixel Auditor popup showing all seven core channels found on a test page, with pixel IDs, events and detection signals',
        caption: 'Every core channel on one page — found, with its ID and the events it saw. Test page with sample IDs.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'H-2',
        filename: 'pixel-auditor-hero-coverage-matrix.webp',
        subject: 'Finished walk report on a real store funnel: platforms × events grid with ✓ and — cells + legend',
        alt: 'Pixel Auditor funnel-walk coverage matrix — platforms as rows, funnel events as columns, ticks where each platform saw each event',
        caption: 'The coverage matrix: which platform saw your AddToCart — and which never saw your Purchase.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'I-1',
        filename: 'pixel-auditor-install-1-download-unzip.webp',
        subject: 'The downloaded ZIP and the unzipped folder beside it, with manifest.json visible inside the folder',
        alt: 'The downloaded Pixel Auditor ZIP unzipped, showing the folder that contains manifest.json',
        caption: 'Step 1 — Download the ZIP and unzip it. The folder you\'ll select is the one containing manifest.json.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'I-2',
        filename: 'pixel-auditor-install-2-extensions-page.webp',
        subject: "Chrome at chrome://extensions, address bar showing the URL",
        alt: "Chrome's extensions page, opened by typing chrome://extensions in the address bar",
        caption: "Step 2 — Open chrome://extensions in Chrome's address bar.",
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'I-3',
        filename: 'pixel-auditor-install-3-developer-mode.webp',
        subject: 'The Developer mode toggle at the top right of chrome://extensions, switched on',
        alt: "The Developer mode toggle at the top right of Chrome's extensions page, switched on",
        caption: 'Step 3 — Turn on Developer mode, top-right.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'I-4',
        filename: 'pixel-auditor-install-4-load-unpacked.webp',
        subject: 'The Load unpacked button (visible after Developer mode) and/or the folder picker with the unzipped folder selected',
        alt: 'Clicking Load unpacked and selecting the unzipped Pixel Auditor folder',
        caption: 'Step 4 — Click “Load unpacked” and select the folder that contains manifest.json.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'I-5',
        filename: 'pixel-auditor-install-5-pin-icon.webp',
        subject: 'Chrome\'s puzzle-piece extensions menu open, the pin next to SyncOps Pixel Auditor being clicked / the pulse icon pinned on the toolbar',
        alt: 'Pinning the SyncOps Pixel Auditor icon to Chrome\'s toolbar from the extensions menu',
        caption: 'Step 5 — Pin the icon, so the auditor is always one click away.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'U-1',
        filename: 'pixel-auditor-use-duplicate-warning.webp',
        subject: 'test/fixture.html audited, Meta row showing the amber “installed twice” warning',
        alt: 'Pixel Auditor warning that the same Meta pixel is installed twice on the page',
        caption: 'The same pixel installed twice — a common cause of double-counted conversions — flagged on the spot. Test page with sample IDs.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'U-2',
        filename: 'pixel-auditor-use-beacon-only.webp',
        subject: 'test/fixture-network.html audited: pixels found from the resource log alone, only the network chip lit; “Also found on this page” groups; unidentified-scripts section',
        alt: 'Pixel Auditor detecting pixels from network beacons alone, plus other tags found and unidentified scripts listed by hostname',
        caption: 'No page global? Beacons in the page\'s own resource log still prove these pixels fired.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'U-3',
        filename: 'pixel-auditor-use-walk-recording.webp',
        subject: 'Popup mid-walk on syncopsstudio.web.app: “Recording on syncopsstudio.web.app — 3 pages captured” + page list',
        alt: 'Pixel Auditor popup recording a funnel walk, showing three pages captured so far',
        caption: 'Walking a funnel: every page is audited as it loads, on that domain only.',
        status: 'pending-owner-chrome-capture',
      },
      {
        ref: 'U-4',
        filename: 'pixel-auditor-use-copied-report.webp',
        subject: 'Popup beside a text editor with the pasted plain-text walk report: matrix table + honesty line visible (optional, recommended in the pack)',
        alt: 'The plain-text audit report copied from Pixel Auditor, pasted into a text editor',
        caption: 'One click copies the whole audit as plain text — ready to send to your developer.',
        status: 'pending-owner-chrome-capture',
      },
    ],
  },
  seo: {
    title: 'SyncOps Pixel Auditor — Chrome Extension | SyncOps Studio',
    metaDescription:
      'Free Chrome extension that audits 33 pixel & tag signatures on any page — IDs, duplicates, events — plus a funnel-walk coverage matrix. Collects no data.',
    canonical: '/extensions/pixel-auditor',
    faq: [
      {
        q: 'Is Pixel Auditor free?',
        a: 'Yes. It is a free extension from SyncOps Studio, with no account and no sign-up.',
      },
      {
        q: "Why isn't it in the Chrome Web Store yet?",
        a: 'The listing is being prepared for submission. Until it is approved, the extension is offered as a direct download with a manual Developer-mode install (about a minute, steps on this page). When the Store listing is live, a one-click Add to Chrome button will appear here.',
      },
      {
        q: 'Does it collect my browsing data?',
        a: 'No. Audits run locally in your browser; funnel-walk recordings stay in your browser\'s session storage and are deleted when the walk stops or the browser closes. Nothing is transmitted. Full details: the privacy policy (/privacy/pixel-auditor).',
      },
      {
        q: 'Can it check my Conversions API (CAPI)?',
        a: 'No — and no browser extension can. CAPI is server-side; it is verified inside each platform\'s own test tools. Pixel Auditor says so on its face, and the Deep Test exists for that half.',
      },
      {
        q: 'Why does a pixel I installed show as “not found”?',
        a: "The three most common honest reasons: it loads inside a cross-origin iframe (invisible to the auditor), it fires only on an action or page you didn't visit during the audit/walk, or it is loaded in a form the signature library doesn't recognise yet — in which case it will usually appear under Unidentified third-party scripts.",
      },
      {
        q: 'What is the funnel walk?',
        a: 'A recording mode: grant permission for one domain, browse its funnel like a buyer, and get a matrix of which platforms observed which funnel events — so you can see, for example, a platform that never saw a Purchase.',
      },
    ],
  },
  storeListingMirror: {
    name: 'SyncOps Pixel Auditor',
    shortDescription:
      'Audit every pixel & tag on a page — 30+ platforms, duplicates & events, plus funnel-walk coverage. Honest about CAPI limits.',
    longDescription:
      'See which pixels and tags are really on your page — in one click.\n\nSyncOps Pixel Auditor inspects the page you are looking at and reports the browser tags that are actually installed, across 33 known signatures in six families: Ad platforms — Meta (fbq), Google Ads & GA4 (gtag), TikTok (ttq), Pinterest (pintrk), Snapchat (snaptr), Reddit (rdt), Bing UET (uetq), X/Twitter, LinkedIn Insight, Quora, Taboola, Outbrain, Criteo, Amazon Ads · Analytics — Segment, Adobe Analytics / Launch, Matomo, Plausible, Mixpanel, Amplitude, Heap · Tag managers — Google Tag Manager containers, Tealium · Experience & CRM — Klaviyo, Microsoft Clarity, Hotjar, FullStory, HubSpot · Consent — OneTrust, Cookiebot, Usercentrics · Chat — Tawk.to, Intercom, Crisp.\n\nDetection combines three signals — the page globals a library sets, the script URLs it loads from, and the requests visible in the page\'s own resource log — so a pixel is caught even when a tag manager wraps its global. Every result shows which signals proved it.\n\nFor every tag it shows: found or missing, so you can see your coverage at a glance; the exact pixel and container IDs installed — GA4 and Google Ads IDs are reported separately, never lumped together; the standard events observed on the page — PageView, ViewContent, AddToCart, InitiateCheckout, AddPaymentInfo, Purchase, Lead, CompleteRegistration, Search — only the ones that genuinely fired; warnings that matter — the same pixel installed twice (a common cause of double-counted conversions), or several different pixels on one channel; and unidentified third-party scripts, listed by hostname — loaded by the page but not in our signature library. We list them; we never guess what they are.\n\nNew — the funnel walk. Type a domain, grant permission for that domain only, and walk the funnel like a buyer: home, product, cart, checkout. Every page is audited as it loads, and at the end you get a coverage matrix — platforms × funnel events — showing exactly which platform saw your AddToCart and which never saw your Purchase. Stopping the walk removes the recording scripts and the domain permission. Steps you did not visit are not audited, and the report says so.\n\nOne click copies a plain-text audit report — single page or full walk — that you can send to your developer or your tracking specialist.\n\nWhat this auditor honestly cannot do: it sees browser-side pixels only. The server-side half — Conversions API — cannot be seen from a browser; it is verified inside each platform\'s own test tools. The auditor says so on its face, and points you to a Deep Test if you want that half checked properly.\n\nPrivate by design: audits run only when you click. Funnel-walk recordings live in your browser\'s session storage, on your machine only, and disappear when you stop the walk or close the browser. No data is collected, nothing is sent anywhere, and there is nothing to sign up for.\n\nBuilt by SyncOps Studio — a server-side tracking practice. You hire the architect, not a server.',
    category: 'Developer Tools',
    categoryFallback: 'Productivity',
    language: 'English',
    audience:
      'Store owners, media buyers, and tracking/analytics implementers who need to know what is actually installed on a page — and across a whole funnel — before trusting its numbers.',
    privacyDeclarations: {
      collectsUserData: false,
      summary:
        "No data is collected or transmitted. Audits run locally in the user's browser. The only thing ever written down is the user's own funnel-walk recording, kept in the browser's session storage on the user's own machine so the popup can show progress and build the final report; it is deleted when the walk is stopped or discarded, and the browser clears session storage when it closes. The extension has no server and no analytics.",
      dataSoldToThirdParties: false,
      dataTransferredToThirdParties: false,
      dataUsedForUnrelatedPurposes: false,
      dataUsedForCreditworthinessOrLending: false,
    },
    permissionJustifications: [
      {
        permission: 'activeTab',
        justification:
          'Grants temporary access to the one tab the user is viewing, only after the user opens the popup and clicks "Audit this page". No standing access to any site.',
      },
      {
        permission: 'scripting',
        justification:
          'Two user-triggered uses: (1) inject the read-only detector into the active tab for a single-page audit; (2) during a funnel walk, register that same detector as a content script for the ONE domain the user typed, and unregister it when the walk stops. Nothing is modified on any page.',
      },
      {
        permission: 'storage',
        justification:
          'Session storage only (chrome.storage.session): holds the funnel-walk state and the per-page audit summaries while a walk is recording, so the popup can show progress and build the coverage-matrix report. Cleared when the walk stops or the browser closes. No local storage, no sync, nothing transmitted.',
      },
      {
        permission: 'optional_host_permissions (http://*/*, https://*/*)',
        justification:
          'No host permission is held by default. When the user starts a funnel walk, the extension requests access to only the domain they typed (plus its www/apex twin) via chrome.permissions.request, registers the audit scripts for that domain alone, and removes the permission when the walk stops or is discarded. No host_permissions are requested in the manifest; no tabs, webRequest, or persistent background service worker is used; the extension has no remote code — every line ships inside the package.',
      },
    ],
    privacyPolicyUrl: '/privacy/pixel-auditor',
  },
  privacyPolicy: {
    enabled: true,
    updatedAt: "2026-12-04",
    summary:
      "Reads locally, transmits nothing. The extension reads the page you ask it to audit — inside your browser, at the moment you ask — and stores audit history only on your own device, with event parameter values stripped before anything is saved. It has no server, makes no network calls, and has no accounts.",
    intro:
      "SyncOps Pixel Auditor is a Chrome extension built by SyncOps Studio. It audits the tracking tags on a web page at the user's request. This policy explains exactly what the extension reads, what it stores, and what it never does.",
    limitedUse:
      "The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.",
    sections: [
      {
        heading: "What the extension reads",
        body: "When you click \"Audit this page\", the extension reads the page you are viewing — its scripts, the page globals its libraries set, and the entries in the page's own resource log — to identify which tracking tags are installed and which events they fired. During a funnel walk, it reads each page you visit on the one domain you authorised, in the same way. During a live watch, it observes the names of tracking events fired as you interact with the page. The extension also reads cookie **names** (never cookie values) on an audited page, because some technologies are identifiable only by the cookies they set.\n\nAll of this reading happens **locally, in your browser, at the moment you ask for it**. The extension reads no page you have not asked it to audit.",
      },
      {
        heading: "What the extension stores — on your device only",
        body: "- **Audit history.** If you run audits, the results — the page URL, the tags and IDs found, the events observed, and the checks' outcomes — are stored in your browser's local storage so you can compare audits over time. **Event parameter values are stripped before anything is stored**: field names and shapes are kept, values are not. History is capped at 50 entries.\n- **Working data for the walk and the watcher.** Funnel-walk recordings, the live-watch event stream (event names only, never values) and the consent-test baseline are kept in your browser's session storage and are cleared when the walk stops or the browser closes.\n- **Your settings.** Your report branding (the name shown on client reports), your theme choice, and any re-check reminders you set are stored in local storage. Reminders are checked only when you open the extension; the extension does not monitor sites in the background.\n- **Exports and imports.** You may export your history or an audit to a file, or import a history file, from the side panel. That file is created and read only when you click; it goes where you save it and nowhere else.",
      },
      {
        heading: "What the extension never does",
        body: "- It **transmits nothing**. The extension has no server, makes no network calls, and contains no analytics or tracking of its own. Its tag and technology definitions are data files inside the package, updated only through Chrome Web Store releases.\n- It **never sells** user data, and never shares it with any third party — there is no transfer of any kind.\n- It never uses data for purposes unrelated to the audit, and never for creditworthiness or lending purposes.\n- It has **no accounts and no sign-up**.\n- If a page's own event parameters contain personal data (such as an email address a store sent to an ad platform), the extension's finding reports the **field name only**. Values are never shown, and are stripped before anything is saved.",
      },
      {
        heading: "Permissions and site access",
        body: "The extension uses the Chrome permissions `activeTab`, `scripting`, `storage`, `sidePanel` and `contextMenus`, each explained in plain words in the Chrome Web Store listing. It holds no standing access to any website: a single-page audit uses temporary access to the tab you are viewing, and a funnel walk asks Chrome for access to the one domain you type (plus its www/apex twin) and removes that access when the walk stops.",
      },
      {
        heading: "Retention and deletion",
        body: "Locally stored data stays in your browser **until you delete it**. You can clear audit history from inside the extension at any time, and removing the extension removes everything it stored. Session-storage working data is cleared by the browser when it closes.",
      },
      {
        heading: "Changes to this policy",
        body: "If a future version changes any behaviour described here, this page will be updated and the change will be disclosed in the extension's store listing before or with that version's release.",
      },
      {
        heading: "Contact",
        body: "SyncOps Studio — https://syncopsstudio.web.app\n\nQuestions about this policy or the extension's data behaviour can be sent through the contact route on that site.",
      },
    ],
  },
};

export const DEFAULT_EXTENSIONS: ExtensionRecord[] = [PIXEL_AUDITOR_EXTENSION];
