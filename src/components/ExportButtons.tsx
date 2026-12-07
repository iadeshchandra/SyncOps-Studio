import { useState } from 'react';
import { Check, ClipboardCopy, FileDown, Table } from 'lucide-react';
import { trackEvent } from '../lib/measurement';

/**
 * The one export strip every tool shows under its results:
 * PDF report · CSV · Copy summary. Quiet, consistent, never a gate.
 */
export default function ExportButtons({
  tool,
  onPdf,
  onCsv,
  onCopy,
}: {
  tool: string;
  onPdf?: () => Promise<void>;
  onCsv?: () => void;
  onCopy?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const pdf = async () => {
    if (!onPdf || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onPdf();
      trackEvent('report_exported', { tool, format: 'pdf' });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const csv = () => {
    onCsv?.();
    trackEvent('report_exported', { tool, format: 'csv' });
  };
  const copy = async () => {
    if (!onCopy) return;
    await onCopy();
    trackEvent('report_exported', { tool, format: 'summary' });
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const cls =
    'inline-flex items-center gap-1.5 rounded-full border border-slate-700 px-4 py-2.5 text-[13px] font-semibold text-slate-200 transition-colors hover:border-emerald-500/60 hover:text-emerald-200 disabled:opacity-50';

  return (
    <div className="mt-8 border-t border-slate-800/80 pt-5">
      <p className="telemetry">take this with you</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {onPdf && (
          <button type="button" onClick={pdf} disabled={busy} className={cls}>
            <FileDown className="h-4 w-4" /> {busy ? 'Preparing PDF…' : 'PDF report'}
          </button>
        )}
        {onCsv && (
          <button type="button" onClick={csv} className={cls}>
            <Table className="h-4 w-4" /> CSV
          </button>
        )}
        {onCopy && (
          <button type="button" onClick={copy} className={cls}>
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <ClipboardCopy className="h-4 w-4" />}
            {copied ? 'Copied' : 'Copy summary'}
          </button>
        )}
      </div>
      {failed && (
        <p className="mt-2 text-sm text-rose-300">The PDF could not be prepared in this browser — the CSV and copy options still work.</p>
      )}
    </div>
  );
}
