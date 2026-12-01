/**
 * Verification Pack PDF (Trust batch, owner-approved 2026-12-01).
 *
 * The proof artifact behind the Verification Guarantee: one branded page
 * (or more, when the checks run long) listing every test-log check the
 * architect recorded on the order — platform, event, result, when it was
 * checked, and the note — rendered from the order record itself, so what
 * the client keeps matches what the studio recorded. The owner downloads
 * it in the console and attaches it in the existing delivery flow; there
 * is deliberately no new sending path here.
 *
 * Honesty law: the pack renders ONLY the rows recorded on the order. The
 * console never offers the download when no rows exist, and this builder
 * refuses an empty row set rather than printing an empty proof.
 *
 * Built on the same engine and palette as the order summary and the tool
 * reports (jsPDF, loaded lazily only when a pack is actually downloaded).
 */

import { orderRef, VERIFICATION_RESULT_LABELS, type Order } from './portal';
import { VERIFICATION_GUARANTEE } from '../data/services';

function fmtCheckedAt(ts: number): string {
  return new Date(ts).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Downloads the Verification Pack for an order. Resolves false when the
 * order carries no recorded checks (nothing honest to print) or when the
 * PDF engine fails — the caller surfaces that instead of a silent no-op. */
export async function downloadVerificationPack(order: Order): Promise<boolean> {
  const rows = order.verification ?? [];
  if (rows.length === 0) return false;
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

    // Header band — same wordmark treatment as the order summary.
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
    doc.text('VERIFICATION PACK', pageW - margin, 16, { align: 'right' });

    let y = 38;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...ink);
    doc.text('Verification pack', margin, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...muted);
    const ref = orderRef(order);
    const packDate = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    doc.text(`Reference ${ref} · Prepared ${packDate} · syncopsstudio.web.app`, margin, y);
    y += 4;
    doc.setDrawColor(52, 211, 153);
    doc.setLineWidth(0.6);
    doc.line(margin, y, margin + 24, y);
    y += 10;

    // The engagement this pack belongs to.
    const facts: Array<[string, string]> = [
      ['Client', `${order.clientName} · ${order.clientEmail}`],
      ['Service', order.packageName],
      ...(order.brandUrl ? [['Store', order.brandUrl] as [string, string]] : []),
    ];
    for (const [label, value] of facts) {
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
    y += 5;

    // The promise these rows stand behind.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...emerald);
    doc.text('THE VERIFICATION GUARANTEE', margin, y);
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    (doc.splitTextToSize(VERIFICATION_GUARANTEE, width) as string[]).forEach((line) => {
      doc.text(line, margin, y);
      y += 5;
    });
    y += 6;

    // The recorded checks, as a clean table.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...emerald);
    doc.text('RECORDED TEST-LOG CHECKS', margin, y);
    y += 4;

    // Column layout (mm from the left margin): platform, event, result,
    // checked — the note wraps under each row.
    const colX = [0, 34, 96, 132];
    const colW = [32, 60, 34, 42];
    const drawHead = () => {
      y += 5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...muted);
      ['PLATFORM', 'EVENT', 'RESULT', 'CHECKED'].forEach((h, i) =>
        doc.text(h, margin + colX[i], y),
      );
      y += 2;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.line(margin, y, margin + width, y);
      y += 6;
    };
    drawHead();

    for (const row of rows) {
      const cells = [
        row.platform,
        row.event,
        VERIFICATION_RESULT_LABELS[row.result],
        fmtCheckedAt(row.checkedAt),
      ];
      const wrappedCells = cells.map(
        (c, i) => doc.splitTextToSize(c, colW[i]) as string[],
      );
      const noteLines = row.note
        ? (doc.splitTextToSize(row.note, width) as string[])
        : [];
      const rowH =
        Math.max(...wrappedCells.map((w) => w.length)) * 4.6 +
        (noteLines.length ? noteLines.length * 4.4 + 1.5 : 0) +
        3.5;
      if (y + rowH > pageH - 24) {
        doc.addPage();
        y = 20;
        drawHead();
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...ink);
      wrappedCells.forEach((lines, i) => {
        lines.forEach((line, li) => doc.text(line, margin + colX[i], y + li * 4.6));
      });
      let rowBottom = y + Math.max(...wrappedCells.map((w) => w.length)) * 4.6;
      if (noteLines.length) {
        doc.setFontSize(9);
        doc.setTextColor(...muted);
        noteLines.forEach((line) => {
          doc.text(line, margin, rowBottom + 1);
          rowBottom += 4.4;
        });
      }
      y = rowBottom + 3.5;
      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(margin, y - 2.5, margin + width, y - 2.5);
    }
    y += 6;

    if (y > pageH - 40) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...muted);
    (doc.splitTextToSize(
      'Re-check any row yourself: fire the same event on your store and watch it land in the platform\u2019s own test tools \u2014 Meta Events Manager \u2192 Test Events, GA4 DebugView, TikTok Events Manager \u2192 Test Events, or your server container\u2019s preview log. Every row in this pack was recorded from those same screens.',
      width,
    ) as string[]).forEach((line) => {
      doc.text(line, margin, y);
      y += 4.6;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text(
      'SyncOps Studio · Verification pack · Prepared from your order record',
      margin,
      pageH - 10,
    );

    doc.save(`syncops-verification-pack-${ref}.pdf`);
    return true;
  } catch {
    return false;
  }
}
