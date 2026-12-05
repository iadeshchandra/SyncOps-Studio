import { useState, type ReactNode } from 'react';
import { Printer, Share2 } from 'lucide-react';
import { copyText, pdfBlob, plainSummary, type ToolReport } from '../lib/report';

/**
 * Share + Print for a tool report PDF — the same two actions the UTM
 * Builder's post-submission panel proved: the visitor already has the
 * report in hand (it downloaded the moment they submitted), so offer it
 * to a colleague or to paper, right here, without spending an email
 * send on the free plan. Nothing here runs on its own — every action
 * waits for the visitor's tap. A cancelled share is never an error.
 *
 * `report` may be null (some tools build no report without a result) —
 * then nothing renders. `leadingButton` lets the UTM panel keep its
 * Download button first in the same row.
 */
type ReportShareButtonsProps = {
  report: ToolReport | null;
  filename: string;
  summaryBullets: string[];
  /** Defaults to the report title. */
  shareTitle?: string;
  /** Defaults to `My <report title> from SyncOps Studio`. */
  shareText?: string;
  /** Defaults to 'Report copied — paste it anywhere.' */
  copyNote?: string;
  /** Defaults to 'Sharing is not available in this browser.' */
  shareUnavailableNote?: string;
  /** Defaults to 'Printing is not available in this browser.' */
  printUnavailableNote?: string;
  leadingButton?: ReactNode;
};

export default function ReportShareButtons({
  report,
  filename,
  summaryBullets,
  shareTitle,
  shareText,
  copyNote = 'Report copied — paste it anywhere.',
  shareUnavailableNote = 'Sharing is not available in this browser.',
  printUnavailableNote = 'Printing is not available in this browser.',
  leadingButton,
}: ReportShareButtonsProps) {
  const [actionNote, setActionNote] = useState('');

  if (!report) return null;
  const title = shareTitle ?? report.title;
  const text = shareText ?? `My ${report.title} from SyncOps Studio`;

  const share = async () => {
    try {
      const blob = await pdfBlob(report);
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title, text });
          return;
        } catch {
          /* cancelled or failed — fall through to the copy fallback */
        }
      }
      await copyText(plainSummary(report, summaryBullets));
      setActionNote(copyNote);
    } catch {
      setActionNote(shareUnavailableNote);
    }
  };

  const print = async () => {
    try {
      const blob = await pdfBlob(report);
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.onload = () => {
        window.setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            window.open(url, '_blank');
          }
          window.setTimeout(() => {
            URL.revokeObjectURL(url);
            iframe.remove();
          }, 5000);
        }, 400);
      };
      iframe.onerror = () => {
        window.open(url, '_blank');
        URL.revokeObjectURL(url);
        iframe.remove();
      };
      iframe.src = url;
      document.body.appendChild(iframe);
    } catch {
      setActionNote(printUnavailableNote);
    }
  };

  return (
    <>
      <div className="mt-3 flex flex-wrap gap-2">
        {leadingButton}
        <button
          type="button"
          onClick={() => void share()}
          className="btn-ghost inline-flex items-center gap-1.5"
        >
          <Share2 className="h-4 w-4" /> Share
        </button>
        <button
          type="button"
          onClick={() => void print()}
          className="btn-ghost inline-flex items-center gap-1.5"
        >
          <Printer className="h-4 w-4" /> Print
        </button>
      </div>
      {actionNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{actionNote}</p>}
    </>
  );
}
