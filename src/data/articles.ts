/**
 * Studio field-notes dataset — the blog content model.
 *
 * DEFAULT_ARTICLES is the compiled-in fallback: /notes always renders,
 * even with no backend. The owner overrides everything from the Studio
 * Console (Firestore `platformConfig/articles`, mirrored to localStorage
 * in demo mode) — see src/lib/articles.ts.
 *
 * Copy rules: expert and honest. No invented client stats, no fake
 * results — only verifiable platform mechanics and public facts.
 * `body` is plain text (format v2 — see src/components/ArticleBody.tsx):
 * paragraphs are separated by blank lines, a short line in ALL CAPS (or
 * a line starting '## ') renders as a section heading, consecutive
 * '- ' lines render as a bullet list, [label](/path) and
 * [label](https://…) render as links, and the standalone block lines
 * [video: YOUTUBE_ID], [cta: SERVICE_LINE_ID] and [tool: TOOL_SLUG]
 * render as an embedded video, a service card and a tool card.
 */

/** The blog's category shelf — one bucket per corner of the studio's world. */
export const ARTICLE_CATEGORIES = [
  'Tracking & CAPI',
  'Analytics & Pixels',
  'Platform Guides',
  'AI-Built Apps',
  'Case Notes',
] as const;

export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

/** One platform-proof screenshot for the "Verified in the platform"
 * gallery: a WebP data URL (same console vault pipeline as the cover)
 * plus a one-line caption stating only what the shot proves. */
export interface ProofImage {
  src: string;
  caption: string;
}

/** Hard cap on proof images per note — a gallery, not a slideshow. */
export const MAX_PROOF_IMAGES = 4;

export interface Article {
  id: string; // slug, used in /notes/:id
  title: string;
  excerpt: string;
  body: string;
  tags: string[];
  published: boolean;
  publishedAt: string; // ISO date (yyyy-mm-dd)
  order: number;
  /** Cover image (WebP data URL from the console vault). */
  coverDataUrl?: string;
  /** Structured case-study fields — filled for 'case study' notes. */
  client?: string;
  problem?: string;
  fix?: string;
  result?: string;
  /* ---- Blog system v2 (2026-12-01) — all optional; posts written
   * before these fields existed load and render exactly as before. */
  /** Search-result title override; falls back to `title` when absent. */
  seoTitle?: string;
  /** Search-result description override; falls back to `excerpt`. */
  metaDescription?: string;
  /** The one search phrase this post is written for (console guidance). */
  focusKeyword?: string;
  /** Supporting phrases (comma-separated in the editor, up to 3) that the
   * SEO analysis checks for lightly — presence in the body is enough. */
  relatedKeyphrases?: string;
  /** Cornerstone post: a pillar others should link to. Ranks first in
   * related notes and in the editor's internal-linking suggestions. */
  cornerstone?: boolean;
  /** Slugs this post used to live under, recorded when its slug changes
   * on save — each one needs a hosting redirect (see the console's SEO
   * panel, which prints the exact firebase.json line). */
  previousSlugs?: string[];
  /** Shelf category — one of ARTICLE_CATEGORIES when set. */
  category?: string;
  /** Hero / embedded video: a bare YouTube video ID (11 chars). */
  videoYoutubeId?: string;
  /** Caption shown with the hero video. */
  videoTitle?: string;
  /** Last-edited date (ISO yyyy-mm-dd), stamped on every console save. */
  updatedAt?: string;
  /** "Verified in the platform" proof gallery (presentation only —
   * screenshots from the live job behind the note, never SEO data).
   * Capped at MAX_PROOF_IMAGES by the editor and the normaliser. */
  proofImages?: ProofImage[];
}

