import { Link } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';
import { useConfigPageMeta } from '../lib/meta';

/**
 * The Pixel Auditor extension's privacy policy — the page the Chrome
 * Web Store submission points at. Its statements are drafted from the
 * store listing's privacy declarations (store/STORE-LISTING.md in the
 * extension project) so the policy and the submission can never drift
 * apart: if the extension's behaviour ever changes, both change
 * together. This page covers the extension only; the studio website's
 * own policy is the separate /privacy page.
 */
const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'The short version',
    body: [
      'The SyncOps Pixel Auditor Chrome extension collects no data. It has no server, no analytics and no accounts. Audits run locally, in your browser, only when you click — and nothing the extension sees is ever transmitted anywhere.',
    ],
  },
  {
    title: 'What the extension does with what it sees',
    body: [
      'To audit a page, the extension reads that page’s installed tracking tags — the page globals their libraries set, the script URLs they load from, and the requests visible in the page’s own resource log — and shows you the result in its popup. The result exists only in the popup on your machine. It is not stored, not sent to SyncOps Studio, and not shared with anyone. The one export is the plain-text audit report, and it goes where you paste it — you copy it; the extension sends nothing.',
      'The extension does not read page content for any other purpose, does not modify any page, and does not track your browsing. It looks at a page only when you open the popup and run an audit on it, or while a funnel walk you started is recording on the one domain you chose.',
    ],
  },
  {
    title: 'Funnel-walk recordings',
    body: [
      'If you use the funnel walk, the extension records each audited page’s tag summary so it can show progress and build the final coverage-matrix report. That recording is kept only in your browser’s session storage, on your own machine. It is deleted when you stop or discard the walk, and the browser itself clears session storage when it closes. A walk recording is never transmitted, never leaves your machine, and cannot be recovered by us — we never had it.',
    ],
  },
  {
    title: 'The permissions it asks for, and why',
    body: [
      'activeTab: temporary access to the one tab you are viewing, only after you open the popup and click “Audit this page”. There is no standing access to any site.',
      'scripting: used in two user-triggered ways — to inject the read-only detector into the active tab for a single-page audit, and, during a funnel walk, to register that same detector as a content script for the one domain you typed (and to unregister it when the walk stops). Nothing is modified on any page.',
      'storage: session storage only (chrome.storage.session). It holds the funnel-walk state and the per-page audit summaries while a walk is recording, so the popup can show progress and build the report. No local storage, no sync, nothing transmitted.',
      'Host access for one domain, only while recording: the extension holds no host permissions by default. When you start a funnel walk, your browser asks you to grant access to only the domain you typed (plus its www/apex twin). The extension registers its audit scripts for that domain alone — and removes the permission when the walk stops or is discarded.',
    ],
  },
  {
    title: 'What we never do',
    body: [
      'No data is sold to third parties. No data is transferred to third parties. No data is used for purposes unrelated to the extension’s core functionality — auditing the tags on a page you chose. No data is used to determine creditworthiness or for lending purposes. There is no data to do any of these things with: the extension collects none.',
    ],
  },
  {
    title: 'This page and the website’s policy',
    body: [
      'This policy covers the Pixel Auditor extension only. The SyncOps Studio website — this site — has its own separate privacy policy, which describes the data the website and client portal hold.',
    ],
  },
  {
    title: 'Changes and contact',
    body: [
      'If the extension’s behaviour ever changes, this page changes with it, with its date, before or alongside any store update that relies on the change. Questions about the extension or this policy: iadeshchandra@gmail.com.',
    ],
  },
];

export default function PixelAuditorPrivacy() {
  useConfigPageMeta('pixelAuditorPrivacy');

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-3xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">privacy_policy · pixel_auditor</p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Pixel Auditor Privacy Policy</h1>
        <p className="mt-4 leading-relaxed text-slate-400">
          The short, plain version: the extension collects nothing, phones nothing home, and
          keeps its one working note — a funnel-walk recording — in your browser’s session
          storage, on your machine, only until the walk ends. Last updated 2 December 2026.
        </p>

        <div className="mt-10 space-y-8">
          {SECTIONS.map((s) => (
            <section key={s.title}>
              <h2 className="h-display text-xl text-slate-100">{s.title}</h2>
              {s.body.map((para, i) => (
                <p key={i} className="mt-3 leading-relaxed text-slate-400">
                  {para}
                </p>
              ))}
            </section>
          ))}
        </div>

        <p className="mt-10 text-sm leading-relaxed text-slate-400">
          Looking for the website’s policy instead?{' '}
          <Link to="/privacy" className="font-semibold text-cyan-300 hover:text-cyan-200">
            The SyncOps Studio Privacy Policy
          </Link>{' '}
          covers the site and the client portal. The auditor itself is introduced on the{' '}
          <Link to="/tools/pixel-auditor" className="font-semibold text-cyan-300 hover:text-cyan-200">
            Pixel Auditor page
          </Link>
          .
        </p>
      </main>
      <Footer />
    </div>
  );
}
