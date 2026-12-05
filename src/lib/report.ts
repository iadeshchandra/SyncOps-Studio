/**
 * Tool report exports — PDF, CSV and clipboard summaries.
 *
 * One branded report engine for every Studio Tool, so a report a visitor
 * downloads, prints or forwards always looks like the studio made it:
 * wordmark header, dated, findings written as insight (what → why →
 * what fixing looks like), an honest-scope box, and one quiet footer
 * line. The PDF library loads lazily, only when a visitor exports.
 */

export interface ReportSection {
  heading: string;
  lines?: string[];
  table?: { head: string[]; rows: string[][] };
}

export interface ToolReport {
  /** Slug used in the file name, e.g. 'datalayer-validator'. */
  tool: string;
  title: string;
  subtitle: string;
  sections: ReportSection[];
  /** Optional image printed near the top of the PDF (a PNG data URL,
   *  e.g. the QR code itself) — only the QR report uses it today. */
  image?: { dataUrl: string; widthMm: number; heightMm: number };
  /** What this check cannot see — printed in the honesty box. */
  scopeNote: string;
  /** One quiet closing line naming the fixing service. */
  ctaLine: string;
}

export function reportFileStem(tool: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `syncops-${tool}-report-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function csvEscape(v: string): string {
  return `"${v.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, head: string[], rows: string[][]): void {
  const lines = [head.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

/** A plain-text summary for pasting into WhatsApp, Slack or email. */
export function plainSummary(report: ToolReport, bullets: string[]): string {
  const d = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return [
    `${report.title} — SyncOps Studio`,
    `${report.subtitle} (${d})`,
    '',
    ...bullets.map((b) => `• ${b}`),
    '',
    `Honest scope: ${report.scopeNote}`,
    '',
    'Prepared with SyncOps Studio free tools — syncopsstudio.web.app/tools',
  ].join('\n');
}

async function buildPdfDoc(report: ToolReport) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const pageH = 297;
  const margin = 18;
  const width = pageW - margin * 2;
  let y = 0;

  const ink: [number, number, number] = [15, 23, 42];
  const muted: [number, number, number] = [100, 116, 139];
  const emerald: [number, number, number] = [4, 120, 87];
  const slate950: [number, number, number] = [2, 6, 23];

  const footer = () => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...muted);
    doc.text('Prepared with SyncOps Studio free tools · syncopsstudio.web.app/tools', margin, pageH - 10);
    doc.text(`Page ${doc.getNumberOfPages()}`, pageW - margin, pageH - 10, { align: 'right' });
  };
  const newPage = () => {
    footer();
    doc.addPage();
    y = 20;
  };
  const ensure = (needed: number) => {
    if (y + needed > pageH - 18) newPage();
  };
  const writeLines = (lines: string[], size = 10, color = ink, gap = 5) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    for (const line of lines) {
      const wrapped = doc.splitTextToSize(line, width) as string[];
      for (const w of wrapped) {
        ensure(gap);
        doc.text(w, margin, y);
        y += gap;
      }
    }
  };

  // Header band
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
  doc.text('FREE TOOLS REPORT', pageW - margin, 16, { align: 'right' });

  y = 38;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...ink);
  const titleLines = doc.splitTextToSize(report.title, width) as string[];
  for (const t of titleLines) {
    doc.text(t, margin, y);
    y += 7.5;
  }
  const dateStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  writeLines([report.subtitle, `Generated ${dateStr} · syncopsstudio.web.app`], 10, muted, 5);
  y += 3;
  doc.setDrawColor(52, 211, 153);
  doc.setLineWidth(0.6);
  doc.line(margin, y, margin + 24, y);
  y += 8;

  if (report.image) {
    const imgW = Math.min(report.image.widthMm, width);
    const imgH = Math.min(report.image.heightMm, width);
    ensure(imgH + 4);
    doc.addImage(report.image.dataUrl, 'PNG', margin + (width - imgW) / 2, y, imgW, imgH);
    y += imgH + 6;
  }

  for (const section of report.sections) {
    ensure(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...emerald);
    doc.text(section.heading.toUpperCase(), margin, y);
    y += 6.5;
    if (section.lines) {
      writeLines(section.lines, 10, ink, 5);
      y += 2;
    }
    if (section.table) {
      const cols = section.table.head.length;
      const firstW = cols > 2 ? width * 0.22 : width * 0.34;
      const restW = (width - firstW) / (cols - 1 || 1);
      const colW = section.table.head.map((_, i) => (i === 0 ? firstW : restW));
      const colX: number[] = [];
      let accX = margin;
      for (const w of colW) {
        colX.push(accX);
        accX += w;
      }
      // header row
      ensure(8);
      doc.setFillColor(241, 245, 249);
      doc.rect(margin, y - 4.5, width, 7.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...ink);
      section.table.head.forEach((h, i) => doc.text(h, colX[i] + 1.5, y));
      y += 7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      for (const row of section.table.rows) {
        const cells = row.map((cell, i) => doc.splitTextToSize(cell, colW[i] - 3) as string[]);
        const rowH = Math.max(...cells.map((c) => c.length)) * 4.4 + 2.5;
        ensure(rowH);
        cells.forEach((cellLines, i) => {
          cellLines.forEach((line, li) => doc.text(line, colX[i] + 1.5, y + li * 4.4));
        });
        y += rowH;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(margin, y - 1.5, margin + width, y - 1.5);
      }
      y += 4;
    }
  }

  // Honest-scope box
  ensure(24);
  const scopeLines = doc.splitTextToSize(report.scopeNote, width - 8) as string[];
  const boxH = scopeLines.length * 4.8 + 12;
  ensure(boxH);
  doc.setFillColor(255, 251, 235);
  doc.setDrawColor(217, 180, 84);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y - 4, width, boxH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(146, 64, 14);
  doc.text('WHAT THIS REPORT CANNOT SEE', margin + 4, y + 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...ink);
  scopeLines.forEach((line, i) => doc.text(line, margin + 4, y + 8 + i * 4.8));
  y += boxH + 6;

  writeLines([report.ctaLine], 9.5, muted, 4.6);
  footer();
  return doc;
}

/** The same branded report as a download (what the free PDF button uses). */
export async function downloadPdf(report: ToolReport): Promise<void> {
  const doc = await buildPdfDoc(report);
  doc.save(`${reportFileStem(report.tool)}.pdf`);
}

/** The same branded report as a Blob — for Share / Print, which need the
 *  file in hand instead of a download. Layout-identical to downloadPdf. */
export async function pdfBlob(report: ToolReport): Promise<Blob> {
  const doc = await buildPdfDoc(report);
  return doc.output('blob');
}
