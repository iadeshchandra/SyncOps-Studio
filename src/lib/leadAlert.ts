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

/** The order-buzz event (Welcome Pack). Same key, same applet pattern
 *  as the lead alert — a separate event so the owner's phone can tell
 *  "new lead" from "new order" at a glance. Payload: service, package,
 *  price — never the client's email (same no-PII rule as leads). */
export const ORDER_ALERT_EVENT = 'syncops_od_9k4x7p2m';

export function pingOrderAlert(service: string, pkg: string, price: string): void {
  try {
    const key = getLeadAlertKey().trim();
    if (!key) return;
    void fetch(
      `https://maker.ifttt.com/trigger/${ORDER_ALERT_EVENT}/with/key/${encodeURIComponent(key)}`,
      {
        method: 'POST',
        mode: 'no-cors',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value1: service, value2: pkg, value3: price }),
      },
    ).catch(() => {
      /* fire-and-forget — a failed buzz changes nothing */
    });
  } catch {
    /* never disturb the order flow */
  }
}

/** The quote-request flavour of the lead buzz: same event, same key, same
 *  no-PII payload discipline — the owner's phone reads "Quote request"
 *  where other leads name their magnet. Carries the service line asked
 *  for and the stated ad-spend band, never the email. */
export function pingQuoteAlert(serviceLine: string, adSpendBand: string): void {
  pingLeadAlert('Quote request', serviceLine, `Ad spend ${adSpendBand}`);
}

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
