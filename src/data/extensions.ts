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
    icon: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAF20lEQVR42u1dvapTQRDecw4JJiZ4ozEKgkYQFBRFsNAulVgKNpYpbYS0t4uNYBXEys4X8AGs0vkCPkAeIY8QmRMPN9787e7Z3ezsfAvTXnLn+3Zm9pvZPUr5XFkxzPLWOCs607zRm5fWvLWCHbB/fiKfke/Ih4rTyvLmKCu6s7zRXwBQV6ToL8in5NtYYT/LivYEoIciQ3tCPo8E+M40bw6WACe0DZbk+5MRgfITgI+ECFQrhNz1KObiLB69RwMqQrDrY48GngrFdciHkzmY85RQVvhwLC8SlCcFgA8SIOwjHdQo+ODANEhgXBhmZ6j20zodGB0Rcc5PVSdA3kc9gNCPVHDgyEeNHTgq7aMhNZCw+xEFIPhAILpU+WOYQ9JQCUQfiEOjjfDfncEp0tJAd4bwjzSwHt2GQ2RaOXIO5U+4MgjxR7gohMaP8AYRCCCdAHCE7EIQTgAB4AgQIB27Mny4uvbqZWkAWBABbr57s3r668vqxZ/v/9n9zx9KUgDshAnw4NtkC/hNe/776+r66xEAT5EAtMMPgb9JgqtPngH0lAhAeV4H/Moe/TgH6CkRQHf3bxrqgYQIQGHdlAC3x28BfAoEoKLOFHykgYQIYBP+K2vcuAfwOROAALQFn4w0A4DPmAAEYB0CUPQA+IwJcEz40dEEAD5TAtQN/5VBGWRKgLrhv7K752MQgCMB6ob/yqhxBAIwIwCpeC7Arwy9AWYEIBXPJQGgCjIjwOOfn5wSgP4eCCA0/KM5xIwArsM/VEFmBHAd/iujUwUIIDT8VwYCRG4k2vgkgGRVkAUBdk37ujTJzaHoCUBijU/wpTeHlPTwL10VVNLDv/TmkJIe/qWrglEToM7cH1TBBAhgM/ZdhXM0h5gTwHbsm0K5beqQODKuUgv/1S62LR6ljYyr1MJ/lcdt04C05pBKLfzbXhyVqgpqEYB2Fe0oXx05XxM+NlHEVBWkiEG1Qyw+IIwIK90TjdL5B23DcWi7nL9t6wid5hAVmjFvCMJMJ52pECPYIWxXX9/29x9TBYloXDbFMRKoFP7Jff+o7SWSYyPjoQWqupHg0MlGhR7BChX+694j2Ncc8j2cEqI20iJATIVNnbEuWyLvc1qo7qRLOyRwJUGAQ3nOdsfuag5xS4siCHAsx9UZKL18lLrz8T078K0JwKXQ0RFuXKmCoWYTQvpIuXqC7VSm8ySsbXNos7bgdCQ28ZHifNwxmem33b2+7yWcOkKqY4JHrLUAAWLSuaujCnKJhrty/zEfafUCqPiJpfql30G/J1SDiYjD6URk6iNlOqNXPcV+KqvT+bJ1pi0QBEJo/5hON4v6YISr10VcHU8xD8D0fSHd3Y+BkERfGEtpwljcN4NCHOc4TRWJI0CILien+wXiCOD7thG30XKRn43zqelz+1qZSAL46ulzfHxSJAF8Sbsc7xSI/XKoa2mb69OzYgngutPJRfgBATyoglxkXxDAkyrI+TqZ6K+Hu2oOcX5YQjQBXKiC3C+TiiaAi0se3D9TL5oAdZtDKbwoIp4AdVTBFB6TEE8A2+ZQKt8cEk8A2+ZQKk/JgAAWqiBn4WebAI3eXDoBTE8DXGXfLWv05iCAoSaQ1JOyRICs6ExBAD0S6Ny04WSEvcry1hjg738RjQpEkoy5Cz47CZC3xkplxRDAC/1YRFYMFa280V/AIcKs0V+oamVFdwanyDLC/IIAeXMEpwgjQN4cqc2FNCA0/F+kgfYEzpES/tsTtb2ys7w5WMJBqdtgSVirXQuikITd35mq/QtRQOzuvzgRQBlMt/In5U9joUGUYuXfmyv9hVQgLvRvpwKIQ8mKPvokQD0gJu/vJQEEotQEH5AA4CMdIOzbkYAKQ5wOYq72rQs+oyMidIJIz/mGR736KQHRII5d7ynk60SDdQMJRDgJ8GVjJ+CuP0yE9gRDJWGGOdYVfhTA7y4UyxlDkMEx6N1ZgALPNRuKIeWnMk1Q4YjiUauYIyOflbm9Gt32tP4C/lFzZRfHoRwAAAAASUVORK5CYII=',
    version: '3.3.1',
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
    current_version: '3.3.1',
    zip_url:
      'https://github.com/iadeshchandra/syncops-pixel-auditor/releases/download/v3.3.1/syncops-pixel-auditor-v3.3.1.zip',
    github_repo_url: 'https://github.com/iadeshchandra/syncops-pixel-auditor',
    download_label: 'Download the extension (.zip)',
    store_chip_text: 'Store listing in preparation',
    store_status_changed_at: null,
    changelog: [
      {
        version: '3.3.1',
        date: '2026-12-05',
        notes:
          'New logo: the tag-and-lens mark — a navy tag with an emerald lens and a 2×2 pixel grid — across the toolbar icons (16/32/48/128) and the popup and panel headers. No behaviour change.',
      },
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
      'How updates reach you depends on how you installed. From the Chrome Web Store: nothing to do — Chrome updates the extension automatically. From the direct download: direct installs don\'t auto-update. When a new version is released, updating takes a minute: (1) download the new ZIP (the button in the Install section always serves the current version) and unzip it; (2) open chrome://extensions and remove the old install — click Remove on the SyncOps Pixel Auditor card; (3) click Load unpacked and select the new folder — the one that contains manifest.json. The popup carries a small version line — “v3.3.1 — check for updates” — that links back to the extension page; if the version shown on the page is higher than the one in your popup, an update is waiting.',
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
      'See which pixels and tags are really on your page — in one click.\n\nSyncOps Pixel Auditor inspects the page you are looking at and reports the browser tags that are actually installed, across 33 known signatures in six families: Ad platforms — Meta (fbq), Google Ads & GA4 (gtag), TikTok (ttq), Pinterest (pintrk), Snapchat (snaptr), Reddit (rdt), Bing UET (uetq), X/Twitter, LinkedIn Insight, Quora, Taboola, Outbrain, Criteo, Amazon Ads · Analytics — Segment, Adobe Analytics / Launch, Matomo, Plausible, Mixpanel, Amplitude, Heap · Tag managers — Google Tag Manager containers, Tealium · Experience & CRM — Klaviyo, Microsoft Clarity, Hotjar, FullStory, HubSpot · Consent — OneTrust, Cookiebot, Usercentrics · Chat — Tawk.to, Intercom, Crisp.\n\nDetection combines three signals — the page globals a library sets, the script URLs it loads from, and the requests visible in the page\'s own resource log — so a pixel is caught even when a tag manager wraps its global. Every result shows which signals proved it.\n\nFor every tag it shows: found or missing, so you can see your coverage at a glance; the exact pixel and container IDs installed — GA4 and Google Ads IDs are reported separately, never lumped together; the standard events observed on the page — PageView, ViewContent, AddToCart, InitiateCheckout, AddPaymentInfo, Purchase, Lead, CompleteRegistration, Search — only the ones that genuinely fired; warnings that matter — the same pixel installed twice (a common cause of double-counted conversions), or several different pixels on one channel; and unidentified third-party scripts, listed by hostname — loaded by the page but not in our signature library. We list them; we never guess what they are.\n\nNew — the funnel walk. Type a domain, grant permission for that domain only, and walk the funnel like a buyer: home, product, cart, checkout. Every page is audited as it loads, and at the end you get a coverage matrix — platforms × funnel events — showing exactly which platform saw your AddToCart and which never saw your Purchase. Stopping the walk removes the recording scripts and the domain permission. Steps you did not visit are not audited, and the report says so.\n\nOne click copies a plain-text audit report — single page or full walk — that you can send to your developer or your tracking specialist.\n\nWhat this auditor honestly cannot do: it sees browser-side pixels only. The server-side half — Conversions API — cannot be seen from a browser; it is verified inside each platform\'s own test tools. The auditor says so on its face, and points you to a Deep Test if you want that half checked properly.\n\nPrivate by design: audits run only when you click. Funnel-walk recordings live in your browser\'s session storage, on your machine only, and disappear when you stop the walk or close the browser. No data is collected, nothing is sent anywhere, and there is nothing to sign up for.\n\nBuilt by SyncOps Studio — a server-side tracking practice. Work that proves itself.',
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

/**
 * The SEO Lens record — converted field-for-field from the seed record
 * (site-handoff/seo-lens-seed-record.json in the SEO Lens workspace,
 * itself sourced from store/STORE-LISTING.md + store/PRIVACY-POLICY.md
 * + manifest.json + features.js, audit-corrected 2026-12-05).
 * Integrator mappings, per the seed notes:
 *  - identity.version: the seed says "1.0.0" but
 *    distribution.current_version is "1.0.1" — the console editor's
 *    rule is "keep equal to Distribution version" (the Pixel Lens
 *    identity-version trap, 2026-12-04). BOTH are '1.0.1' here.
 *  - identity.icon: the seed's package-relative 'icons/icon128.png'
 *    is embedded as a base64 data URI of that exact file's bytes
 *    (the repo's push channel cannot carry binary assets; the
 *    console can replace it with a hosted URL at any time).
 *  - distribution.zip_url was filled only after the live v1.0.1
 *    Release asset was verified (HTTP 200 after redirect, 32,932 B)
 *    — never constructed. The audit hold is LIFTED: v1.0.1 shipped
 *    (tag v1.0.1, commit 23f392aa), so the download button ships on
 *    this URL. store_url stays null until the store listing is
 *    actually public.
 *  - pageContent.updateNote: the seed quotes the popup version line
 *    as "v1.0.0 — check for updates", but the v1.0.1 popup sets the
 *    line from manifest.version (popup.js: 'v' + manifest.version),
 *    and the manifest is 1.0.1 — so the page text reads v1.0.1.
 *  - privacyPolicy "Nothing else" bullet: the policy doc says "in
 *    v1.0.0"; corrected to v1.0.1 — the statement is still true (the
 *    audit fixes added no storage) and the version label was stale.
 *  - The seed's *_note annotation fields, the handoff block, the
 *    troubleshooting_note (the pre-audit v1.0.0 F-01 bug — never
 *    published as troubleshooting) and the orderDoor priceNote are
 *    integrator instructions, not record data; they live in the seed
 *    notes, not here. The orderDoor prices ($490 / $1,490 / $2,900)
 *    were verified against the published Deep Test book in
 *    src/data/services.ts. The seed's singlePurpose, dataTypes and
 *    transferStatement have no fields in this record type — same as
 *    the Pixel Auditor record, which omits them too.
 *  - pageContent.funnelWalk is '' — SEO Lens has no funnel walk, and
 *    the page renders that section only when the field is non-empty.
 */
export const SEO_LENS_EXTENSION: ExtensionRecord = {
  identity: {
    slug: "seo-lens",
    name: "SEO Lens",
    tagline: "See what search, social and your own tracking actually see — in plain words",
    shortDescription:
      "One click shows what search and social see on this page, plus whether its tracking really fires — read locally, nothing sent.",
    icon: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAADcElEQVR4nO3cQVLbQBCF4bEqlSvkHsn9suB+yT18BS9MFpQoR9jSWNZMv573f1swctG/2sIgTmWH6fuP9z2PQ1vXy/n07GOqH8DQc6mNYfOTGHxuWyFMqx9k+OltzfBuHQx+TPe2wZcNwPDHdW+2qy8BGN9/AXD2j2854+nRBzCu21nzEmBuKoWz39E8czaAOQIwd2L9e2MDmCMAcwRgjgDMEYA5AjBHAOYIwBwBmCMAcwRgjgDMEYA5AjBHAOYIwBwBmCMAc9+in8DRfv552/ycv79+d3gmOaT/m8CagW9xDiJtAEcMfskxhHQBtBj8klMIqS4Cewy/53EUpNgAkQMZfRvIb4DoszH6+K1JB6DyzVd5Hi3IvgTs/abXrOyWXzsbyQD2DGjPcHodR1n6dwJfGcj82JFX/Ba5DVA7jBZnYuSxo0hdBEYPoPbrjrQxpAKo0frsG+nsriETgNJv8Vr+JKFGJgDEkAhA6ex/5ngjbAGJABAnRQBRF2YOF4QpAkA74QFsvY5Gn4Vbx89+HRAeAGIRgDkCMEcA5gjAHAGYIwBzBGAuPAD1N1rU36h6VXgAiJUigKgtEL19ekgRANqRCEDxjy8U/0ilBYkAEEcmAKUt4HL2lyIUQK3WEThc+N2SCiD6xozoG1MiyN0aVspzAz5iGL2PpyR9ALNedwfvPZYqyQBK0fz/AM8eJwPZAErRvyAbIQKpi8Al9W+weqA1pAMohQhakw+glI8IFO8NnGWOIEUAs963hztEIH0RuKbn/woe+X2CtAHMev1IN2oE6QNYavmLnBEjGC6A1kaLINVFoILRLgwJYIeRIiCAnUaJgABeMEIEBPCi7BEQwAEyR0AAB8kaAQEcKGMEBHCwbBEQQAOZIiCARrJEQAANZYiAABpTj4AAOlCOgAA6UY2AADpSjIAAOlOLgAACKEVAAEFUIiCAQAoREECw6AgIQEBkBAQgIioCAhASEQEBiKmN4KibTghA0NZwj7zjiABEPRry0bebEYCw5bBb3GtIAOL2/LOKZ3B3sDk2gDkCMEcA5qbr5XyKfhKIcb2cT2wAcwRgbirlYxVEPxH0Nc+cDWDuMwC2gI/bWU+PPoAxLWfMS4C5LwGwBcZ1b7arw+YXRWNYO6lXXwLYBvltzbB6wGyDXGpP3l1nODFo2rOx/wE7ils1U4yMaQAAAABJRU5ErkJggg==",
    version: "1.0.1",
    browsers: ["Chrome"],
    priceLabel: "Free",
    category: "Developer Tools",
  },
  visibility: {
    visible: true,
    archived: false,
    order: 2,
    featured: false,
  },
  distribution: {
    store_status: "pre-store",
    store_url: null,
    current_version: "1.0.1",
    zip_url:
      "https://github.com/iadeshchandra/syncops-seo-lens/releases/download/v1.0.1/syncops-seo-lens-v1.0.1.zip",
    github_repo_url: "https://github.com/iadeshchandra/syncops-seo-lens",
    download_label: "Download the extension (.zip)",
    store_chip_text: "Store listing in preparation",
    store_status_changed_at: null,
    changelog: [
      {
        version: "1.0.1",
        date: "2026-12-05",
        notes:
          "Audit fixes — the collector now returns its snapshot in real Chrome; robots.txt no longer falsely fails pages; GA4 installed-but-not-firing is a warning, never a pass; sitemap indexes and refused link checks are reported honestly; privacy text discloses the Open Graph image load.",
      },
      {
        version: "1.0.0",
        date: "2026-12-05",
        notes:
          "Single-page SEO audit in plain words: fix list ordered by impact, Google + social previews, JSON-LD reader, rendered-vs-raw comparison, same-site broken-link check, page-weight hints, tracking lane (GTM, GA4, Meta, TikTok, Pinterest, duplicates, consent), copy/printable report, side-panel workspace. Free, no account, fail-open feature registry, no score, no accuracy percentage.",
      },
    ],
  },
  pageContent: {
    hero: {
      headline: "See what search, social and your own tracking actually see — in one click.",
      subline:
        "SEO Lens checks the page you are viewing, in your own browser, and tells you in plain words what to fix first: title and description with lengths, headings, canonical and robots signals, the Open Graph and social cards, structured data, images and links — and whether the page's tracking tags are actually firing. Every finding is pass, fix, check, note or not-checked, with the evidence shown. There is no score.",
      coverageSummary:
        "One check, one page: basics (title, description, canonical, headings, robots, sitemap) · social (Google snippet + Open Graph card preview) · schema (JSON-LD by type, validated) · images & links (alt text, width/height attributes, same-site broken links) · rendered vs raw HTML · page-weight hints · tracking lane (GTM, GA4, Meta, TikTok, Pinterest, duplicates, dataLayer, consent). Free · Chrome · No account, no sign-up, nothing sent (one disclosed exception: the social preview loads the page's Open Graph image from its host).",
    },
    installSteps: [
      {
        n: 1,
        title: "Download the ZIP and unzip it.",
        body: "You get one folder. Keep it somewhere it can stay — Chrome loads the extension from this folder, so don't delete or move it afterwards.",
        screenshotRef: "I-1",
      },
      {
        n: 2,
        title: "Open chrome://extensions",
        body: "Type or paste chrome://extensions into Chrome's address bar and press Enter.",
        screenshotRef: "I-2",
      },
      {
        n: 3,
        title: "Turn on Developer mode (top-right)",
        body: "Use the Developer mode toggle at the top right of that page.",
        screenshotRef: "I-3",
      },
      {
        n: 4,
        title: "Click “Load unpacked” and select the folder that contains manifest.json",
        body: "The Load unpacked button appears once Developer mode is on. In the folder picker, select the unzipped folder — the one that contains manifest.json.",
        screenshotRef: "I-4",
      },
      {
        n: 5,
        title: "Pin the icon",
        body: "Click the puzzle-piece icon on Chrome's toolbar, then the pin next to SEO Lens, so it's always one click away.",
        screenshotRef: "I-5",
      },
    ],
    useSteps: [
      {
        n: 1,
        title: "Open any page",
        body: "Your store, a product page, a blog post, any site you want to check.",
      },
      {
        n: 2,
        title: "Click the SEO Lens icon",
        body: "On Chrome's toolbar (you pinned it in step 5 of the install — it's the emerald magnifier).",
      },
      {
        n: 3,
        title: "Click “Check this page.”",
        body: "You get the result on the spot: the fix-first list in order of impact, with what each fix means and what to do about it; the Google search preview and the social card preview built from the page's real tags; the JSON-LD blocks by type; the tracking lane — which tags are installed, which actually fired, which are present but not running, and any duplicates; and the rendered-vs-raw comparison. One click on Copy report copies the whole check as plain text, or open the printable report and save it as a PDF.",
      },
    ],
    funnelWalk: "",
    updateNote:
      "How updates reach you depends on how you installed. From the Chrome Web Store: nothing to do — Chrome updates the extension automatically. From the direct download: direct installs don't auto-update. When a new version is released, updating takes a minute: (1) download the new ZIP (the button in the Install section always serves the current version) and unzip it; (2) open chrome://extensions and remove the old install — click Remove on the SEO Lens card; (3) click Load unpacked and select the new folder — the one that contains manifest.json. The popup carries a small version line — “v1.0.1 — check for updates” — that links to the extension's releases page; if the version shown there is higher than the one in your popup, an update is waiting.",
    removeLine:
      "To remove SEO Lens, open chrome://extensions, find SEO Lens, and click Remove — it collected nothing while it was installed, so there is nothing left behind to clean up.",
    troubleshooting: [
      {
        problem: "“This page cannot be checked”",
        fix: "Some pages can't be checked at all: Chrome's own pages (chrome://…), the Chrome Web Store, and file:// pages. Open a normal website (http/https) and try again.",
      },
      {
        problem: "The folder won't select — or Chrome says the folder is invalid",
        fix: "You picked the wrong folder. Load unpacked needs the folder that contains manifest.json — not the .zip file itself, and not a folder one level above or below it. Unzip the download first, open the unzipped folder, and check you can see manifest.json inside it; then select that folder.",
      },
      {
        problem: "Chrome shows a Developer-mode extension warning when it starts",
        fix: "That's normal for direct installs. Chrome reminds you that an extension loaded through Developer mode is installed — it is not an error, and nothing is wrong with the extension. You can dismiss it. The Chrome Web Store version doesn't show this warning.",
      },
      {
        problem: "There is no Developer mode toggle",
        fix: "You're not on desktop Chrome. The toggle exists only in Chrome on a computer — it isn't there on a phone or tablet, and on a managed work computer your IT admin may have switched Developer mode off entirely. Use a personal computer, or — once its listing is live — install from the Chrome Web Store instead, which needs no Developer mode.",
      },
    ],
    honesty: {
      limits: [
        "This is a browser-side check of one page. Server-side tracking happens away from the browser and cannot be verified from a page.",
        "It cannot see tags inside cross-origin iframes, and it does not check traffic, backlinks, keywords or rankings — it cannot see them, and it does not pretend to.",
        "There is no score here: every finding is pass, fix, check, note or not-checked, with the evidence shown.",
        "Title and description length guidance is display guidance, not Google rules. Page weight is a hint from the page's own resource log, not a speed score — there is no Lighthouse score here.",
        "The social preview loads the page's Open Graph image from its host so you can see it — that is the one network load outside the same-site fetches.",
        "Link checks HEAD-check same-site links only; a link that refuses HEAD requests or times out is reported as not-checked, never guessed. Sites that throttle rapid checks can make a live link look broken at check time.",
      ],
      privacy: [
        "The check runs only when you click. The last check is kept in your browser's session storage so the report page and side panel can show it, and is cleared when the browser closes.",
        "Nothing is sent to any server: there is no server, no analytics and no account. The one exception is the social preview, which loads the page's Open Graph image from its host, so that host sees one image request.",
        "The extension reads no page you have not asked it to check, and never browses or records your browsing history — the only URL it reads is the page you ask it to check.",
      ],
    },
    orderDoor: {
      headline: "Want the server-side half checked properly?",
      body: "SEO Lens covers the browser side, honestly and for free. The server-side half — Conversions API and server-side tagging — can't be seen from a browser at all; checking it properly means verifying it inside each platform's own test tools, as a structured audit, with the findings in writing. That is the Deep Test.",
      ctaLabel: "Get the server-side half checked → Deep Test",
      url: "/services/deep-test",
    },
    screenshots: [
      {
        ref: "H-1",
        filename: "seo-lens-hero-fix-first-list.webp",
        subject: "Fix-first list on a real page — the core action and its result",
        alt: "SEO Lens popup showing the fix-first list on a page, with findings ordered by impact",
        caption: "Fix first: every finding ordered by impact, with what it means and what to do.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "H-2",
        filename: "seo-lens-hero-social-preview.webp",
        subject: "Google snippet + Open Graph card side by side",
        alt: "SEO Lens social preview showing a Google search snippet and an Open Graph card built from the page's real tags",
        caption: "How the page looks when shared — Google and social, from the page's real tags.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "U-1",
        filename: "seo-lens-use-tracking-lane.webp",
        subject: "Tracking lane — a pixel found and firing, one present but not running",
        alt: "SEO Lens tracking lane showing a pixel found and firing and another installed but not running",
        caption: "A tag installed but never fired is reported as present but not running — never counted as working.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "U-2",
        filename: "seo-lens-use-printable-report.webp",
        subject: "Printable report — saved as PDF",
        alt: "SEO Lens printable report, saved as a PDF to send to a client",
        caption: "One click copies the whole check as plain text — or save the printable report as a PDF.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "I-1",
        filename: "seo-lens-install-1-download-unzip.webp",
        subject: "The downloaded ZIP and the unzipped folder beside it, with manifest.json visible inside the folder",
        alt: "The downloaded SEO Lens ZIP unzipped, showing the folder that contains manifest.json",
        caption: "Step 1 — Download the ZIP and unzip it. The folder you'll select is the one containing manifest.json.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "I-2",
        filename: "seo-lens-install-2-extensions-page.webp",
        subject: "Chrome at chrome://extensions, address bar showing the URL",
        alt: "Chrome's extensions page, opened by typing chrome://extensions in the address bar",
        caption: "Step 2 — Open chrome://extensions in Chrome's address bar.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "I-3",
        filename: "seo-lens-install-3-developer-mode.webp",
        subject: "The Developer mode toggle at the top right of chrome://extensions, switched on",
        alt: "The Developer mode toggle at the top right of Chrome's extensions page, switched on",
        caption: "Step 3 — Turn on Developer mode, top-right.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "I-4",
        filename: "seo-lens-install-4-load-unpacked.webp",
        subject: "The Load unpacked button (visible after Developer mode) and/or the folder picker with the unzipped folder selected",
        alt: "Clicking Load unpacked and selecting the unzipped SEO Lens folder",
        caption: "Step 4 — Click “Load unpacked” and select the folder that contains manifest.json.",
        status: "pending-owner-chrome-capture",
      },
      {
        ref: "I-5",
        filename: "seo-lens-install-5-pin-icon.webp",
        subject: "Chrome's puzzle-piece extensions menu open, the pin next to SEO Lens being clicked / the magnifier icon pinned on the toolbar",
        alt: "Pinning the SEO Lens icon to Chrome's toolbar from the extensions menu",
        caption: "Step 5 — Pin the icon, so the checker is always one click away.",
        status: "pending-owner-chrome-capture",
      },
    ],
  },
  seo: {
    title: "SEO Lens — SEO & Tracking Checker | SyncOps Studio",
    metaDescription:
      "Free Chrome extension that checks any page's SEO and tracking in plain words — fix list, social previews, schema, rendered vs raw, and whether its tags really fire. Collects nothing.",
    canonical: "/extensions/seo-lens",
    faq: [
      {
        q: "Is SEO Lens free?",
        a: "Yes. It is a free extension from SyncOps Studio, with no account and no sign-up, and no feature locked behind a payment.",
      },
      {
        q: "Why isn't it in the Chrome Web Store yet?",
        a: "The listing is being prepared for submission. Until it is approved, the extension is offered as a direct download with a manual Developer-mode install (about a minute, steps on this page). When the Store listing is live, a one-click Add to Chrome button will appear here.",
      },
      {
        q: "Does it collect my browsing data?",
        a: "No. Checks run locally in your browser; the last check stays in your browser's session storage and is cleared when the browser closes. Nothing is sent to any server — the one exception is the social preview, which loads the page's Open Graph image from its host so you can see it. Full details: the privacy policy (/privacy/seo-lens).",
      },
      {
        q: "Can it check my Conversions API (CAPI)?",
        a: "No — and no browser extension can. CAPI is server-side; it is verified inside each platform's own test tools. SEO Lens says so on its face, and the Deep Test exists for that half.",
      },
      {
        q: "Why does a tag I installed show as “present but not running”?",
        a: "The tag's code is on the page, but no request from it was seen during the check — it may fire only on an action you didn't take, it may be blocked by consent, or it may load inside a cross-origin iframe, which no browser extension can see into. It is reported as present but not running — never counted as working.",
      },
      {
        q: "What is the rendered vs raw check?",
        a: "The check fetches the page's raw HTML as a crawler receives it and compares it with what the browser shows after JavaScript runs. If the title or description only exists after JavaScript, it says so — because some crawlers read raw HTML only.",
      },
    ],
  },
  storeListingMirror: {
    name: "SEO Lens — SEO & Tracking Checker",
    shortDescription:
      "One click shows what search and social see on this page, plus whether its tracking really fires — read locally, nothing sent.",
    longDescription:
      "See what search, social and your own tracking actually see — in plain words.\n\nSEO Lens by SyncOps does one job: it checks the page you are viewing and tells you, in plain words, what to fix first. Open any page, click Check this page, and it inspects that page in your own browser — the title, meta description, headings, canonical and robots signals, the Open Graph and social cards, the structured data, the images and links, whether the page can be indexed, and whether its tracking tags are actually firing.\n\nThe basics, with the evidence. Title and meta description with lengths, and whether they are likely to be cut off in search results. Headings — one clear H1, levels in order. Canonical — self-referencing, missing, or pointing elsewhere. Whether the page tells search engines not to index it, and whether robots.txt or the sitemap help or block it.\n\nHow the page looks when shared. A Google search preview and one social card preview built from the page's real title, description and Open Graph tags — the Google preview falls back to the page title and meta description when Open Graph tags are missing — so you can see the missing image or the cut-off headline before your visitors do.\n\nStructured data, readable. JSON-LD blocks are shown by type and validated — a broken block is reported as broken, not silently ignored.\n\nImages and links. Which images have no alt text, which have no width/height attributes, which links go nowhere, and which same-site links return an error. Cross-site links are listed, never fetched.\n\nRendered vs raw. The check fetches the page's raw HTML as a crawler receives it and compares it with what the browser shows after JavaScript. If the title or description only exists after JavaScript runs, it says so — because some crawlers read raw HTML only.\n\nThe tracking lane — what nobody else checks. The same check also answers whether the page's tracking works: Google Tag Manager containers, GA4 measurement IDs and whether GA4 actually fired, Meta, TikTok and Pinterest pixels and whether each fired, duplicate installs that double-count conversions, dataLayer presence, and Consent Mode state, reported as seen and never judged. A tag that is installed but never fires is reported as present but not running — never counted as working.\n\nWhat it honestly cannot see. This is a browser-side check of one page. Server-side tracking happens away from the browser and cannot be verified from a page. It cannot see tags inside cross-origin iframes, and it does not check traffic, backlinks, keywords or rankings — it cannot see them, and it does not pretend to. There is no score here: every finding is pass, fix, check, note or not-checked, with the evidence shown. If you want the server-side half verified properly, SyncOps Studio offers a separate paid Deep Test service on its website. The extension is complete and fully functional without it. There are no referral codes and no affiliate links anywhere in this extension or in its reports.\n\nProof you can keep. Copy the report as plain text, or open the printable report and save it as a PDF to send to a client or attach to a Deep Test order. The report lists the fixes in order of impact, with what each one means and what to do about it.\n\nPrivacy — read locally, sent nowhere (one exception). The extension reads the page you ask it to check, locally, in your browser, at the moment you click. It transmits nothing to any server: there is no server, no analytics and no account. To judge them, it also fetches the checked site's own robots.txt, sitemap.xml and raw HTML, and HEAD-checks that site's own links — all to the site you are checking, never to SyncOps. One exception: the social preview loads the page's Open Graph image from wherever it is hosted, so that image host sees one image request — that is the only network load outside the same-site fetches. The last check is kept in your browser's session storage so the report page and side panel can show it, and is cleared when the browser closes. You can verify all of this yourself: the package makes no network calls of its own beyond those same-site fetches and the Open Graph image load, and the permission list below is complete.\n\nFree, from SyncOps Studio. SEO Lens by SyncOps is free: no account, and no feature locked behind a payment. It is built by SyncOps Studio, a tracking and analytics practice. If you choose to buy a service from the studio's website, SyncOps Studio — not Google — is the seller.\n\nSupport and the full permission list: https://syncopsstudio.web.app",
    category: "Developer Tools",
    categoryFallback: "Productivity",
    language: "English",
    audience:
      "Marketers, store owners and small-business owners who need to know what search and social see on their page — and whether its tracking works — before trusting its numbers.",
    privacyDeclarations: {
      collectsUserData: true,
      summary:
        "The extension reads the checked page locally to run the check; under the User Data Policy, local-only handling is still handling, so Website content and Web history are declared — none of it is transmitted off the device. The last check remains in session storage until the browser closes. The one exception is the social preview, which loads the page's Open Graph image from its host.",
      dataSoldToThirdParties: false,
      dataTransferredToThirdParties: false,
      dataUsedForUnrelatedPurposes: false,
      dataUsedForCreditworthinessOrLending: false,
    },
    permissionJustifications: [
      {
        permission: "activeTab",
        justification:
          "Temporary access to the one tab the user is viewing, only after the user opens the popup and clicks \"Check this page\". No standing access to any site.",
      },
      {
        permission: "scripting",
        justification:
          "One user-triggered use: inject the read-only collector into the active tab for a single-page check. Nothing is modified on any page, and no remote code is ever fetched or run.",
      },
      {
        permission: "storage",
        justification:
          "One local-only use: chrome.storage.session holds the last check so the report page and side panel can show it; cleared when the browser closes. No sync, nothing transmitted, ever.",
      },
      {
        permission: "sidePanel",
        justification:
          "The workspace lives in the side panel at the user's request: it opens only when the user clicks the right-click \"Check this page\" entry. It never opens automatically.",
      },
      {
        permission: "contextMenus",
        justification:
          "Adds a single right-click entry, \"Check this page\", which opens the side-panel workspace for the page the user right-clicked. No other menu items, no background reading of pages.",
      },
      {
        permission: "optional_host_permissions (http://*/*, https://*/*)",
        justification:
          "No host permission is held by default. Declared as optional only, so the extension holds no standing access to any site; no feature in V1 requests host access.",
      },
    ],
    privacyPolicyUrl: "/privacy/seo-lens",
  },
  privacyPolicy: {
    enabled: true,
    updatedAt: "2026-12-05",
    summary:
      "Reads locally, transmits nothing — with one disclosed exception. The extension reads the page you ask it to check, in your browser, at the moment you ask, and stores the last check only in your browser's session storage, cleared when the browser closes. The social preview loads the page's Open Graph image from its host, so that host sees one image request.",
    intro:
      "SEO Lens by SyncOps is a Chrome extension built by SyncOps Studio. It checks the search, social and tracking state of a web page at the user's request. This policy explains exactly what the extension reads, what it stores, and what it never does.",
    limitedUse:
      "SEO Lens by SyncOps reads the page the user asks it to check, locally in the user's browser, and transmits nothing to any server. The one exception is the social preview, which loads the page's Open Graph image from its host. User data is not sold, not shared with any third party beyond that image load, not used for purposes unrelated to the extension's single purpose (checking the page the user is viewing), and not used to determine creditworthiness or for lending purposes.",
    sections: [
      {
        heading: "What the extension reads",
        body: "When you click \"Check this page\", the extension reads the page you are viewing — its title, meta tags, headings, canonical and robots signals, Open Graph and social tags, structured data, images, links, scripts, the page globals its tracking libraries set, and the entries in the page's own resource log — to identify what search and social see on the page and whether its tracking tags are firing.\n\nTo judge them, it also fetches the checked site's own robots.txt, sitemap.xml and raw HTML, and HEAD-checks that site's own links. Those fetches go to the site you are checking, never to SyncOps Studio, and cross-site links are never fetched.\n\nThe social preview loads the page's Open Graph image from wherever it is hosted, so that image host sees one image request for the image itself. That is the only network load outside the same-site fetches above.\n\nAll of this reading happens **locally, in your browser, at the moment you ask for it**. The extension reads no page you have not asked it to check.",
      },
      {
        heading: "What the extension stores — on your device only",
        body: "- **The last check.** The most recent check result is kept in your browser's session storage so the printable report page and the side panel can show it. Session storage is cleared when the browser closes.\n- **Nothing else.** There is no history, no account, no settings stored by this extension in v1.0.1.",
      },
      {
        heading: "What the extension never does",
        body: "- It **transmits nothing to any server**. The extension has no server, makes no network calls except the same-site fetches described above and the Open Graph image load for the social preview, and contains no analytics or tracking of its own.\n- It **never sells** user data, and never shares it with any third party — there is no transfer of any kind beyond the Open Graph image load described above.\n- It never uses data for purposes unrelated to the check, and never for creditworthiness or lending purposes.\n- It never browses or records your browsing history — the only URL it reads is the page you ask it to check, and that URL is part of that check's result. It never reads your identity, your cookies, your passwords, or the contents of pages you have not asked it to check.",
      },
      {
        heading: "Contact",
        body: "SyncOps Studio — https://syncopsstudio.web.app",
      },
    ],
  },
};

/**
 * The QA Lens record — converted field-for-field from the seed
 * record (site-handoff/qa-lens-seed-record.json in the QA Lens
 * workspace, itself sourced from store/STORE-LISTING.md +
 * store/PRIVACY-POLICY.md + manifest.json + features.js).
 * Integrator mappings, per the seed notes:
 *  - identity.version and distribution.current_version are BOTH
 *    '1.0.0' (the console editor's keep-equal rule).
 *  - identity.icon: the seed's package-relative 'icons/icon128.png'
 *    is embedded as a base64 data URI of that exact file's bytes
 *    (the repo's push channel cannot carry binary assets; the
 *    console can replace it with a hosted URL at any time).
 *  - distribution.zip_url carries the verified live v1.0.0 Release
 *    asset URL (tag v1.0.0, 2026-12-07, 35,537 B, sha256
 *    1bbb621a…, verified via the GitHub API) — never constructed.
 *    The audit hold is LIFTED, so the download button ships on this
 *    URL. store_url stays null until the store listing is actually
 *    public.
 *  - The seed's *_note annotation fields, the handoff block, the
 *    changelog entries' title field and the orderDoor priceNote are
 *    integrator instructions, not record data; they live in the seed
 *    notes, not here. The orderDoor prices ($490 / $1,490 / $2,900)
 *    match the published Deep Test book in src/data/services.ts.
 *    The seed's singlePurpose, dataTypes and transferStatement have
 *    no fields in this record type — same as the Pixel Auditor and
 *    SEO Lens records, which omit them too.
 *  - pageContent.funnelWalk is '' — QA Lens has no funnel walk, and
 *    the page renders that section only when the field is non-empty.
 *  - Screenshots carry no url: every capture is still
 *    pending-owner-chrome-capture, and a shot without a URL is never
 *    rendered (no placeholders, ever).
 */
export const QA_LENS_EXTENSION: ExtensionRecord = {
    identity: {
      slug: "qa-lens",
      name: "QA Lens",
      tagline: "One click turns any page into a client-ready QA report — in plain words",
      shortDescription: "One click captures a full-page screenshot you can pin comments on, with console, requests, tags and vitals attached — all local.",
      icon: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAADR0lEQVR4nO2dS1LjQBBE04qJucLcA+7HgvvBPXwFL8wsJjQYWZb16Za6Kt/bGhvsfJXdiA5x0gq633++1jwP6nK9nE9LnzP7CYQei7kyPP0igo/NMxG6yQcJPzzPMhy1g+BzMtYGdw1A+HkZy3ZyCYD8/BCA6c/PMOPu0QOQl9usWQLM6SSm35E+cxrAHAQw50T9e0MDmIMA5iCAOQhgDgKYgwDmIIA5v/b4Ji8f71Ve9/P1rcrrLiH6e6MBzEEAcxDAnCp7gFrrohPDz7DWnoAGMAcBzEEAcxDAnF0uBI3RwkWcEpR4H0dummkAcxDAHAQwBwHMQQBzEMAcBDAHAcxBAHMQwBwEMAcBzEGAgkQ8CYUAhejDjyYBAhRgGPrLx3sYERCgIhEk4A4hG5kTcsuHXxBgA0snvEURWAJWsqbeW1wSEGBHaIAkrJnkFsOXEGAxLdb4FhBgAWvDb3X6JQSYTcbwJQSoSuvhSwgwi2zr/i0I8ISs1d+DABNkD19CgIc4hC8hQFGihS8hwCiZN31DEGCAS/X3hBag9KS6hS8FFqCVM3iRw5cCHgh5FPjWIDL9hW8JoRpgKqQtTXB0ixxJGAHmhLTnKZ0M0y8deJewudScTvfwpcYboMVzd5nClxoXYO2HXWu5yEjTAkh1JKD6v2leAKmsBIT/kxACSGUkIPx7wgiwhS3rfebwpWACbAmDTd84oQSQ9p3I7NMvBRRA2icYh/CloAJIdQNyCV8KLIBUJyin8KUD/21cqQ/68/Ut/AbvyJtMhG6AnpIyuZFCgBI4hi8lEmBLgK7hS4kEkLyDXEsqAaTlErhLk04AaX6o7uFLAY6EraUPd+xXLIL/Jq0APYQ9TcolAOaDAOYggDkIYA4CmIMA5iCAOQhgzmEXgkoc4mjhIk/0wyg0gDkIYA4CmIMA5lTZBA43Z9E3Skew1waXBjAHAcxBAHPC3SgSykIDmIMA5iCAOQhgDgKYgwDmIIA5CGBOd72cT0f/EHAM18v5RAOYgwDmdNK/Kjj6B4F96TOnAcz5LwAt4MNt1t2jByAnw4xZAsy5E4AWyMtYtpNhc1ooB1NDPbkE0AbxeZbh7IBpg1jMHd5VE44MbbKmsf8CxAQC7zhxZAUAAAAASUVORK5CYII=",
      version: "1.0.0",
      browsers: [
        "Chrome"
      ],
      priceLabel: "Free",
      category: "Developer Tools"
    },
    visibility: {
      visible: true,
      archived: false,
      order: 3,
      featured: false
    },
    distribution: {
      store_status: "pre-store",
      store_url: null,
      current_version: "1.0.0",
      zip_url: "https://github.com/iadeshchandra/syncops-qa-lens/releases/download/v1.0.0/syncops-qa-lens-v1.0.0.zip",
      github_repo_url: "https://github.com/iadeshchandra/syncops-qa-lens",
      download_label: "Download the extension (.zip)",
      store_chip_text: "Store listing in preparation",
      store_status_changed_at: null,
      changelog: [
        {
          version: "1.0.0",
          date: "2026-12-07",
          notes: "First public release: full-page scroll-and-stitch screenshot with numbered pin comments, technical snapshot (URL, viewport, browser, page size), console errors and warnings captured from injection onward, failed requests from the page resource log, tags and pixels snapshot (GTM, GA4, Google Ads, Meta, TikTok, Pinterest, dataLayer, consent), SEO basics snapshot, Core Web Vitals graded only against published web.dev thresholds, printable / copy-as-text report, local report history (up to 10, on-device only). Free, no account, fail-open feature registry, no score, nothing transmitted."
        }
      ]
    },
    pageContent: {
      hero: {
        coverageSummary: "One capture, one page: screenshot (full-page stitched, viewport fallback stated on the report) · pins (numbered comments on the screenshot, printed with the report) · page facts (URL, title, time, viewport, browser, page size) · console (errors and warnings from capture onward) · failed requests (browser resource log, status shown or not-checked) · tags & pixels (GTM, GA4, Google Ads, Meta, TikTok, Pinterest, duplicates, dataLayer, consent) · SEO basics (title, description, canonical, headings, alt coverage) · Core Web Vitals (this load only, published thresholds, no score). Free · Chrome · No account to make a report, no account to read one, nothing sent.",
        headline: "One click turns the page you're looking at into a QA report a client can actually read.",
        subline: "QA Lens captures the page you are viewing, in your own browser: a full-page screenshot you can pin numbered comments on, auto-attached with the page facts, console errors and warnings, failed requests, the tags and pixels present, SEO basics, and Core Web Vitals for that load — graded only against the published thresholds, never an invented score. Print it or save it as a PDF and send it. No site snippet to install, and no account needed to read the report."
      },
      installSteps: [
        {
          body: "You get one folder. Keep it somewhere it can stay — Chrome loads the extension from this folder, so don't delete or move it afterwards.",
          n: 1,
          screenshotRef: "I-1",
          title: "Download the ZIP and unzip it."
        },
        {
          body: "Type or paste chrome://extensions into Chrome's address bar and press Enter.",
          n: 2,
          screenshotRef: "I-2",
          title: "Open chrome://extensions"
        },
        {
          body: "Use the Developer mode toggle at the top right of that page.",
          n: 3,
          screenshotRef: "I-3",
          title: "Turn on Developer mode (top-right)"
        },
        {
          body: "The Load unpacked button appears once Developer mode is on. In the folder picker, select the unzipped folder — the one that contains manifest.json.",
          n: 4,
          screenshotRef: "I-4",
          title: "Click “Load unpacked” and select the folder that contains manifest.json"
        },
        {
          body: "Click the puzzle-piece icon on Chrome's toolbar, then the pin next to QA Lens, so it's always one click away.",
          n: 5,
          screenshotRef: "I-5",
          title: "Pin the icon"
        }
      ],
      useSteps: [
        {
          body: "A client's site, a staging page, a launch candidate — any page you are reviewing.",
          n: 1,
          title: "Open any page"
        },
        {
          body: "Click the QA Lens icon (or the right-click entry “Capture QA report with QA Lens”) and click Capture. QA Lens scrolls and stitches a full-page screenshot, reads the technical snapshot, and opens the report.",
          n: 2,
          title: "Capture it"
        },
        {
          body: "Click anywhere on the screenshot to drop a numbered pin and write what is wrong or what should change. Then print the report or save it as a PDF and send it — the pins, the comment list and the whole snapshot travel with it. No account needed to make it, and no account needed to read it.",
          n: 3,
          title: "Pin comments & share the report"
        }
      ],
      funnelWalk: "",
      updateNote: "How updates reach you depends on how you installed. From the Chrome Web Store: nothing to do — Chrome updates the extension automatically. From the direct download: direct installs don't auto-update. When a new version is released, updating takes a minute: (1) download the new ZIP (the button in the Install section always serves the current version) and unzip it; (2) open chrome://extensions and remove the old install — click Remove on the QA Lens card (your saved reports are removed with it, so export any report you need first); (3) click Load unpacked and select the new folder — the one that contains manifest.json.",
      removeLine: "To remove QA Lens, open chrome://extensions, find QA Lens, and click Remove. Your reports live only in the extension's local storage, so removing the extension removes them too — nothing was ever sent anywhere, so there is nothing elsewhere to clean up.",
      troubleshooting: [
        {
          fix: "Some pages can't be captured at all: Chrome's own pages (chrome://…), the Chrome Web Store, and file:// pages without access. Open a normal website (http/https) and try again.",
          problem: "“This page cannot be captured”"
        },
        {
          fix: "Stitching couldn't complete on this page — infinite scroll, lazy loading, fixed elements and heavy single-page apps can defeat it. The report says so on its face and carries a viewport screenshot instead, labelled with the capture mode used. Scroll the page fully once so lazy content loads, then capture again.",
          problem: "The screenshot is viewport-only, not full-page"
        },
        {
          fix: "Console capture starts the moment you open QA Lens on the page — it cannot recover console history from before that, and it never reconstructs it. If you need the errors from page load, reload the page with QA Lens open, reproduce the problem, then capture.",
          problem: "The console section shows nothing from before I opened QA Lens"
        },
        {
          fix: "Very tall pages are scaled to fit the browser's canvas limit, and beyond the tile cap the capture is truncated — the report states which happened. Capture the page in sections (top, then scroll and capture again) if you need full resolution throughout.",
          problem: "A very tall page looks scaled down or cut off"
        },
        {
          fix: "You picked the wrong folder. Load unpacked needs the folder that contains manifest.json — not the .zip file itself, and not a folder one level above or below it. Unzip the download first, open the unzipped folder, and check you can see manifest.json inside it; then select that folder.",
          problem: "The folder won't select — or Chrome says the folder is invalid"
        },
        {
          fix: "That's normal for direct installs. Chrome reminds you that an extension loaded through Developer mode is installed — it is not an error, and nothing is wrong with the extension. You can dismiss it. The Chrome Web Store version doesn't show this warning.",
          problem: "Chrome shows a Developer-mode extension warning when it starts"
        },
        {
          fix: "You're not on desktop Chrome. The toggle exists only in Chrome on a computer — it isn't there on a phone or tablet, and on a managed work computer your IT admin may have switched Developer mode off entirely. Use a personal computer, or — once its listing is live — install from the Chrome Web Store instead, which needs no Developer mode.",
          problem: "There is no Developer mode toggle"
        }
      ],
      honesty: {
        limits: [
          "Screenshot stitching can misalign on infinite-scroll, lazy-loading, fixed/sticky-element and heavy single-page-app pages. The report states which capture mode was used (full-page stitched or viewport); when stitching cannot complete, it carries a viewport screenshot and says so on its face.",
          "Console capture covers the period from injection onward — from the moment you open QA Lens on the page. Earlier console history cannot be recovered and is never reconstructed.",
          "A request is only called failed when the browser exposes a status for it. Where the status is not exposed, the entry is listed as not-checked, never guessed.",
          "Core Web Vitals are this load, this device, this network — a snapshot of one page load, not lab data and not field data. A vital the browser had not observed is shown as not measured, never estimated. There is no overall score.",
          "Pages Chrome forbids extensions on (chrome:// pages, the Chrome Web Store, file:// pages without access) cannot be captured — the extension says so plainly instead of failing silently.",
          "Server-side tracking, server logs and the inside of cross-origin iframes cannot be seen from a page, and the report does not pretend to see them."
        ],
        privacy: [
          "Everything runs locally in your browser, only when you click Capture. The extension makes no network calls and has no server — nothing is transmitted, ever.",
          "Reports (screenshot, snapshot and your pins) are stored only in your browser's local extension storage — at most 10, oldest dropped first — and you can delete any report at any time from the side panel.",
          "The extension reads no page you have not asked it to capture, and never browses or records your browsing history — the only URL it reads is the page you ask it to capture."
        ]
      },
      orderDoor: {
        headline: "Want the tracking behind this page verified properly?",
        body: "QA Lens shows you the page and its browser-side tracking, honestly and for free. Whether that tracking is actually right — events, consent, deduplication, the server-side half no browser can see — is a verification job: checked inside each platform's own test tools, as a structured audit, with the findings in writing. That is the Deep Test.",
        ctaLabel: "Get the tracking behind this page verified → Deep Test",
        url: "/services/deep-test"
      },
      screenshots: [
        {
          ref: "H-1",
          filename: "qa-lens-hero-capture.webp",
          subject: "Hero capture — the popup on a real page, before capture",
          alt: "QA Lens popup on a real page, about to capture it",
          caption: "One click: capture the page you're looking at.",
          status: "pending-owner-chrome-capture"
        },
        {
          ref: "H-2",
          filename: "qa-lens-hero-pinned-comments.webp",
          subject: "Pinned comments on the screenshot, with the numbered comment list",
          alt: "A QA Lens report screenshot with numbered pins and the numbered comment list beside it",
          caption: "Pin the problem where it sits: numbered pins on the screenshot, comments printed with the report.",
          status: "pending-owner-chrome-capture"
        },
        {
          ref: "U-1",
          filename: "qa-lens-use-tech-snapshot-vitals.webp",
          subject: "Technical snapshot + Core Web Vitals sections of a report",
          alt: "The QA Lens report's technical snapshot and Core Web Vitals sections, graded against the published thresholds",
          caption: "The facts a dev needs: page facts, tags present, and vitals for this load — no invented score.",
          status: "pending-owner-chrome-capture"
        },
        {
          ref: "U-2",
          filename: "qa-lens-use-console-failed-requests.webp",
          subject: "Console + failed requests sections of a report",
          alt: "The QA Lens report's console and failed-requests sections, with statuses shown",
          caption: "Console errors and failed requests, attached automatically — only ever called failed when the browser showed a status.",
          status: "pending-owner-chrome-capture"
        },
        {
          ref: "U-3",
          filename: "qa-lens-use-printable-report.webp",
          subject: "Printable report — saved as PDF",
          alt: "The printable QA Lens report, saved as a PDF to send to a client",
          caption: "Print it or save it as a PDF — the report is the artefact that travels to the client.",
          status: "pending-owner-chrome-capture"
        },
        {
          ref: "U-4",
          filename: "qa-lens-use-side-panel-history.webp",
          subject: "Side-panel workspace with local report history",
          alt: "The QA Lens side-panel workspace showing the local report history",
          caption: "Your last 10 reports, on this device only — reopen or delete any of them.",
          status: "pending-owner-chrome-capture"
        }
      ]
    },
    seo: {
      title: "QA Lens — Client QA Report Pack | SyncOps Studio",
      metaDescription: "Free Chrome extension: one click makes a client-ready QA report — pinned screenshot, console, failed requests, tags, SEO basics & vitals. Nothing sent.",
      canonical: "/extensions/qa-lens",
      faq: [
        {
          a: "Yes. It is a free extension from SyncOps Studio, with no account and no sign-up, and no feature locked behind a payment.",
          q: "Is QA Lens free?"
        },
        {
          a: "No. A report is a printable page you save as a PDF (or copy as text) — whoever receives the file can read it with no account, no extension and no sign-in. Hosted share links are a future continuity feature, not part of v1.",
          q: "Does the person I send a report to need an account to read it?"
        },
        {
          a: "A stitched full-page screenshot (viewport-only if stitching can't complete — the report says which), your numbered pin comments, the page facts (URL, title, time, viewport, browser, page size), console errors and warnings from the moment you opened it on the page, failed requests from the browser's own resource log, the tags and pixels present (GTM, GA4, Google Ads, Meta, TikTok, Pinterest), SEO basics, and Core Web Vitals for that load graded against the published thresholds.",
          q: "What does a QA Lens report capture?"
        },
        {
          a: "Server-side tracking, server logs and the inside of cross-origin iframes — none of that is visible from a page. Stitching can misalign on infinite-scroll and heavy app-like pages, console history from before you opened QA Lens can't be recovered, and vitals are one load on your device and network, not a lab score. Every report prints its limits on its face.",
          q: "What can't it see?"
        },
        {
          a: "Only in your browser. Reports are kept in the extension's local storage on your device — at most 10, oldest dropped first — and nothing is transmitted to any server. Delete any report from the side panel, or remove the extension and they are gone.",
          q: "Where do my reports live?"
        },
        {
          a: "Bug trackers manage a backlog — boards, assignees, integrations, seats. QA Lens makes one thing: the report itself, a client-ready artefact that travels to the client and carries the evidence a developer needs to act. There are no boards, no team accounts and no integrations in v1, by design.",
          q: "How is this different from a bug tracker like BugHerd or Jam?"
        }
      ]
    },
    storeListingMirror: {
      name: "QA Lens — Client QA Report Pack",
      shortDescription: "One click captures a full-page screenshot you can pin comments on, with console, requests, tags and vitals attached — all local.",
      longDescription: "One click turns the page you are looking at into a QA report a client can actually read.\n\nQA Lens by SyncOps does one job: it captures the page you are viewing and attaches everything a developer needs to act on it. Click Capture and it takes a full-page screenshot, reads the page's technical snapshot, and opens one report you can pin comments on and print or save as a PDF. No site snippet to install. No account needed to make a report, and no account needed to read one.\n\nWHAT THE REPORT CARRIES\n\nThe screenshot, with your pins. A stitched full-page screenshot of the page as you saw it. Click anywhere on it to drop a numbered pin and write the comment — what is wrong, what should change. The pins and the numbered comment list print with the report.\n\nThe page facts, automatically. URL, page title, capture time, viewport and device pixel ratio, browser, and page size — the context every bug report usually forgets.\n\nConsole entries. Errors and warnings the page produced, captured from the moment you opened QA Lens on the page, plus uncaught errors and unhandled promise rejections.\n\nFailed requests. Requests the browser's own resource log shows with an error status, plus failures observed while the report was being made. A request is only called failed when the browser showed a status — never guessed.\n\nTags and pixels present. Google Tag Manager, GA4, Google Ads, Meta, TikTok and Pinterest — which are installed, which actually fired, duplicate installs, the dataLayer, and the Consent Mode state, reported exactly as seen and never judged.\n\nSEO basics. Title and its length, meta description, canonical, robots meta, heading outline and H1 count, and image alt coverage — a snapshot, not a full SEO audit.\n\nCore Web Vitals, honestly graded. LCP, CLS, INP, FCP and TTFB from this page load, graded only against the published web.dev thresholds. A metric the browser had not observed is shown as \"not measured\" — never estimated. There is no invented overall score.\n\nWHAT IT HONESTLY CANNOT DO\n\nScreenshot stitching can misalign on infinite-scroll, lazy-loading, fixed-element and heavy single-page-app pages. When stitching cannot complete, the report carries a viewport screenshot and says so on its face, including which capture mode was used. Console capture covers the period from when you opened QA Lens on the page; earlier console history cannot be recovered and is never reconstructed. Server-side tracking, server logs and the inside of cross-origin iframes cannot be seen from a page, and the report does not pretend to see them. Pages Chrome forbids extensions on cannot be captured.\n\nPRIVATE BY DESIGN\n\nEverything runs locally in your browser. The extension makes no network calls and has no server. Reports — screenshot, snapshot and your pins — are stored only in your browser's local storage (up to 10, oldest dropped first) and can be deleted at any time. Nothing about your browsing is collected or sent anywhere.\n\nEvery report carries a quiet line at the end: if you want the tracking behind a page verified and fixed by a person, SyncOps Studio offers a separate paid Deep Test service on its website. The extension is complete and fully functional without it. There are no referral codes and no affiliate links anywhere in this extension or in its reports.\n\nSupport and the full permission list: https://syncopsstudio.web.app",
      category: "Developer Tools",
      categoryFallback: "Productivity",
      language: "English",
      audience: "Agencies, freelancers and QA reviewers who run client review rounds and launch checks — and need a report a client can actually read, with the evidence a developer needs to act.",
      privacyDeclarations: {
        collectsUserData: true,
        summary: "The extension reads and screenshots the page the user asks it to capture, locally in the user's browser; under the User Data Policy, local-only handling is still handling, so Website content and Web history are declared — none of it is transmitted off the device. Reports remain in the extension's local storage (up to 10) until the user deletes them or removes the extension. The extension makes no network calls of its own.",
        dataSoldToThirdParties: false,
        dataTransferredToThirdParties: false,
        dataUsedForUnrelatedPurposes: false,
        dataUsedForCreditworthinessOrLending: false
      },
      permissionJustifications: [
        {
          justification: "Capture and read only the tab the user clicked on, only when they click. No standing access to any site.",
          permission: "activeTab"
        },
        {
          justification: "Inject the snapshot collector and console hook into that one tab, on click only. Nothing is modified on any page, and no remote code is ever fetched or run.",
          permission: "scripting"
        },
        {
          justification: "Keep the user's reports (screenshot, snapshot, pins) in local browser storage (chrome.storage.local, up to 10 reports) so they can reopen them from the workspace. Nothing leaves the device.",
          permission: "storage"
        },
        {
          justification: "The workspace panel with the capture button and the local report history; it opens only at the user's request (icon or right-click entry), never automatically.",
          permission: "sidePanel"
        },
        {
          justification: "Adds a single right-click entry, “Capture QA report with QA Lens by SyncOps”, which opens the workspace for the page the user right-clicked. No other menu items, no background reading of pages.",
          permission: "contextMenus"
        },
        {
          justification: "No host permission is held by default. Requested only so the capture can run on the site the user is viewing when they click; there is no standing host access and no background reading.",
          permission: "optional_host_permissions (http://*/*, https://*/*)"
        }
      ],
      privacyPolicyUrl: "/privacy/qa-lens"
    },
    privacyPolicy: {
      enabled: true,
      updatedAt: "2026-12-07",
      summary: "Everything runs locally in your browser, only when you click Capture. The extension makes no network calls and has no server — nothing is transmitted, ever. Reports are stored only in your browser’s local extension storage — at most 10, oldest dropped first — and you can delete any report at any time from the side panel.",
      intro: "QA Lens by SyncOps is a Chrome extension built by SyncOps Studio. It makes a client-ready QA report of the page you are viewing: a full-page screenshot you can pin comments on, plus the page’s technical snapshot (console entries, failed requests, tags and pixels, SEO basics, and Core Web Vitals for that load). This policy explains exactly what the extension reads, what it stores, and what it never does.",
      limitedUse: "QA Lens by SyncOps reads and screenshots the page the user asks it to capture, locally in the user’s browser, and transmits nothing to any server. Reports are stored only in the user’s local browser storage. User data is not sold, not shared with any third party, not used for purposes unrelated to the extension’s single purpose (making a QA report of the page the user is viewing), and not used to determine creditworthiness or for lending purposes.",
      sections: [
        {
          heading: "What the extension reads",
          body: "When you click \"Capture this page\", the extension reads the page you are viewing — its URL, title, meta tags, headings, images, scripts, the page globals its tracking libraries set, the entries in the page’s own Performance resource log, and its buffered Web Vitals entries — and it captures screenshots of the page by scrolling it, so the report can carry a full-page image.\n\nFrom the moment the capture starts, a small hook in the page also notes console errors and warnings, uncaught errors, and failed network requests the page itself makes, so they can be attached to the report. The hook only observes; it changes nothing about how the page behaves, and it sees nothing from before it was installed.\n\nAll of this reading happens **locally, in your browser, at the moment you ask for it**. The extension reads no page you have not asked it to capture, and it makes no network requests of its own — none."
        },
        {
          heading: "What the extension stores — on your device only",
          body: "- **Your reports.** Captured reports (screenshot, snapshot and your pinned comments) are kept in your browser’s local extension storage (`chrome.storage.local`) so you can reopen them from the workspace. At most 10 reports are kept; the oldest is dropped when the cap is reached. You can delete any report at any time from the side panel.\n- **Nothing else.** There is no account, no sign-in, and no settings stored by this extension in v1.0.0."
        },
        {
          heading: "What the extension never does",
          body: "- It **transmits nothing to any server**. The extension has no server, makes no network calls, and contains no analytics or tracking of its own.\n- It **never sells** user data, and never shares it with any third party — there is no transfer of any kind.\n- It never uses data for purposes unrelated to making the report you asked for, and never for creditworthiness or lending purposes.\n- It never browses or records your browsing history — the only URL it reads is the page you ask it to capture, and that URL is part of that report. It never reads your identity, your cookies, or your passwords."
        },
        {
          heading: "Contact",
          body: "SyncOps Studio — https://syncopsstudio.web.app"
        }
      ]
    }
};

export const DEFAULT_EXTENSIONS: ExtensionRecord[] = [
  PIXEL_AUDITOR_EXTENSION,
  SEO_LENS_EXTENSION,
  QA_LENS_EXTENSION,
];