export const DEFAULT_ARTICLES: Article[] = [
  {
    id: 'why-your-roas-fell',
    title: "Why your ROAS fell — and why it isn't your media buyer's fault",
    excerpt:
      'Spend steady, reported ROAS sliding, CPA creeping up no matter how campaigns are restructured. In almost every stack we audit, the buying is fine — the measurement underneath it is what broke.',
    tags: ['attribution', 'ios & att', 'server-side tracking'],
    published: true,
    publishedAt: '2026-11-10',
    order: 0,
    category: 'Tracking & CAPI',
    cornerstone: true,
    focusKeyword: 'ROAS fell',
    relatedKeyphrases: 'signal loss, server-side tracking, deduplication',
    seoTitle: 'Why Your ROAS Fell: Signal Loss, Not Bad Media Buying',
    metaDescription:
      'Spend steady, but ROAS fell? The buying is rarely the problem — signal loss is. How server-side tracking restores the conversions platforms stopped seeing.',
    body: `Somewhere between 2021 and today, most e-commerce brands watched the same chart bend the wrong way: spend steady or rising, reported ROAS sliding, and cost per acquisition creeping up no matter how the campaigns were restructured. The instinct is to blame the media buying. In almost every stack we audit, the media buying is fine. The measurement underneath it is what broke.

WHAT ACTUALLY CHANGED

Three shifts stacked on top of each other. Apple's App Tracking Transparency, shipped with iOS 14.5 in April 2021, made cross-app tracking opt-in — and most users declined; Meta publicly estimated a $10 billion revenue impact from ATT in 2022 alone. Safari's Intelligent Tracking Prevention and Firefox's Enhanced Tracking Protection began capping or blocking the cookies that browser pixels depend on, in some cases deleting them within days. And ad blockers quietly removed the pixel from a meaningful share of sessions before it ever fired.

The result is signal loss: purchases that happen but are never reported back to the ad platform — or are reported late, duplicated, or stripped of the identifiers the platform needs to act on them.

WHY THE PLATFORM CARES MORE THAN YOU DO

Modern ad platforms are optimisation machines. Meta, Google and TikTok don't just report on your conversions — they train on them. Every purchase event you send back teaches the delivery system who to find next. When a slice of those events goes missing, two things happen at once. Your reports understate performance, so good campaigns look mediocre. And the algorithm optimises toward the subset of buyers it can still see, which is rarely a representative sample. Budgets drift toward the measurable, not the profitable.

WHAT SERVER-SIDE TRACKING ACTUALLY FIXES

Server-side tracking moves the source of truth from the visitor's browser to your own server. Instead of relying on a pixel that can be blocked, capped or stripped, your store sends purchase events directly to each platform's Conversions API — Meta CAPI, the TikTok Events API, Google's enhanced conversions and Measurement Protocol — from infrastructure you control.

That restores three things. Completeness: the event fires because your server sends it, not because a browser allowed it. Timing: events arrive in near-real time instead of being delayed or dropped. Identity: each event can carry properly consented, hashed customer identifiers — email, phone, click IDs — which is exactly what [match-quality scores](/notes/emq-explained) are built from.

[Deduplication](/notes/deduplication-explained) is the discipline that makes it safe: every event carries an event ID shared between the browser pixel and the server copy, so the platform counts each purchase once, not twice.

WHAT IT DOESN'T FIX

Server-side tracking is not a loophole around consent, and it doesn't resurrect tracking that users refused. Events should only be sent with a lawful basis and honoured consent signals — Consent Mode and the platforms' consent flags exist for exactly this. It also doesn't fix a broken offer, weak creative or a leaking checkout. It fixes the measurement layer, which is the layer everything else is judged by.

If your ROAS slid while your product, pricing and creative stayed roughly constant, the honest first step is not a new campaign structure. It's an audit of how many of your conversions your ad platforms actually receive, and how good the data attached to them is. That's a knowable number, and it's where we start every engagement.

If your ROAS fell while your product, pricing and creative held steady, treat it as a measurement problem until proven otherwise. Two free checks give you a first read on your own stack. The [Lost-Conversions Calculator](/tools/lost-conversions-calculator) estimates the revenue your platforms never see. The [Signal Leakage Estimator](/tools/signal-leakage-estimator) runs the same loss from the revenue side — spend and reported ROAS in, the unreported share out. The [Tracking Checker](/tools/tracking-checker) shows what your site exposes today. And when the repair is a rebuild, that is the work of [CAPI Infrastructure, done for you](/services/capi). ROAS fell for a reason — in most stacks we audit, the reason is findable in an afternoon.

[cta: capi]`,
  },
  {
    id: 'emq-explained',
    title: 'EMQ explained: the score that decides how hard your data works',
    excerpt:
      'Every server-side event you send to Meta carries a score you didn\'t set: Event Match Quality, 0 to 10. It is the platform\'s own verdict on whether your customer data is good enough to match against real people.',
    tags: ['event match quality', 'meta capi', 'data quality'],
    published: true,
    publishedAt: '2026-10-27',
    order: 1,
    category: 'Tracking & CAPI',
    focusKeyword: 'event match quality',
    relatedKeyphrases: 'fbc, fbp, match rates',
    seoTitle: 'Event Match Quality (EMQ): What It Means, How to Raise It',
    metaDescription:
      "Event Match Quality is Meta's 0–10 verdict on your server-side data. What the score measures, which identifiers raise it, and how to read your Purchase score.",
    body: `Every server-side event you send to Meta carries a score you didn't set: Event Match Quality — EMQ. It runs from 0 to 10. It sits in Events Manager next to every event, and most advertisers never look at it. That's a mistake. EMQ is the platform's own verdict on your customer data. It says whether that data is good enough to match against real people.

WHAT EMQ ACTUALLY MEASURES

When your server sends a purchase event, it can attach customer information parameters. The list runs: email address, phone number, first and last name, city, postcode, country. It also includes date of birth and gender. And it includes platform identifiers like the click ID (fbc), the browser ID (fbp) and your own external ID. Meta expects these values hashed — SHA-256, applied on your side before sending. It then compares them against its own records. EMQ reflects how many of those parameters you sent and how successfully they matched a Meta account.

A purchase event with no customer data scores near the bottom. The platform knows a purchase happened, but not who bought. The same event can score far higher with a hashed email, phone, fbc and fbp attached. Meta can then tie it to a person with confidence.

WHY MATCHING IS THE WHOLE GAME

Matched events do three jobs. They attribute the conversion to the right ad, so reporting reflects reality. They feed the delivery algorithm high-quality training signals. And they build audiences — website custom audiences and lookalikes are only as good as the identities underneath them. A low-EMQ setup doesn't just under-report; it teaches the platform from a blurry picture of your buyers.

WHAT RAISES EMQ — AND WHAT DOESN'T

The biggest gains come from capturing identifiers at the moment they exist. Email and phone collected at checkout come first, sent hashed and correctly formatted. Phone numbers go in international format. Emails are lowercased and trimmed before hashing, exactly as the platform's specification requires. Formatting errors are silent killers: the event is accepted, the parameter just never matches.

Click and browser IDs matter just as much. The fbc parameter is built from the fbclid that arrives when someone clicks your ad. Your stack has to persist it — in a first-party cookie or your own storage — until the purchase happens. Without it, the server event loses its strongest link back to the click. First-party cookies set from your own domain, including via a custom subdomain for your tagging server, survive far longer than third-party ones.

More parameters help only when they're real. Stuffing events with guessed or stale data doesn't raise match rates. And sending data you have no right to send is a compliance problem, not a growth tactic. EMQ rewards accurate, consented data — which is why the score is such a useful audit signal in the first place.

HOW TO READ YOUR OWN SCORE

Open Events Manager and pick your pixel or dataset. Then look at the EMQ shown per event. Purchase is the event that matters most. Scores are directional, not absolute. They vary by region, by how much of your traffic is logged in, and by checkout design. A guest checkout with an email field will always out-match a one-tap wallet flow that shares nothing. What you're looking for is a gap. Browser and server events scoring very differently points at fixable plumbing, not at your product. A Purchase score far below your other events points the same way.

EMQ is not a vanity metric. It's the shortest summary of whether your server-side setup is doing its job. It's also the first number we check. Everything downstream of it — attribution, optimisation, audiences — inherits its quality.

If your Purchase score shows the gap, the repair usually sits in two places. The first is the [deduplication discipline](/notes/deduplication-explained) that keeps browser and server pairs merging. The second is the plumbing itself — the work of our [CAPI Infrastructure service](/services/capi). The same missing identifiers are often why [reported ROAS fell](/notes/why-your-roas-fell) in the first place. So check your own stack first. The [Tracking Checker](/tools/tracking-checker) shows what your site exposes, and the [Lost-Conversions Calculator](/tools/lost-conversions-calculator) estimates what a weak score costs. Where the events themselves are missing or malformed, that is an [Analytics & Pixel Setup](/services/analytics) problem. It is the other half of raising Event Match Quality. And when the events are not arriving at all, work through [the token, dataset and test-code checks](/notes/meta-capi-events-not-showing) before anything else.

[cta: capi]`,
  },
  {
    id: 'tiktok-purchase-that-never-fired',
    title: 'The Purchase event that never fired: a TikTok Events API repair',
    excerpt:
      'A live store, real orders every day — and TikTok had not recorded a single Purchase in three days. The pixel was installed correctly. The event was wired to a page your customers never actually reach.',
    tags: ['tiktok events api', 'case study', 'deduplication'],
    published: true,
    publishedAt: '2026-11-20',
    order: 2,
    client: 'An online academy selling courses through its own WooCommerce store',
    problem:
      'The TikTok pixel was installed and the Purchase event was wired to the order-confirmation page — a page customers never actually reach after paying. Over three days of live orders, TikTok recorded zero purchases.',
    fix: "Moved the Purchase event off the confirmation page and fired it from the completed order itself, server-side through the TikTok Events API, with the order's real value and identifiers attached — so a purchase is recorded when a payment completes, not when a page happens to load.",
    result:
      "Purchase events began landing in TikTok from real orders, proven in the platform's own event data — the academy's campaigns could finally optimise against actual sales.",
    category: 'Case Notes',
    focusKeyword: 'tiktok events api',
    relatedKeyphrases: 'purchase event, deduplication, test events',
    seoTitle: 'TikTok Events API: The Purchase Event That Never Fired',
    metaDescription:
      'Real orders, zero Purchases in TikTok for three days. How a TikTok Events API repair moved the Purchase event from the thank-you page to the order itself.',
    body: `This is a real repair from our studio practice, shared with the client's details removed. An online academy selling courses through its own store had the full TikTok setup on paper: the pixel installed through Google Tag Manager, a Purchase event configured on the order-confirmation page, and a server-side Events API connection alongside it. Orders were coming in. TikTok's data showed no purchases at all.

THREE DAYS, ZERO PURCHASES

The first step in any repair is to stop guessing and watch real traffic. Over three days of live orders, the browser Purchase event never fired once. Not intermittently — never. The thank-you page was the problem: between payment gateways returning customers to different screens, redirects, and confirmation pages that many buyers simply never land on, an event that depends on a specific page loading in a specific browser is an event designed to go missing.

This is the most common server-side failure we see, and it is invisible from inside the ad account. The campaigns keep spending. The platform optimises on whatever weaker signals it can find. The advertiser blames the targeting.

THE FIX: FIRE FROM THE ORDER, NOT THE PAGE

We rebuilt the event at the one moment that is always true: the order itself. When an order is paid, the store generates the Purchase event from the order data — value, currency, contents — and sends it to TikTok's Events API directly. No page needs to load. No browser needs to cooperate. If the order exists and is paid, the event fires.

Two disciplines made it safe. First, [deduplication](/notes/deduplication-explained): the remaining browser-side Purchase tags in the tag manager were paused, so the order-based event is the single source — one purchase, counted once. Second, naming: TikTok renamed its checkout event from CompletePayment to Purchase, and events sent under mismatched names never deduplicate and never train delivery properly. Every source now speaks the same event name.

HOW IT WAS PROVEN

Not with a dashboard screenshot — with real orders. A paid order of 120 SAR was placed and watched arriving in TikTok's Test Events, fired by the order, with the correct value. Then the test configuration was removed and a second real order, 99 SAR, flowed into the live data and was accepted by the Events API. Both events existed because money had actually moved, which is the only proof that matters for a Purchase event.

THE LESSON

If your conversion event lives on a thank-you page, you do not have conversion tracking — you have a hope. Anchor revenue events to the transaction system that records the money, send them server-side, keep exactly one source per event, and prove the repair with a real order before you call it done.

This failure is invisible from inside the ad account, but it is not rare — and it is the same signal loss behind [falling reported ROAS](/notes/why-your-roas-fell) on other platforms. The full repair record sits on our [case studies](/case-studies) page. You can check what your own site exposes with the [Tracking Checker](/tools/tracking-checker). And when an event has to be rebuilt at the order, that is [CAPI Infrastructure](/services/capi) work — TikTok Events API repairs included.

[cta: capi]`,
  },
  {
    id: 'microsoft-ads-account-reinstated',
    title: 'Suspended on Monday, reinstated in a day: a Microsoft Ads appeal, documented',
    excerpt:
      'A suspended Microsoft Advertising account is not always the end of the road. This one came back in about one business day — because the appeal treated the review like what it is: a documentation check, not an argument.',
    tags: ['microsoft ads', 'case study', 'account recovery'],
    published: true,
    publishedAt: '2026-11-25',
    order: 3,
    client: 'A US home-services company advertising on Microsoft Ads',
    problem:
      'The account was suspended — campaigns dead, no warning email that explained anything actionable, and a support trail that led in circles. An automated system had flagged something, and nothing in the account told the owner what, or how to answer it.',
    fix: "Built the appeal as an evidence pack rather than an argument: the business's legal identity and how it operates, what it advertises and why that complies with Microsoft's policies, and the activity that likely triggered the flag addressed point by point — written for this one account, with its own facts, no templates.",
    result:
      'The account was reinstated in about one business day — verification and appeal approved, campaigns able to run again — against an honestly-set expectation of several business days. Follow-on UET conversion tracking is now in progress, so the reopened account does not run blind.',
    category: 'Case Notes',
    focusKeyword: 'microsoft ads account suspended',
    relatedKeyphrases: 'UET tag, appeal, reinstatement',
    seoTitle: 'Microsoft Ads Account Suspended: An Appeal, Documented',
    metaDescription:
      'A Microsoft Ads account suspended on Monday was reinstated in about a business day. The evidence pack that did it — and the UET tracking that has to follow.',
    body: `Another real case from the studio, anonymised. A US home-services company opened Microsoft Advertising to find the account suspended. Campaigns were dead. No warning email explained anything actionable, and the support trail mostly led in circles. Account suspensions feel personal. To the platform, they are paperwork. An automated system flagged something. A human reviewer will reverse it only if the file answers their questions first.

WHAT A WORKING APPEAL ACTUALLY CONTAINS

Reviewers do not reinstate accounts because a message is polite or urgent. They reinstate when the business can be proven real and the flagged risk is explained. The appeal we prepared was built as a small evidence pack. It held the business's legal identity and how it operates. It set out what the business advertises, and why that complies with Microsoft's policies. And it gave a clear account of the activity that likely triggered the flag. Each point was addressed in turn, rather than denied in general terms.

No templates, no mass-submitted wording. Appeals written for one account, with that account's own facts, read differently to a reviewer. They do not sound like the copied text reviewers see a hundred times a day. And they are decided differently.

THE TIMELINE, HONESTLY

The expectation we set with the client was a decision window of several business days, possibly longer. The reinstatement came through in about one business day. Verification approved, appeal approved, account live again. The client was back inside Microsoft Advertising, looking at the campaign-creation screen. That speed is not a promise we make anyone — review queues are the platform's, not ours. What is ours is the quality of the file the reviewer opens.

WHAT HAPPENS AFTER THE DOOR REOPENS

A reinstated account with no measurement is a second chance spent blind. The follow-on work is the phase now in progress for this client, and we are transparent about that. It is the UET tag installed on the store. It is a properly defined Purchase conversion goal. And it is a short watch period, to confirm real conversions are being recorded before budgets scale again. Reinstatement gets you back in the room. Tracking is what makes being in the room worth paying for.

THE LESSON

Treat a suspension as a documentation problem first and a catastrophe second. Keep your business records within reach. Write the appeal to the reviewer's checklist rather than to your own frustration. And set honest timelines. Accounts come back when the evidence is boring, complete and true.

The full record sits with our other [case studies](/case-studies). What happens next matters as much as the reinstatement: the follow-on [UET measurement setup](/services/analytics) is what stops the reopened account running blind. An account that cannot see its conversions repeats the same disease as [falling reported ROAS](/notes/why-your-roas-fell) — measurement, not media. Check what your own site exposes with the [Tracking Checker](/tools/tracking-checker). And a Microsoft Ads account suspended this week is usually a documentation gap, not a verdict: start with the evidence pack, not the panic. The same evidence-first approach recovered a [Google Merchant Center account suspended for misrepresentation](/notes/gmc-misrepresentation-recovery). Different platform, same checklist discipline.

[cta: analytics]`,
  },
  {
    id: 'deduplication-explained',
    title: 'One purchase, counted once: deduplication, explained honestly',
    excerpt:
      'Run a browser pixel and a server API together and every purchase arrives twice. Deduplication is the discipline that merges them into one event — and the first thing that silently breaks when it is done casually.',
    tags: ['deduplication', 'meta capi', 'server-side tracking'],
    published: true,
    publishedAt: '2026-11-28',
    order: 4,
    category: 'Tracking & CAPI',
    cornerstone: true,
    focusKeyword: 'deduplication',
    relatedKeyphrases: 'event_id, event ID, counted twice',
    seoTitle: 'Deduplication Explained: One Purchase, Counted Once',
    metaDescription:
      'Run a pixel and a server API together and every purchase arrives twice. Deduplication merges the pair into one event — here is how it works and what breaks it.',
    body: `The moment a store adds server-side tracking alongside its browser pixel, it creates a new problem. That move is exactly what we recommend. But now every purchase arrives at the ad platform twice. Once from the customer's browser, once from the server. If the platform counted both, your conversion numbers would double overnight. Your ROAS would look miraculous, and your campaigns would optimise toward fiction. Deduplication is what stands between that outcome and the truth.

HOW THE PLATFORMS MERGE TWO EVENTS INTO ONE

Meta, TikTok and the others solve this the same way. They use identity by name and number. When the browser event and the server event carry the same event name and the same event ID, they merge. The platform treats them as two reports of one happening. It keeps the richer of the two. Meta's window for that merge is 48 hours. The pair must match on the event name and the event_id. For web events, they must also sit within the same pixel or dataset. TikTok's Events API works the same way with its own event_id. No shared ID, no merge: two events, counted twice, and no warning anywhere in the interface that it happened.

This is why the event ID has to be born in one place. In a sound setup, a single ID is generated per real-world action — per order, per lead, per signup. That ID is handed to both the browser tag and the server payload. The moment the browser invents one ID and the server invents another, deduplication is already lost. Everything downstream inherits the double count.

WHAT BREAKS IT IN PRACTICE

Three failure modes cover almost every broken stack we audit. First, mismatched names. The browser sends one event name; the server sends another. TikTok's rename of its checkout event, from CompletePayment to Purchase, stranded exactly this kind of pair. It left two halves of the same purchase speaking different languages. Second, regenerated IDs. A thank-you page that mints a fresh ID on every load will deduplicate against nothing. A page refresh then becomes a second conversion. Third, double sources. Two server integrations can both send the same event with different IDs. So can a native platform app plus a custom setup. Each one is individually correct; together they are a double count.

The mirror-image failure exists too, and it is quieter. Some events never fire at all, because the browser half depended on a page the customer never reached. Deduplication discipline and source discipline are the same discipline — one event, one source of truth, one ID.

HOW TO CHECK YOUR OWN STACK

You do not need to take anyone's word for any of this. The platforms show their work. In Meta's Events Manager, open your dataset and look at a single event. A healthy setup shows browser and server events arriving and being deduplicated. The deduplicated share is visible in the event details. Test Events tells the same story live. Fire one purchase and watch whether it lands once, marked as deduplicated, or twice as strangers. On TikTok, Test Events shows the same merge for Events API traffic. It is the merge that saved the count in our [TikTok Purchase repair](/notes/tiktok-purchase-that-never-fired). There, the event had to be rebuilt at the order first.

If you see two unmerged purchases for one order, your campaigns are training on inflated numbers. Every optimisation decision since then has been slightly wrong. If you see one clean, deduplicated event with a strong [match score](/notes/emq-explained), your measurement layer is doing its job. The difference between those two states is rarely money. It is almost always just care about IDs.

OpenAI's platform follows the same rule — our [ChatGPT Ads measurement guide](/notes/chatgpt-ads-measurement-guide) applies it there. To check your own stack, start free. The [Tracking Checker](/tools/tracking-checker) shows what your site exposes. The [dataLayer Validator](/tools/datalayer-validator) checks the events underneath. When the IDs themselves have to be rebuilt, that is [CAPI Infrastructure](/services/capi) work. The same discipline carried a [Pinterest CAPI build for a Kajabi course business](/notes/pinterest-capi-kajabi-deduplication). There, every checkout had to count exactly once.

[cta: capi]

[tool: tracking-checker]`,
  },
  {
    id: 'meta-capi-events-manager-proof',
    title: 'The server events that never arrived: a Meta Conversions API repair',
    excerpt:
      'The pixel fired, the dashboard looked alive — but Meta was only ever hearing half the story. The server-side tag sat on the wrong trigger, and match quality paid for it.',
    tags: ['meta capi', 'case study', 'server-side tracking'],
    published: true,
    publishedAt: '2026-11-04',
    order: 5,
    client: 'A furniture retailer selling online from Uruguay',
    problem:
      'The Meta pixel fired on the site, but the server-side Conversions API tag was attached to the wrong trigger, so server events for key steps never reached Meta at all. Event Match Quality sat at 4.4 out of 10, and checkout and purchase had no server backup against iOS and ad-blocker losses.',
    fix: 'Rebuilt the web and server GTM containers: the CAPI tag moved onto the correct trigger covering all seven funnel events, browser and server events paired with the same event_id for deduplication, click IDs (fbc/fbp) and customer identifiers forwarded from the web container, and the full advanced-matching set sent wherever the shopper\'s identity exists.',
    result:
      'In Meta Events Manager, PageView and ViewContent now arrive from both browser and server (shown as "Multiple"), and their match quality rose from 4.4 to 5.0 out of 10 on live traffic.',
    category: 'Case Notes',
    focusKeyword: 'conversions api',
    relatedKeyphrases: 'event_id, gtm containers, match quality',
    seoTitle: 'Conversions API Repair: Server Events That Never Arrived',
    metaDescription:
      'The pixel fired and the dashboard looked alive, but the server-side Conversions API tag sat on the wrong trigger. The repair, and the Events Manager proof.',
    body: `This is a real repair from our studio practice, shared with the client's details removed. A furniture retailer selling online had both halves of the modern Meta setup on paper: a browser pixel and a server-side Conversions API connection through Google Tag Manager. Events Manager told a different story — the server half was contributing almost nothing.

THE TAG WAS SITTING ON THE WRONG TRIGGER
We audited both GTM containers parameter by parameter. The web container was sound; in the server container, the Conversions API tag was attached to a trigger that key funnel events never hit, which made server-side ViewContent impossible and left checkout and purchase with no server backup at all. Match quality on the events that did arrive sat at 4.4 out of 10.

WHAT THE REPAIR CHANGED
The CAPI tag moved onto a trigger covering all seven funnel events. Browser and server events now carry the same event_id so Meta deduplicates each pair, the click identifiers (fbc and fbp) and customer identifiers are forwarded from the web container, and the full advanced-matching set is sent wherever the shopper's identity exists. On live traffic, PageView and ViewContent now show in Events Manager as arriving from both browser and server, with [match quality](/notes/emq-explained) up from 4.4 to 5.0.

An audit like this runs in a fixed order, and the order matters. The trigger comes first. An event the tag never fires on cannot be sent at all. Pairing comes next. Without one shared event_id, the server copy counts as a second event instead of a backup. Identifiers come last. They decide match quality once the event arrives. A reader can run the same checks. In Events Manager, open any funnel event and look at its source. A healthy setup shows both browser and server, not browser alone.

Two disciplines in this repair generalise. The first is [deduplication](/notes/deduplication-explained): one event_id shared by the browser and server copies, so each purchase counts once. The second is proof in the platform's own tools, watched live as real events land. Check what your own site exposes with the [Tracking Checker](/tools/tracking-checker). When the server half has to be rebuilt, that is [CAPI Infrastructure](/services/capi) work.

[cta: capi]`,
  },
  {
    id: 'chatgpt-ads-measurement-guide',
    title: 'ChatGPT Ads, measured properly: a plain-English guide to the pixel, the API and the proof',
    excerpt:
      'OpenAI\u2019s ad platform is new, but its measurement works the way every mature platform\u2019s does: a browser pixel, a server-side Conversions API, and deduplication holding the two together. Here is what each piece does, what a correct setup looks like, and how to prove it works.',
    tags: ['chatgpt ads', 'measurement', 'conversions api'],
    published: true,
    publishedAt: '2026-12-01',
    order: 6,
    category: 'Platform Guides',
    cornerstone: true,
    focusKeyword: 'conversions api',
    relatedKeyphrases: 'chatgpt ads, oppref, measurement pixel',
    seoTitle: 'Conversions API for ChatGPT Ads: Pixel, Proof & Setup',
    metaDescription:
      "ChatGPT Ads reporting is only as good as the signals you send. The pixel, the server-side Conversions API, and the proof routine that shows it works.",
    body: `ChatGPT now carries advertising, and OpenAI's Ads Manager is where the campaigns live. If you advertise there — or plan to — the reporting question arrives immediately: which of your sales did this channel actually cause? OpenAI answers it the same way Meta and TikTok learned to: with a measurement stack you install on your own site. This guide explains that stack in plain English — what each piece does, what a correct setup looks like, and how to verify it with the platform's own tools instead of taking anyone's word for it.

WHAT ADS MANAGER REPORTS

Ads Manager reports the campaign basics: impressions, clicks, conversions and return on ad spend (ROAS). Those numbers are only as good as the conversion signals your site sends back. An ad platform cannot invent your purchases — it can only count the ones your measurement reports to it, matched to the clicks it delivered. Weak signals in, weak reporting out, and an optimisation system learning from a partial picture of your buyers. That is the whole reason the rest of this guide exists.

THE TWO SIGNALS: PIXEL AND CONVERSIONS API

The first signal is the OpenAI Measurement Pixel: a small piece of code on your site, usually placed through Google Tag Manager, that reports events from the visitor's browser — page views, sign-ups, leads, purchases. It also carries the click reference (OpenAI calls it oppref) that ties a visit back to the ad click that caused it, which is what lets a later purchase be credited to that click.

The second signal is the server-side Conversions API. Instead of relying on the browser, your server sends the same conversion events directly to OpenAI. Server-side sending survives the things that quietly kill browser pixels: ad blockers, strict browser privacy settings, and the simple fact that many buyers never sit on a thank-you page long enough for a browser event to fire.

A correct setup runs both. The pixel catches the journey; the API anchors the money events to the transaction itself.

DEDUPLICATION: ONE PURCHASE, COUNTED ONCE

Run both signals and every purchase arrives twice — once from the browser, once from the server. The discipline that makes that safe is the same one Meta and TikTok use: each event carries an event_id, generated once per real-world action, and shared by the browser copy and the server copy. OpenAI merges the pair into a single conversion. Different IDs, no merge — the purchase counts twice, ROAS inflates, and the platform optimises toward fiction. Our [deduplication field note](/notes/deduplication-explained) covers the mechanics in depth; they apply here unchanged.

Matching matters alongside counting. Events can carry consented customer identifiers — email and phone, hashed with SHA-256 before sending, never in plain text — so the platform can tie a conversion to the person who clicked. More real, consented identifiers mean better matching; guessed or scraped data helps nothing and breaks the rules the channel runs on.

WHAT A CORRECT SETUP LOOKS LIKE

In practice, a sound ChatGPT Ads measurement setup has five properties. The pixel is installed once, through a tag manager, with the standard events — purchase, lead, sign-up — mapped to your real funnel rather than to page loads alone. The click reference survives the journey from landing page to checkout, so the server event can still be credited to the click. The Conversions API sends the revenue events from the order system, not from a page. Every event carries one shared event_id across its browser and server copies. And consent is wired honestly: where a consent banner runs, the pixel waits for consent, the way it should on every platform.

HOW TO VERIFY IT — IN THE PLATFORM'S OWN TOOLS

You never have to trust a screenshot of a dashboard. Like the other platforms, OpenAI provides test and debug tooling where incoming events can be watched as they arrive. The proof routine is the one we use on every platform: place a real order, watch the purchase event arrive in the test view, confirm it appears once — deduplicated — with the correct value, then remove the test configuration and watch a second real event flow into the live data. If an event arrives twice, or not at all, the setup is not done, whatever the invoice says.

THE HONEST LIMITS

Three, stated plainly. The channel is young: its reporting is less battle-tested than Meta's or Google's, and features will keep moving. Attribution is still attribution — a matched conversion is strong evidence, not a courtroom proof, and no platform's ROAS number should be read as exact. And measurement cannot rescue a weak offer: if the product or the landing page does not convert the traffic that arrives, better counting only tells you so faster. What measurement does guarantee is that the decisions you make are made on true numbers.

WHERE THE STUDIO FITS

This is a service, not a product you rent: our ChatGPT Ads Measurement line installs the pixel and the Conversions API on your stack, deduplicates them on one event_id, and proves the result in the platform's own test tools before calling it done — the same Verification Guarantee as our Meta and TikTok work. The guide above is the whole method, in the open. If you'd rather it were simply done for you, that is what the service line is for.

Two free tools support the setup. The [UTM Builder](/tools/utm-builder) keeps campaign URLs disciplined, so ChatGPT clicks land in the right channel. The [Tracking Checker](/tools/tracking-checker) shows what your site exposes before you spend. The done-for-you version is our [ChatGPT Ads Measurement service](/services/chatgpt-ads) — pixel, Conversions API and proof, at a published price.

[cta: chatgpt-ads]`,
  },
  {
    id: 'pinterest-capi-kajabi-deduplication',
    title: 'Every checkout, counted once: Pinterest CAPI for a Kajabi course business',
    excerpt:
      "A course creator's Pinterest ads were flying half-blind — browser events only, thinned by iOS and ad blockers. The fix was a server container, one shared event_id per conversion, and testing before anything went live.",
    tags: ['pinterest capi', 'case study', 'deduplication'],
    published: true,
    publishedAt: '2026-11-12',
    order: 7,
    client: 'A course creator selling programmes through Kajabi',
    problem:
      'Pinterest received only browser tag events, which iOS restrictions and ad blockers quietly thin out — and a naive server add-on would have counted every sale twice, corrupting the data the campaigns optimise against.',
    fix: 'Built web and server GTM containers for the full funnel: server-side Pinterest CAPI tags for page views, sign-ups and checkouts, each server event carrying the same event_id as its browser twin so Pinterest deduplicates the pair, with test mode on until every event was verified in Pinterest\'s test tools.',
    result:
      'Delivered with both containers verified event by event, and the client rated the delivered work 4.7 out of 5.',
    category: 'Case Notes',
    focusKeyword: 'pinterest capi',
    relatedKeyphrases: 'event_id, test mode, kajabi',
    seoTitle: 'Pinterest CAPI on Kajabi: Every Checkout, Counted Once',
    metaDescription:
      'A Kajabi course business advertised on Pinterest with browser events only. How server-side Pinterest CAPI, one shared event_id, and test-first proof fixed it.',
    body: `This engagement is shared with the client's details removed. A course creator selling programmes through Kajabi advertised on Pinterest with only the browser tag in place. Every iOS restriction and every ad blocker quietly removed conversions Pinterest never heard about — and the obvious fix, bolting on server events, carried its own risk: count each sale twice and the data becomes worse than incomplete.

ONE EVENT, TWO PATHS, ONE ID
We built matched web and server GTM containers. The browser tag and the server-side Pinterest CAPI tags fire for the same funnel events — page views, sign-ups, checkouts — and each pair shares the same event_id, which is the key Pinterest uses to deduplicate them. Every event tag carries its own identifiers, and the server tags stayed in test mode until each event was seen landing correctly in Pinterest's test tools.

PROVEN BEFORE IT WAS PUBLISHED
Both containers were reviewed event by event before delivery — triggers, identifiers and forwarding all checked — so what went live was the setup that had already been seen working, not a first attempt.

Test mode is what made that proof possible. Server events could be sent and watched inside Pinterest's test tools before anything went live. Nothing in test mode touches the live data the campaigns learn from. Each event was then checked on three points. Did it fire on the right trigger? Did it carry its identifiers? Did its event_id match the browser twin exactly? A checkout that lands twice in testing is a warning, not a result. It means the pair will double-count in live data too. Only when every event landed once, merged, did the containers publish.

The discipline underneath is the same one Meta and TikTok run on. Our [deduplication field note](/notes/deduplication-explained) covers the merge mechanics in depth. It is the same server-side shape we first shipped for [an X advertiser back in 2022](/notes/x-twitter-pixel-capi-integration). The full record sits with our other [case studies](/case-studies). Check what your own site exposes with the [Tracking Checker](/tools/tracking-checker). When a platform's server half has to be built properly, that is [CAPI Infrastructure](/services/capi) work.

[cta: capi]`,
  },
  {
    id: 'gmc-misrepresentation-recovery',
    title: 'Suspended for "misrepresentation": a Google Merchant Center recovery',
    excerpt:
      "A misrepresentation suspension reads like a verdict, but it is usually a checklist: Google could not verify the business from what the site and the feed showed. Fix what Google checks, then ask for the review.",
    tags: ['google merchant center', 'case study', 'account recovery'],
    published: true,
    publishedAt: '2026-11-25',
    order: 8,
    client: 'An e-commerce store selling through Google Shopping',
    problem:
      "The Merchant Center account was suspended for misrepresentation — products disapproved, free listings and Shopping ads dead — and the stated reason gave no clue which of Google's trust checks the store was failing.",
    fix: 'Audited the store and feed the way Google\'s reviewers do: business identity and contact details visible and consistent, shipping, returns and payment policies published and matching the feed, product data corrected so titles, prices, availability and identifiers agree with the landing pages — then a review requested with the fixes in place.',
    result:
      "The suspension was lifted on review, and the store's products were approved to show on Google again.",
    category: 'Case Notes',
    focusKeyword: 'google merchant center',
    relatedKeyphrases: 'misrepresentation, suspension, product data',
    seoTitle: 'Google Merchant Center Suspended for Misrepresentation?',
    metaDescription:
      'A Google Merchant Center suspension for misrepresentation is usually a checklist, not a verdict. What Google checks, what we fixed, and how the review passed.',
    body: `This recovery is shared with the client's details removed. An e-commerce store woke to a suspended Google Merchant Center account: products disapproved, free listings gone, Shopping ads dead. The stated reason — misrepresentation — names a policy area, not a cause, and Google does not tell you which trust check you failed.

READ THE ACCOUNT THE WAY THE REVIEWER DOES
A misrepresentation review is a verification exercise. The reviewer compares three stories — what the website says, what the feed says, and what Google's own data says — and suspends when they do not agree. We audited all three: whether the business identity and contact details are visible and consistent, whether shipping, returns and payment policies are published and match reality, and whether product data (titles, prices, availability, identifiers) agrees with the landing pages it sends shoppers to.

FIX FIRST, THEN APPEAL
Every mismatch found was corrected before the review was requested, so the reviewer met a store whose paperwork already answered their questions. The suspension was lifted on review and the products were approved to show on Google again.

The three stories have a natural order. Identity comes first. A reviewer who cannot confirm the business is real stops there. Policies come next, because they are promises the store makes in public. Product data comes last, checked field by field against the pages it points to. A reader can run a first pass alone. Open your store as a stranger would. Can you find who runs it, and how to reach them? Do the shipping and returns pages match what the feed claims? Does each product page agree with its own feed row, on price and on availability?

It is the same documentation-first shape as our [Microsoft Ads reinstatement](/notes/microsoft-ads-account-reinstated). Fix what the reviewer checks, prove it, then ask. The full record sits with our other [case studies](/case-studies). Check what your own site exposes with the [Tracking Checker](/tools/tracking-checker). When the store's measurement needs the same treatment, that is [Analytics & Pixel Setup](/services/analytics) work. A Merchant Center suspension is a checklist before it is a verdict: work the checklist first.

[cta: analytics]`,
  },
  {
    id: 'x-twitter-pixel-capi-integration',
    title: 'X ads with a server-side memory: pixel + Conversions API, deduplicated',
    excerpt:
      "From our 2022 practice, before CAPI was fashionable: an X advertiser's browser pixel was the only signal the campaigns had. We added the server-side half — and made sure the two halves never double-counted.",
    tags: ['x ads', 'case study', 'conversions api'],
    published: true,
    publishedAt: '2022-12-01',
    order: 9,
    client: 'An advertiser running paid campaigns on X (then Twitter)',
    problem:
      'Conversions were tracked by the browser pixel alone, so every blocked or dropped tag was a sale X never learned about — and the campaigns optimised on partial data.',
    fix: 'Installed and verified the X pixel across the funnel and added server-side Conversions API events sharing the same event identifiers as the browser events, so X receives each conversion once, from whichever path survives.',
    result:
      'The setup was delivered and verified, and the client rated the work 5.0 out of 5.',
    category: 'Case Notes',
    focusKeyword: 'conversions api',
    relatedKeyphrases: 'browser pixel, event identifiers, server-side',
    seoTitle: 'Conversions API for X Ads: Pixel + Server, Counted Once',
    metaDescription:
      "From 2022 practice: an X advertiser's pixel was the only signal. How we added server-side Conversions API events on shared IDs, each conversion counted once.",
    body: `This engagement dates from 2022 and is shared with the client's details removed. An advertiser running paid campaigns on X (then Twitter) tracked conversions with the browser pixel alone. Every blocked script and dropped tag was a conversion the platform never learned about, and the campaigns optimised on whatever partial data survived.

THE SECOND PATH
We installed and verified the X pixel across the funnel, then added the server-side half: Conversions API events sent from the server for the same conversions, sharing the same event identifiers as the browser events. That shared identifier is what lets the platform merge the two paths into one conversion instead of counting it twice.

The shared identifier is what does the merging work. The browser event and the server event arrive as strangers unless they carry the same one. With it, the platform can see they describe a single conversion, and it keeps one copy. Without it, the same sale counts twice. Verification followed that logic. The pixel was checked on each funnel step, not just the home page. Then each server event was matched against its browser twin, identifier by identifier.

WHAT IT BOUGHT
Each conversion now reaches X by whichever path survives — browser or server — and is counted once.

A partial picture is worse than a smaller one. Blocked tags do not fall evenly. They cluster by browser, by device and by the visitor's own settings. So the conversions a pixel-only setup keeps are not a fair sample of the ones it loses. Campaigns then learn from the sample they can see. They bid toward the visitors whose browsers let the tag through, and away from everyone else.

The setup was delivered and verified, and the client rated the work 5.0 out of 5.

The merge discipline is the same on every platform. Our [deduplication field note](/notes/deduplication-explained) walks through how one shared ID keeps a pair of events counting once. The full record sits with our other [case studies](/case-studies). The pattern has only spread since 2022. It is the shape behind our [CAPI Infrastructure](/services/capi) work today. Check what your own site exposes with the [Tracking Checker](/tools/tracking-checker).

[cta: capi]`,
  },
  {
    id: 'meta-capi-events-not-showing',
    title:
      'Meta CAPI Events Not Showing in Events Manager? Check the Token, Dataset and Test Code First',
    excerpt:
      'Your server events exist — you sent them, and the endpoint said yes. Events Manager shows nothing. That gap has three causes, and each one has a check that proves it before you change anything.',
    tags: ['meta capi', 'troubleshooting', 'events manager'],
    published: true,
    publishedAt: '2026-12-02',
    order: 10,
    category: 'Tracking & CAPI',
    focusKeyword: 'meta capi events not showing',
    relatedKeyphrases: 'test events, dataset, deduplication',
    seoTitle: 'Meta CAPI Events Not Showing? Token, Dataset & Test Code',
    metaDescription:
      'Meta CAPI events not showing in Events Manager usually means never sent, rejected, or sent to the wrong dataset. The checks that separate the three, in order.',
    body: `Meta CAPI events not showing in Events Manager is one of the most misleading faults in server-side tracking. Your integration sends events. The endpoint accepts them. The logs look calm. And yet the dataset sits empty, or stopped updating on a date nobody can explain. So the team starts changing things at random — and each change buries the original fault deeper.

## Meta CAPI events not showing: three buckets, not thirty causes

Almost every case we diagnose lands in one of three buckets. The events were never actually sent. They were sent and Meta rejected them. Or they arrived safely — at a different pixel or dataset than the one you are staring at. However, the interface shows the same thing in all three cases: nothing. That is why guessing fails here. Instead, run the checks in the order below. Each one rules a bucket in or out, with evidence.

## Start at the server: did anything actually leave?

First, prove the send happened. Look at your server or tagging container logs for the moment a real order completed. A healthy integration shows an outbound request to Meta's graph endpoint for that order. No request means the fault sits before Meta entirely. Perhaps the trigger never fired. Perhaps the server container is down, or the event was filtered out by a consent rule. In that case, Events Manager is honestly reporting a true negative.

Next, read the response, not just the request. Meta answers every Conversions API call. A successful response carries an events_received count, which tells you the payload arrived. An error response names the problem in plain terms — an invalid parameter, a malformed value, a token it does not accept. Many integrations log the send and ignore the answer. That single habit hides most faults in this bucket. Meta's own [Conversions API documentation](https://developers.facebook.com/docs/marketing-api/conversions-api) lists the response fields and error codes — compare your logs against it before touching anything else.

## The token check: expired, revoked, or simply the wrong one

Then check the access token, because tokens fail quietly. A token can stop working when the person who generated it loses access to the business. It can be replaced during a security review. It can also be perfectly valid — and belong to a different dataset than the one receiving your events. Each case produces the same empty screen.

So verify three things. The token in your server configuration is the token Events Manager shows for this dataset. It was generated by a user or system user who still holds access. And it has not been regenerated since your integration was built. If any answer is no, generate a fresh token, update the server, and send one test event before you change anything else.

## The dataset check: your events may be somewhere else

After that, question the destination. Studios and agencies inherit stacks where the browser pixel and the server events point at different datasets. The browser ID lives in the tag manager. The server was configured months later, from a screenshot, with a neighbouring dataset's ID. Both halves work. They simply report to different places.

The check takes two minutes. Compare the dataset ID in your server payload against the ID at the top of the Events Manager screen you have open. Read both numbers character by character. Transposed digits survive every casual glance and fail every exact match. While you are there, confirm the event source as well: web events need an event_source_url, and a missing one can leave server events filtered out of the view you expect.

## The test-code trap: looking in the wrong room

Now check how you are looking. Events sent with a test_event_code appear in the Test Events view, not in the live dataset totals. That is by design — test traffic is quarantined. But integrations leak test codes into production more often than anyone admits. A code added during the build stays in the payload. Every real event then arrives as a test event, invisible in the live view.

The mirror fault exists too. A team tests without the code, sees nothing in Test Events, and declares the integration broken while live events flow normally. So match the room to the payload. If your events carry a test code, judge them in Test Events. If they do not, judge them in the live dataset. Also check the event_time on each payload. Meta will not process events stamped more than seven days in the past, and a skewed server clock can push fresh events outside that window.

## Deduplication can hide server events in plain sight

One more possibility deserves respect, because it is actually good news. When deduplication works, Meta merges your server event into its browser twin. The event detail then shows one event, marked as deduplicated — not two separate arrivals. Teams expecting a second line sometimes conclude the server copy never landed. Our [deduplication field note](/notes/deduplication-explained) walks through how that merge looks in the interface.

The same screen answers the quality question. Open the merged event and read its [Event Match Quality](/notes/emq-explained) score. A server event that arrives but matches nobody still trains delivery badly. Arrival is the first bar. Matching is the second.

## The proof routine we run

Finally, prove the repair the way we prove every setup. Place one real order. Watch it in Test Events as it arrives. Confirm three things: it lands once, deduplicated; the value matches the order; and the test configuration comes off afterwards. Then watch a second real event flow into the live data. Only then is the fault closed. This is the studio's standing rule, and it is written into our Verification Guarantee: every setup is verified in the platform's own test log before we call it done. If your events don't verify, we keep working at no charge until they do.

You can run a first pass yourself. Our [Tracking Checker](/tools/tracking-checker) reads your site's publicly visible tracking and shows the evidence it finds. When the fault sits deeper — in tokens, datasets or server payloads — that is the work of [CAPI Infrastructure](/services/capi), our server-side service line. Meta CAPI events not showing is rarely a mystery. It is a short list of causes, checked in the right order. It is the same short list we worked through in [a furniture retailer's CAPI repair](/notes/meta-capi-events-manager-proof), where the server tag sat on the wrong trigger and the events never left at all.

[cta: capi]

[tool: tracking-checker]`,
  },
  {
    id: 'ga4-google-ads-conversions-dont-match',
    title:
      "Why GA4 and Google Ads Conversions Don't Match — and Which Part of the Gap Is Broken Tracking",
    excerpt:
      'Two dashboards, two conversion counts, and a media buyer caught in between. Some of that gap is the platforms counting differently on purpose. The rest is data loss — and your orders are the ground truth that tells you which is which.',
    tags: ['ga4', 'google ads', 'attribution'],
    published: true,
    publishedAt: '2026-12-02',
    order: 11,
    category: 'Analytics & Pixels',
    focusKeyword: 'ga4 and google ads conversions',
    relatedKeyphrases: 'attribution window, consent mode, enhanced conversions',
    seoTitle: "Why GA4 and Google Ads Conversions Don't Match",
    metaDescription:
      'GA4 and Google Ads conversions never match exactly — part of the gap is design, part is broken tracking. How to split the two and reconcile against real orders.',
    body: `Open GA4 and Google Ads conversions side by side and the numbers will disagree. They disagree on almost every account we audit. So the argument starts in the wrong place: the team debates which platform is lying, when the honest answer is that both are counting honestly — different things, by different rules, over different windows. Part of the gap is permanent and by design. The rest is broken tracking. The skill is splitting the two, because only one of them is yours to fix.

## GA4 and Google Ads conversions were never counting the same thing

Start with attribution. GA4 reports conversions against the date the conversion happened, and credits them across channels with its own data-driven model. Google Ads reports against the date of the click, inside the click window you configured, and naturally favours its own ads. The same purchase can therefore land in different weeks in each system — and be credited to different channels — with both systems working exactly as documented.

Counting differs too. Google Ads can count every conversion after one click, or one per click, depending on the goal setting. GA4 counts each event it receives. Add the conversion window — a purchase forty days after the click may sit inside one system's window and outside the other's — and a gap exists before a single event is lost. However, that design gap has a signature: it is stable. It wobbles around a consistent ratio as spend rises and falls. A gap that suddenly widens is a different animal.

## The recoverable gap: events that never arrive

Data loss is the second half, and it is not stable — it steps. A consent banner ships and a share of visitors decline; with Consent Mode signals missing or misconfigured, those conversions vanish from Google Ads while GA4 models around part of the hole. A theme update moves the checkout. A redirect strips the gclid, and the click can no longer be tied to the session that bought. Cross-domain payment flows break the session in the middle, so the purchase lands as a new, direct visit — or never fires at all.

GA4 has its own quiet failures. A purchase event without a transaction_id, or with an ID your store reuses, gets deduplicated or dropped by the import. A dataLayer that fires after the tag, or not at all on the new thank-you page, leaves GA4 blind while the store sells on. And the Google Ads import only carries what GA4 received: every event GA4 missed is a conversion Google Ads never sees. Our [deduplication field note](/notes/deduplication-explained) covers the ID discipline underneath this — one event, one ID, counted once.

Enhanced conversions exist to close part of this gap, by sending consented, hashed customer identifiers with the conversion. But they repair matching, not arrival. If the base event never fires, there is nothing to enhance.

## Check the import before you blame the ads

One link in the chain deserves its own check, because it fails silently. GA4 and Google Ads must be linked. The purchase must be marked as a conversion inside GA4. And the corresponding conversion action in Google Ads must be imported and set as a primary action — a secondary action is reported but never bid on. Break any one of those three and Google Ads runs blind while GA4 looks healthy.

Timing fools teams here as well. Imported conversions are credited back to the click date, and they arrive with a delay. So yesterday always looks short in Google Ads, even on a perfect account. Therefore never judge the gap on recent days. Compare complete weeks, after the import has had time to settle. Half the "our conversions dropped" panics we see are this delay, mistaken for a fault.

## Reconcile against orders: the ground truth test

So stop comparing the two platforms to each other. Compare both of them to the one record neither can argue with: your orders. Pick a complete window — a full week is a good unit — and line up three numbers in order. Orders the store actually completed. Purchases GA4 recorded in the same window. Conversions Google Ads reports for it.

Then read the steps, not the totals. A drop between orders and GA4 points at your site: tags, dataLayer, consent, the checkout journey. A healthy GA4 count beside a thin Google Ads count points at the link between them: the import, the attribution window, the goal settings, the click IDs. A gap that matches the design differences — timing, windows, counting rules — and stays proportional as volume changes is the permanent part. Therefore the deliverable of this exercise is not one true number. It is knowing which step leaks, and roughly how much.

This is also why [falling reported ROAS](/notes/why-your-roas-fell) so often traces back to measurement. The platforms optimise on what they receive. Feed them a partial picture and the buying drifts, quietly and expensively.

## What a healthy gap looks like

A healthy account still shows a gap. It is explainable line by line: this much is the window, this much is consent, this much is timing. Every order is visible in GA4. The import is current. Consent signals flow in both directions — ad_storage and analytics_storage for measurement, ad_user_data and ad_personalization for the advertising features that need them. And the ratio holds steady month over month, so a sudden move means something changed, and the change can be found.

That steadiness is what our [Analytics & Pixel Setup](/services/analytics) work is built to produce: every platform measured once, correctly, with the reconciliation to prove it. You can start with the free pass — the [Tracking Checker](/tools/tracking-checker) reads your site's publicly visible tracking and shows its evidence. When the leak sits in the import, the consent wiring or the dataLayer, the fix is a setup job, not a debate about dashboards.

One suspect runs through several of these leaks: consent. When defaults fire late, or the wrong mode is live, both platforms count from a partial picture. Our [GA4 consent mode guide](/notes/ga4-consent-mode-explained) covers both setups and what a denied visit still sends. It ends with the checks that prove the wiring.

[cta: analytics]

[tool: tracking-checker]`,
  },
  {
    id: 'ga4-consent-mode-explained',
    title:
      'GA4 Consent Mode Explained: Basic vs Advanced, Denied Pings and Modelling',
    excerpt:
      'Consent mode decides what GA4 and Google Ads may measure once a visitor answers the banner. Set it up late, or in the wrong flavour, and the conversions move.',
    tags: ['ga4', 'consent mode', 'google ads'],
    published: true,
    publishedAt: '2026-12-02',
    order: 12,
    category: 'Analytics & Pixels',
    focusKeyword: 'ga4 consent mode',
    relatedKeyphrases:
      'consent mode v2, behavioural modelling, consent defaults, enhanced conversions, ad_user_data',
    seoTitle: 'GA4 Consent Mode Explained: Basic vs Advanced Setup',
    metaDescription:
      'GA4 consent mode decides what Google can measure after a visitor answers the banner. Basic vs advanced, denied pings, modelling, and the checks that prove it.',
    body: `GA4 consent mode is the signal set that tells Google what it may measure after a visitor answers the banner. Set it up well, and GA4 and Google Ads keep an honest, modelled picture of your conversions. Set it up late, or in the wrong flavour, and the same traffic quietly turns into missing conversions. This note explains how consent mode works, what a denied visit still sends, and the checks we run.

## What GA4 consent mode actually switches

Consent mode is not the banner itself. The banner asks the question first and stores the answer. Consent mode is the language your tags use to hear that answer, in four signals.

analytics_storage covers GA4's measurement cookies; ad_storage covers advertising cookies. Consent Mode v2 then added two more. ad_user_data governs sending user data to Google for advertising. ad_personalization governs personalised ads and remarketing.

Your tags read those signals on every page. When a signal reads granted, the tag then works as normal. When it reads denied, the tag changes its behaviour instead of going silent. That design is the whole point of GA4 consent mode, and it is why the details matter.

## Basic vs advanced: two different machines

Google offers two ways to run consent mode, not two sizes of one thing. In a basic implementation, the Google tags stay blocked until the visitor interacts with the banner. Nothing loads, and nothing measures early. If the visitor accepts, the tags then load and measure as normal.

If the visitor declines, the tags never load at all. No pings leave the browser. No consent state reaches Google, not even the fact of the choice. GA4 keeps a hole where that session should be. Google Ads, in turn, falls back to a general model.

An advanced implementation works the other way round. The tags load as the page opens, with consent defaults set to denied. They then behave under the denied rules until an update arrives. When the visitor accepts, the update flips the signals to granted and full measurement begins. When the visitor declines, the tags stay in denied behaviour. But they were present, and that presence feeds the modelling.

The difference, however, sounds like plumbing. In practice, it decides whether Google can build a model of your missing conversions at all. That is why we treat a basic setup on an ad-driven site as a measurement fault, not a preference.

## Denied consent: pings, not silence

In the denied state, GA4 consent mode changes what the tags send. Instead of full hits with cookies attached, the tags send cookieless pings. A ping is a small, stripped signal. It carries the consent state, the event, a timestamp and basic browser context. It also notes, in aggregate, whether the journey began with an ad click.

What a ping never carries matters just as much. It sets no cookies and reads none. It carries no user data for advertising: ad_user_data reads denied. And it holds no identifiers your team can match against later. The data stays aggregate and anonymous by design.

Those pings look useless in a report, because no neat row shows them. Their real job happens elsewhere. They are the raw material behavioural modelling trains on. A basic setup throws that material away before it exists.

## Behavioural modelling: earned, not automatic

Behavioural modelling is Google's way of estimating the journeys it could not observe. It learns from visitors who granted consent: their paths, timing and conversion patterns. Then it uses those patterns to estimate what the denied group most likely did. The estimates then blend into GA4 and Google Ads reporting beside the observed numbers.

Google publishes the entry bar, and it is high. A property must collect at least 1,000 events a day with analytics_storage denied, for at least 7 days. It must also show 1,000 daily users with analytics_storage granted, on 7 of the previous 28 days. Meeting both bars still does not guarantee the model trains.

Two honest limits follow. First, smaller sites may never clear that bar, so their denied traffic stays invisible rather than estimated. Second, a modelled conversion is an estimate, not a recount. It serves bidding and budgeting well, for instance. It never replaces your order book, which stays the ground truth when [GA4 and Google Ads conversions refuse to match](/notes/ga4-google-ads-conversions-dont-match).

## Why consent faults move the numbers

Most consent faults are quiet ones; timing, for example, is the most common. Consent defaults that fire after the Google tag leave it guessing at the rules. Defaults that never fire at all do the same. Its first calls are the valuable ones: the page view, the session start. Made under the wrong state, they poison the data from the first second of the visit.

The second fault is a missing update. The banner records the choice, but no consent update ever reaches the tags. Every visit then runs on the default state forever — often denied. Full measurement never switches on, even for visitors who accepted everything.

The third fault is specific to Europe, and it splits the products apart. Since March 2024, Google has required Consent Mode v2 signals before ad personalisation features work in the EEA. Without ad_user_data and ad_personalization wired properly, GA4 can keep measuring while audiences and personalised ads quietly stop. Google Ads names the fault in its own diagnostics: a 'signal missing' warning means those v2 signals never arrived. Enhanced conversions feel the same break, because they match on ad_user_data that consent never released.

## Check your own setup in Google's own tools

Three checks in Google's own tools show you the truth. First, open Tag Assistant and connect it to your site. Its Consent tab lists every consent call in order, with each signal's state as every tag fired. You want one sequence above all: defaults first, denied, before the GA4 tag fires. Then an update should land the moment the banner gets its answer.

Our free [Consent Mode Checker](/tools/consent-mode-checker) reads your consent snippet for the same four signals. Second, use GA4 DebugView and answer the banner both ways. Accept, and events should arrive with full parameters. Decline, and the visible stream should then go quiet while the pings continue underneath. DebugView does not list the pings themselves. That gap is normal, not a second fault.

Third, read the tag sequence itself. In Google Tag Manager, consent initialisation triggers let the defaults fire before everything else. If your GA4 tag can fire before the consent default, the order is wrong, whatever the preview claims. Google's own [Consent Mode documentation](https://developers.google.com/tag-platform/security/concepts/consent-mode) sets the required order out in plain terms.

## Mistakes that make it worse

- Loading the banner after the tags, so the first view runs with no consent state.
- Setting defaults to granted to keep the numbers up: measurement without consent breaks the rules, and platforms increasingly detect it.
- Blocking the tags outright on decline and calling it consent mode, which throws away the pings that modelling needs.
- Wiring the banner to GA4 but forgetting Google Ads, so the v2 advertising signals never update.
- Testing only the accept click, never the declined path, which is the path nobody checked.

## The short version

In short, consent mode is not a legal checkbox bolted onto your analytics. It is the mechanism that decides what GA4 consent mode can still see after a visitor says no. Wired the advanced way, a denied visit still teaches Google something; wired badly, it teaches nothing. The advanced setup costs no more than the basic one — it simply needs wiring in the right order.

That wiring is part of our [Analytics & Pixel Setup](/services/analytics) work: defaults, updates, tag order and proof. If your conversions moved the week your banner shipped, consent is the first place we would look. The checks above are the exact ones we would run first.

[cta: analytics]`,
  },
];
