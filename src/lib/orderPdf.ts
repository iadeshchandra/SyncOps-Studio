/**
 * Order summary PDF (Welcome Pack, owner-approved 2026-12-01).
 *
 * One clean, branded page generated from the order record at the moment
 * an order lands: it is attached to the client's welcome email by the
 * relay, so what the client keeps matches what the studio recorded —
 * same ref, same package, same status. Built on the same engine and
 * palette as the tool reports (src/lib/report.ts): jsPDF, loaded lazily
 * only when an order is actually placed.
 */

export interface OrderSummary {
  ref: string;
  createdAt: number;
  clientName: string;
  clientEmail: string;
  packageName: string;
  brandUrl?: string;
  status: string;
  /** Display price exactly as the site quoted it (e.g. "$590"), when known. */
  priceLabel?: string;
  /** Payment instructions to print; the portal wording is used when absent. */
  paymentNote?: string;
}

const NEXT_STEPS = [
  'A statement of work within 4 business hours — fixed scope, fixed price, a start date.',
  'A written design summary that locks the build together.',
  'Your project portal tracks everything from there — milestones, files and a direct line to the architect.',
];

/** Builds the order summary PDF and resolves with base64 (no data:
 *  prefix), ready for the relay's Brevo attachment. Never throws to the
 *  caller — a PDF failure must not cost the client their welcome email,
 *  so failures resolve null and the email goes out without the file. */
export async function buildOrderSummaryPdfBase64(order: OrderSummary): Promise<string | null> {
  try {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageW = 210;
    const pageH = 297;
    const margin = 18;
    const width = pageW - margin * 2;

    const ink: [number, number, number] = [15, 23, 42];
    const muted: [number, number, number] = [100, 116, 139];
    const emerald: [number, number, number] = [4, 120, 87];
    const slate950: [number, number, number] = [2, 6, 23];

    // Header band — same wordmark treatment as the tool reports.
    doc.setFillColor(...slate950);
    doc.rect(0, 0, pageW, 26, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(255, 255, 255);
    doc.text('SyncOps', margin, 16);
    const syncW = doc.getTextWidth('SyncOps ');
    doc.setTextColor(52, 211, 153);
    doc.text('Studio', margin + syncW, 16);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text('ORDER SUMMARY', pageW - margin, 16, { align: 'right' });

    let y = 38;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...ink);
    doc.text('Order confirmed', margin, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...muted);
    const dateStr = new Date(order.createdAt).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    doc.text(`Reference ${order.ref} · Placed ${dateStr} · syncopsstudio.web.app`, margin, y);
    y += 4;
    doc.setDrawColor(52, 211, 153);
    doc.setLineWidth(0.6);
    doc.line(margin, y, margin + 24, y);
    y += 10;

    // The record, as a quiet table of label/value rows.
    const rows: Array<[string, string]> = [
      ['Client', `${order.clientName} · ${order.clientEmail}`],
      ['Engagement', order.packageName],
      ...(order.brandUrl ? [['Store', order.brandUrl] as [string, string]] : []),
      ...(order.priceLabel ? [['Price', order.priceLabel] as [string, string]] : []),
      ['Status', `${order.status} — received, and next in the studio's review queue.`],
    ];
    for (const [label, value] of rows) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...emerald);
      doc.text(label.toUpperCase(), margin, y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(...ink);
      const wrapped = doc.splitTextToSize(value, width - 32) as string[];
      wrapped.forEach((line, i) => doc.text(line, margin + 32, y + i * 5));
      y += Math.max(1, wrapped.length) * 5 + 4.5;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y - 3, margin + width, y - 3);
      y += 1.5;
    }
    y += 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...emerald);
    doc.text('WHAT HAPPENS NEXT', margin, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    NEXT_STEPS.forEach((step, i) => {
      const wrapped = doc.splitTextToSize(`${i + 1}.  ${step}`, width) as string[];
      wrapped.forEach((line) => {
        doc.text(line, margin, y);
        y += 5;
      });
      y += 1.5;
    });
    y += 5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...emerald);
    doc.text('PAYMENT', margin, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    const payment =
      order.paymentNote ??
      'Payment details are in your portal. Nothing is charged automatically — payments are made directly to the studio and verified by hand.';
    (doc.splitTextToSize(payment, width) as string[]).forEach((line) => {
      doc.text(line, margin, y);
      y += 5;
    });
    y += 6;
    doc.setFontSize(9.5);
    doc.setTextColor(...muted);
    (doc.splitTextToSize(
      'Your portal: syncopsstudio.web.app/client — sign in with the email on this order and your project will be waiting. Any question, reply to the welcome email — it comes straight to the architect.',
      width,
    ) as string[]).forEach((line) => {
      doc.text(line, margin, y);
      y += 4.6;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text('SyncOps Studio · Order summary · Prepared from your order record', margin, pageH - 10);

    const uri = doc.output('datauristring');
    const base64 = uri.slice(uri.indexOf(',') + 1);
    return base64 || null;
  } catch {
    return null;
  }
}

/** Downloads the same order summary as a PDF file, in the browser.
 *  Guests have no verified address to email and (until they sign in) no
 *  portal to re-open — the confirmation screen is their one chance to
 *  keep a durable copy of the order record. Resolves false when the PDF
 *  could not be built, so the caller can say so honestly. */
export async function downloadOrderSummaryPdf(order: OrderSummary): Promise<boolean> {
  const base64 = await buildOrderSummaryPdfBase64(order);
  if (!base64) return false;
  try {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `syncops-order-${order.ref}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}
