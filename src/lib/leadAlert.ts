/**
 * Lead alerts via IFTTT Webhooks — free-tier pilot (owner-approved 2026-11-30).
 *
 * When a new lead is saved, the visitor's own browser pings IFTTT, and the
 * IFTTT app notifies the owner's phone. Design constraints, all deliberate:
 *
 * - FIRE-AND-FORGET: the ping never blocks, delays or can fail the lead
 *   save. Every error is swallowed; the lead record is the source of truth.
 * - THE KEY IS CLIENT-REACHABLE BY NECESSITY: anonymous visitors submit
 *   the capture forms, so their browsers must hold the webhook key. It
 *   therefore lives in the site's PUBLIC config (a client-safe slot the
 *   owner rotates from the console's API Keys desk — no code deploy) —
 *   NOT in the owner-only apiKeys document, which anonymous browsers
 *   cannot read. Accepted blast radius: someone who digs the key out can
 *   only spam the owner's phone with fake lead alerts. Nothing else is
 *   chained to this webhook — no sends, no writes, no account actions.
 * - NO PII LEAVES FOR IFTTT: the payload carries the magnet's name, the
 *   lead's domain and its score/grade — never the email address.
 */
import { getLeadAlertKey } from './siteConfig';

/** The IFTTT event name. Unguessable by design; the webhook key is the
 *  real credential, this is just the applet's trigger label. */
export const LEAD_ALERT_EVENT = 'syncops_ld_8x4k2p9q';

export function pingLeadAlert(sourceLabel: string, domain: string, detail: string): void {
  try {
    const key = getLeadAlertKey().trim();
    if (!key) return;
    void fetch(
      `https://maker.ifttt.com/trigger/${LEAD_ALERT_EVENT}/with/key/${encodeURIComponent(key)}`,
      {
        method: 'POST',
        mode: 'no-cors',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value1: sourceLabel, value2: domain, value3: detail }),
      },
    ).catch(() => {
      /* fire-and-forget — a failed ping changes nothing */
    });
  } catch {
    /* never disturb the lead flow */
  }
}
