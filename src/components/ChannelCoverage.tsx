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

const CHANNELS: { name: string; ids: string }[] = [
  { name: 'Meta', ids: 'fbq · Conversions API' },
  { name: 'Google Ads & GA4', ids: 'gtag · Enhanced Conversions' },
  { name: 'TikTok', ids: 'ttq · Events API' },
  { name: 'Pinterest', ids: 'pintrk · Conversions API' },
  { name: 'Snapchat', ids: 'snaptr · Conversions API' },
  { name: 'Reddit', ids: 'rdt · Conversions API' },
  { name: 'Microsoft Ads', ids: 'uetq · UET' },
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
        {CHANNELS.map((c) => (
          <div key={c.name} className="glass card-hover rounded-lg p-5">
            <h3 className="text-sm font-bold text-slate-50">{c.name}</h3>
            <p className="mt-2 rounded-md border border-slate-800 bg-black/50 px-3 py-2 font-mono text-[11px] text-emerald-300/90">
              {c.ids}
            </p>
          </div>
        ))}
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
