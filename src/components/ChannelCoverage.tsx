/**
 * Channel coverage — the ad platforms the studio builds and verifies
 * measurement across, each shown with the identifiers a buyer can check
 * in their own accounts: the browser pixel global and the server-side
 * counterpart it is paired and deduplicated with.
 *
 * Framed strictly as coverage — the channels the work spans — never as
 * a scan, an instant check or a live status. Rendered only on the
 * service lines whose packages actually span these channels (the map
 * lives in ServiceDetail, beside SERVICE_PROOF).
 */

import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

const CHANNELS: { name: string; ids: string; to: string; pageLabel: string }[] = [
  // Every channel has a dedicated setup page (delivered under a
  // published service line) — the card links to it.
  { name: 'Meta', ids: 'fbq · Conversions API', to: '/services/meta-tracking', pageLabel: 'Meta' },
  { name: 'Google Ads & GA4', ids: 'gtag · Enhanced Conversions', to: '/services/google-tracking', pageLabel: 'Google' },
  { name: 'TikTok', ids: 'ttq · Events API', to: '/services/tiktok-tracking', pageLabel: 'TikTok' },
  { name: 'Pinterest', ids: 'pintrk · Conversions API', to: '/services/pinterest-tracking', pageLabel: 'Pinterest' },
  { name: 'Snapchat', ids: 'snaptr · Conversions API', to: '/services/snapchat-tracking', pageLabel: 'Snapchat' },
  { name: 'Reddit', ids: 'rdt · Conversions API', to: '/services/reddit-tracking', pageLabel: 'Reddit' },
  { name: 'Microsoft Ads', ids: 'uetq · UET', to: '/services/microsoft-tracking', pageLabel: 'Microsoft Ads' },
  { name: 'X (Twitter)', ids: 'twq · Conversions API', to: '/services/x-tracking', pageLabel: 'X' },
];

export default function ChannelCoverage() {
  return (
    <section aria-label="Channels we build and verify">
      <p className="telemetry text-emerald-400">CHANNEL COVERAGE</p>
      <h2 className="h-display mt-2 text-2xl">Channels we build and verify</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
        Every channel is wired on both sides — the browser pixel and the server
        API behind it — deduplicated on one event_id, and proven in that
        platform&apos;s own test tools before handover.
      </p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CHANNELS.map((c) => {
          const inner = (
            <>
              <h3 className="flex items-center justify-between gap-3 text-sm font-bold text-slate-50">
                {c.name}
                {c.to && <ArrowUpRight className="h-4 w-4 shrink-0 text-cyan-300" />}
              </h3>
              <p className="mt-2 rounded-md border border-slate-800 bg-black/50 px-3 py-2 font-mono text-[11px] text-emerald-300/90">
                {c.ids}
              </p>
              {c.to && (
                <p className="mt-2 text-xs font-semibold text-cyan-300">See the {c.pageLabel} setup page</p>
              )}
            </>
          );
          return c.to ? (
            <Link key={c.name} to={c.to} className="glass card-hover block rounded-lg p-5">
              {inner}
            </Link>
          ) : (
            <div key={c.name} className="glass card-hover rounded-lg p-5">
              {inner}
            </div>
          );
        })}
        <div className="rounded-lg border border-dashed border-slate-800 px-5 py-5">
          <p className="text-sm leading-relaxed text-slate-400">
            On another network? If it takes a server event, it can be wired the
            same way — ask before you assume it is out of scope.
          </p>
        </div>
      </div>
    </section>
  );
}
