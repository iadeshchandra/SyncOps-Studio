/**
 * Lead auto-reply via Brevo — free-tier pilot (owner-approved 2026-11-30;
 * engine switched from Mailchimp to Brevo the same day, before anything
 * shipped, on the owner's word).
 *
 * Beside the Firestore save (primary, blocking) and the IFTTT phone ping,
 * each saved lead is also posted to Brevo through its PUBLIC subscription-
 * form endpoint (the sibforms "serve" URL the form code is built around —
 * no API key or secret exists in the site), and a Brevo automation sends
 * the instant acknowledgment ("your full report is being prepared — by
 * hand"). Design constraints, all deliberate:
 *
 * - FIRE-AND-FORGET: the post never blocks, delays or can fail the lead
 *   save. Every error is swallowed; the Firestore record is the truth.
 * - THE ENDPOINT IS PUBLIC BY BREVO'S OWN DESIGN: form action URLs are
 *   meant to sit in any website's HTML. It lives in the site's public
 *   config anyway (same client-safe slot pattern as the IFTTT key) so
 *   the owner rotates it from the console's API Keys desk with no code
 *   deploy. It can only subscribe contacts to the leads list.
 * - FIELD SHAPE: Brevo stores only attributes that exist as fields on
 *   the form, under their exact uppercase names — EMAIL, SOURCE, DOMAIN,
 *   SCORE, GRADE — plus the form's own honeypot (email_address_check)
 *   and locale fields, sent exactly as Brevo's embed code sends them.
 * - The acknowledgment NEVER claims the report is attached or sent: the
 *   console's reportSent flag remains the fulfilment truth.
 */
import { getBrevoFormUrl } from './siteConfig';

export function postLeadToBrevo(input: {
  email: string;
  source: string;
  domain: string;
  score: number;
  grade: string;
}): void {
  try {
    const endpoint = getBrevoFormUrl().trim();
    if (!endpoint) return;
    const body = new URLSearchParams({
      EMAIL: input.email,
      SOURCE: input.source,
      DOMAIN: input.domain,
      SCORE: String(input.score),
      GRADE: input.grade,
      email_address_check: '',
      locale: 'en',
    });
    void fetch(endpoint, {
      method: 'POST',
      mode: 'no-cors',
      keepalive: true,
      body,
    }).catch(() => {
      /* fire-and-forget — a failed post changes nothing */
    });
  } catch {
    /* never disturb the lead flow */
  }
}
