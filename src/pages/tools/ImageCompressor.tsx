import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Image as ImageIcon, Loader2, Mail } from 'lucide-react';
import Header from '../../components/Header';
import Footer from '../../components/Footer';
import ToolCta from '../../components/ToolCta';
import { useConfigPageMeta } from '../../lib/meta';
import { trackEvent } from '../../lib/measurement';
import { saveLead, tooFastToBeHuman, hasLeadThrottle, setLeadThrottle, ALREADY_SENT_NOTE } from '../../lib/leads';
import { pingLeadAlert } from '../../lib/leadAlert';
import { postLeadToBrevo } from '../../lib/brevo';
import ReportShareButtons from '../../components/ReportShareButtons';
import { copyText, downloadPdf, reportFileStem } from '../../lib/report';
import {
  analyseImage,
  buildImageReport,
  countGifFrames,
  fitDimensions,
  formatBytes,
  formatWord,
  imageLeadLabel,
  mimeForFormat,
  outputFileName,
  percentSaved,
  IMAGE_DEFAULT_MAX_WIDTH,
  IMAGE_DEFAULT_QUALITY,
  IMAGE_FORMATS,
  type CompressedImage,
  type ImageFormat,
  type ImageInfo,
} from '../../lib/imageCompressor';

/** Lead source for this tool's capture — the short slug the brief and
 *  the console know it by (the page's tool id stays 'image-compressor'
 *  for analytics). */
const SOURCE = 'image-compressor';

export default function ImageCompressor() {
  useConfigPageMeta('toolImageCompressor');

  const [fileName, setFileName] = useState('');
  const [original, setOriginal] = useState<ImageInfo | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [maxWidth, setMaxWidth] = useState(String(IMAGE_DEFAULT_MAX_WIDTH));
  const [maxHeight, setMaxHeight] = useState('');
  const [quality, setQuality] = useState(IMAGE_DEFAULT_QUALITY);
  const [format, setFormat] = useState<ImageFormat>('webp');
  const [compressed, setCompressed] = useState<CompressedImage | null>(null);
  const [compressedUrl, setCompressedUrl] = useState<string | null>(null);
  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [email, setEmail] = useState('');
  // Honeypot: a field no human ever sees or fills. A value here means
  // a bot — the gate then behaves exactly as normal (PDF downloads,
  // same note) but saves nothing. Never stored.
  const [trap, setTrap] = useState('');
  const [gateState, setGateState] = useState<'idle' | 'saving' | 'done'>(() =>
    hasLeadThrottle(SOURCE) ? 'done' : 'idle',
  );
  const [gateNote, setGateNote] = useState(() => (hasLeadThrottle(SOURCE) ? ALREADY_SENT_NOTE : ''));
  const shownAt = useRef(Date.now());
  const started = useRef(false);
  const completed = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const checks = useMemo(
    () => (original ? analyseImage(original, compressed) : []),
    [original, compressed],
  );
  const report = useMemo(
    () =>
      original
        ? buildImageReport(
            original,
            compressed,
            checks,
            maxWidth.trim() ? Number(maxWidth) : null,
            maxHeight.trim() ? Number(maxHeight) : null,
            quality,
          )
        : null,
    [original, compressed, checks, maxWidth, maxHeight, quality],
  );
  const label = useMemo(
    () => (original ? imageLeadLabel(original, compressed) : ''),
    [original, compressed],
  );
  const savedPct = original && compressed ? percentSaved(original.size, compressed.size) : 0;

  const markStarted = () => {
    if (!started.current) {
      started.current = true;
      trackEvent('tool_started', { tool: 'image-compressor' });
    }
  };

  // Read the file: the browser measures its real dimensions from the
  // bytes on this device. A file that is not a picture, or whose size
  // the browser cannot read, gets a plain-words error — never a
  // guessed dimension. For GIFs the frame count is read from the bytes
  // first, so an animated GIF warns before it is compressed — canvas
  // drawImage keeps only the first frame.
  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    markStarted();
    setError('');
    setCompressed(null);
    setCompressedBlob(null);
    if (compressedUrl) URL.revokeObjectURL(compressedUrl);
    setCompressedUrl(null);
    if (!file.type.startsWith('image/')) {
      setError('That file is not an image — choose a JPG, PNG, WebP, GIF or AVIF file.');
      return;
    }
    let frames: number | undefined;
    if (file.type === 'image/gif') {
      try {
        frames = countGifFrames(new Uint8Array(await file.arrayBuffer()));
      } catch {
        frames = undefined;
      }
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        setError('The browser could not read this file’s dimensions — try a JPG, PNG or WebP file.');
        return;
      }
      if (originalUrl) URL.revokeObjectURL(originalUrl);
      setFileName(file.name);
      setOriginalUrl(url);
      setOriginal({ name: file.name, mime: file.type, width: img.naturalWidth, height: img.naturalHeight, size: file.size, frames });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('That file could not be read as an image — try a JPG, PNG or WebP file.');
    };
    img.src = url;
  };

  // Compress — in this browser, on this device. A canvas draws the
  // picture at the fitted size and toBlob writes the chosen format:
  // JPEG and WebP take the quality slider, PNG ignores it (lossless).
  // JPEG has no transparency, so clear areas are drawn on white
  // instead of the black a bare canvas would give them. Debounced so
  // dragging the quality slider does not re-compress on every step.
  useEffect(() => {
    if (!original || !originalUrl) return;
    const maxW = maxWidth.trim() ? Number(maxWidth) : null;
    const maxH = maxHeight.trim() ? Number(maxHeight) : null;
    if ((maxW !== null && (!Number.isFinite(maxW) || maxW <= 0)) || (maxH !== null && (!Number.isFinite(maxH) || maxH <= 0))) {
      return;
    }
    setCompressing(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const fitted = fitDimensions(img.naturalWidth, img.naturalHeight, maxW, maxH);
        const canvas = document.createElement('canvas');
        canvas.width = fitted.width;
        canvas.height = fitted.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setCompressing(false);
          setError('This browser could not start the compression — try a different browser.');
          return;
        }
        if (format === 'jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, fitted.width, fitted.height);
        }
        ctx.drawImage(img, 0, 0, fitted.width, fitted.height);
        canvas.toBlob(
          (blob) => {
            if (cancelled) return;
            setCompressing(false);
            if (!blob) {
              setError('The compression produced no file — try a different format or a smaller picture.');
              return;
            }
            if (compressedUrl) URL.revokeObjectURL(compressedUrl);
            setCompressedBlob(blob);
            setCompressedUrl(URL.createObjectURL(blob));
            setCompressed({
              width: fitted.width,
              height: fitted.height,
              size: blob.size,
              format,
              quality: format === 'png' ? 0 : quality,
            });
            if (!completed.current) {
              completed.current = true;
              trackEvent('tool_completed', { tool: 'image-compressor' });
            }
          },
          mimeForFormat(format),
          format === 'png' ? undefined : quality,
        );
      };
      img.onerror = () => {
        if (cancelled) return;
        setCompressing(false);
        setError('That file could not be read as an image — try a JPG, PNG or WebP file.');
      };
      img.src = originalUrl;
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [original, originalUrl, maxWidth, maxHeight, quality, format]); // eslint-disable-line react-hooks/exhaustive-deps

  const downloadCompressed = () => {
    if (!compressedBlob || !original) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(compressedBlob);
    a.download = outputFileName(original.name, format);
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    trackEvent('report_exported', { tool: 'image-compressor', format: 'download' });
  };

  const copySizes = async () => {
    if (!original) return;
    await copyText(
      compressed
        ? `${original.name}: ${formatBytes(original.size)} → ${formatBytes(compressed.size)} (${savedPct}% smaller), ${compressed.width}×${compressed.height} ${formatWord(mimeForFormat(compressed.format))}`
        : `${original.name}: ${formatBytes(original.size)}, ${original.width}×${original.height}`,
    );
  };

  // The gated PDF — the same capture the OG Preview Generator uses:
  // an email unlocks the branded PDF, and the lead is saved with the
  // findings in plain words (the pixel-auditor-scan pattern). The
  // compressed file itself is never gated: it downloads free above.
  const gatedPdf = async () => {
    if (!report || !original) return;
    const em = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
      setGateNote('Enter a valid email and the full PDF is yours — it downloads straight away.');
      return;
    }
    if (hasLeadThrottle(SOURCE)) {
      // Already sent from this browser — the PDF downloads again, no
      // second lead is saved.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'image-compressor', format: 'pdf' });
      setGateState('done');
      setGateNote(ALREADY_SENT_NOTE);
      return;
    }
    // Honeypot tripped, or submitted faster than a person could read
    // the form — same branch, same invisible behaviour.
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Honeypot tripped: the normal success behaviour (the PDF is the
      // visitor's either way), but no lead is saved and nothing is
      // posted anywhere — a bot should not learn it was caught.
      await downloadPdf(report);
      trackEvent('report_exported', { tool: 'image-compressor', format: 'pdf' });
      setGateState('done');
      setGateNote(
        'Your report is downloading. The studio may follow up once, personally, with anything this picture could not say — no newsletter, no spam.',
      );
      return;
    }
    setGateState('saving');
    const saved = await saveLead({
      email: em,
      domain: label,
      score: 0,
      grade: '—',
      source: SOURCE,
    });
    if (saved) trackEvent('lead_captured', { tool: 'image-compressor', source: SOURCE });
    if (saved) pingLeadAlert('Image Compressor', label, checks.filter((c) => c.level !== 'ok').map((c) => c.title).slice(0, 3).join(' · ') || 'Compressed smaller');
    if (saved) postLeadToBrevo({ email: em, source: SOURCE, domain: label, score: 0, grade: '—' });
    if (saved) setLeadThrottle(SOURCE);
    await downloadPdf(report);
    trackEvent('report_exported', { tool: 'image-compressor', format: 'pdf' });
    setGateState('done');
    setGateNote(
      saved
        ? 'Your report is downloading. The studio may follow up once, personally, with anything this picture could not say — no newsletter, no spam.'
        : 'Your report is downloading. (Your email could not be saved just now — the report is yours regardless.)',
    );
  };

  const summaryBullets = checks
    .filter((c) => c.level !== 'ok')
    .map((c) => `${c.title}: ${c.meaning}${c.fix ? ` Fix first: ${c.fix}` : ''}`);
  const shareBullets =
    summaryBullets.length > 0
      ? summaryBullets
      : [`${savedPct}% smaller — ${original ? formatBytes(original.size) : ''} to ${compressed ? formatBytes(compressed.size) : ''}.`];
  const formatNote = IMAGE_FORMATS.find((f) => f.id === format)?.note ?? '';

  return (
    <div className="min-h-screen bg-slate-950">
      <Header />
      <main id="main" className="mx-auto max-w-7xl px-4 pb-20 pt-12 sm:px-6">
        <p className="eyebrow">
          <Link to="/tools" className="hover:text-cyan-300">free studio tools</Link> · compressor
        </p>
        <h1 className="h-display mt-2 text-3xl sm:text-4xl">Make your image smaller, on your device</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-slate-400">
          Choose a picture, pick a size and a format, and download the smaller file — with the
          exact bytes before and after, and the plain-words checks that say what to fix first.
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-amber-200/90">
          Your images never leave this browser — compression happens on your device.
        </p>

        <div
          className={`glass mt-10 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            dragging ? 'border-emerald-400 bg-emerald-950/30' : 'border-slate-700'
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void chooseFile(e.dataTransfer.files?.[0]);
          }}
        >
          <ImageIcon className="mx-auto h-8 w-8 text-slate-500" />
          <p className="mt-3 font-semibold text-slate-100">Drop an image here, or choose one</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-400">
            JPG, PNG, WebP, GIF or AVIF. One image at a time in this first version.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Choose an image to compress"
            onChange={(e) => {
              void chooseFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="btn-primary mt-5 inline-flex items-center gap-2"
          >
            Choose an image
          </button>
          {error && <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-rose-300">{error}</p>}
        </div>

        {original && (
          <>
            <div className="mt-10 grid gap-6 lg:grid-cols-5">
              <div className="glass rounded-lg p-6 lg:col-span-2">
                <h2 className="h-display text-lg">Your picture</h2>
                <dl className="mt-4 space-y-2 text-sm leading-relaxed">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">File</dt>
                    <dd className="truncate font-semibold text-slate-100">{fileName}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Format</dt>
                    <dd className="font-semibold text-slate-100">{formatWord(original.mime)}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Dimensions</dt>
                    <dd className="font-semibold text-slate-100">{original.width}×{original.height}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">File size</dt>
                    <dd className="font-semibold text-slate-100">{formatBytes(original.size)}</dd>
                  </div>
                </dl>

                <label htmlFor="img-max-width" className="label-dark mt-6 block">Max width (px)</label>
                <input
                  id="img-max-width"
                  type="number"
                  min={1}
                  className="input-dark"
                  value={maxWidth}
                  placeholder="1920"
                  onChange={(e) => { markStarted(); setMaxWidth(e.target.value); }}
                />
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  The picture is scaled down to fit — its shape is kept, never stretched.
                </p>

                <label htmlFor="img-max-height" className="label-dark mt-5 block">Max height (px) — optional</label>
                <input
                  id="img-max-height"
                  type="number"
                  min={1}
                  className="input-dark"
                  value={maxHeight}
                  placeholder="No limit"
                  onChange={(e) => { markStarted(); setMaxHeight(e.target.value); }}
                />

                <label htmlFor="img-format" className="label-dark mt-5 block">Output format</label>
                <select
                  id="img-format"
                  className="input-dark"
                  value={format}
                  onChange={(e) => { markStarted(); setFormat(e.target.value as ImageFormat); }}
                >
                  {IMAGE_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{formatNote}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Quality applies to JPEG and WebP only — PNG is lossless, so the slider does nothing for it.
                </p>

                <label htmlFor="img-quality" className="label-dark mt-5 block">
                  Quality — {Math.round(quality * 100)}%
                </label>
                <input
                  id="img-quality"
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={quality}
                  disabled={format === 'png'}
                  className="w-full accent-emerald-400 disabled:opacity-40"
                  onChange={(e) => { markStarted(); setQuality(Number(e.target.value)); }}
                />
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  {format === 'png'
                    ? 'PNG ignores quality — it keeps every pixel exactly.'
                    : 'Lower quality means a smaller file and a softer picture — 80% is the usual balance.'}
                </p>
              </div>

              <div className="lg:col-span-3">
                <div className="glass rounded-lg p-6">
                  <h2 className="h-display text-lg">Before and after</h2>
                  {compressing && (
                    <p className="mt-3 flex items-center gap-2 text-sm leading-relaxed text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin" /> Compressing…
                    </p>
                  )}
                  {!compressing && compressed && originalUrl && compressedUrl && (
                    <>
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <figure>
                          <img src={originalUrl} alt="Original image" className="max-h-64 w-full rounded-lg border border-slate-800 object-contain bg-slate-900/60" />
                          <figcaption className="mt-2 text-xs leading-relaxed text-slate-400">
                            Before — {original.width}×{original.height} · {formatBytes(original.size)}
                          </figcaption>
                        </figure>
                        <figure>
                          <img src={compressedUrl} alt="Compressed image" className="max-h-64 w-full rounded-lg border border-slate-800 object-contain bg-slate-900/60" />
                          <figcaption className="mt-2 text-xs leading-relaxed text-slate-400">
                            After — {compressed.width}×{compressed.height} · {formatBytes(compressed.size)} · {savedPct}% smaller
                          </figcaption>
                        </figure>
                      </div>
                      <div className="mt-5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={downloadCompressed}
                          className="btn-primary inline-flex items-center gap-2"
                        >
                          <Download className="h-4 w-4" /> Download the compressed file
                        </button>
                        <button
                          type="button"
                          onClick={() => void copySizes()}
                          className="btn-ghost inline-flex items-center gap-1.5"
                        >
                          Copy the sizes
                        </button>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-slate-500">
                        The download is free — no email needed. The file above is yours either way.
                      </p>
                    </>
                  )}
                  {!compressing && !compressed && (
                    <p className="mt-3 text-sm leading-relaxed text-slate-400">Compressing your picture…</p>
                  )}
                </div>

                <div className="glass mt-6 rounded-lg p-6">
                  <h2 className="h-display text-lg">What to fix first</h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-400">
                    Each check says what it means and what to fix first — in the order to fix them.
                  </p>
                  <ul className="mt-5 space-y-4">
                    {checks.map((c) => (
                      <li key={c.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
                        <p className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              c.level === 'error'
                                ? 'rounded-full bg-rose-950 px-2 py-0.5 text-xs font-semibold text-rose-300'
                                : c.level === 'warning'
                                  ? 'rounded-full bg-amber-950 px-2 py-0.5 text-xs font-semibold text-amber-300'
                                  : 'rounded-full bg-emerald-950 px-2 py-0.5 text-xs font-semibold text-emerald-300'
                            }
                          >
                            {c.level === 'error' ? 'Fix now' : c.level === 'warning' ? 'Fix soon' : 'Good'}
                          </span>
                          <span className="font-semibold text-slate-100">{c.title}</span>
                        </p>
                        <p className="mt-2 text-sm leading-relaxed text-slate-400">{c.meaning}</p>
                        {c.fix && (
                          <p className="mt-1 text-sm leading-relaxed text-slate-300">
                            <span className="font-semibold text-slate-100">Fix first: </span>{c.fix}
                          </p>
                        )}
                      </li>
                    ))}
                    {checks.length === 0 && (
                      <li className="text-sm leading-relaxed text-slate-400">Checks appear once the picture is compressed.</li>
                    )}
                  </ul>
                </div>
              </div>
            </div>

            <div className="glass mt-6 rounded-lg p-6">
              <h3 className="h-display text-lg">The full comparison, as a PDF</h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
                The size before and after, every check with its fix, and what one image costs a
                page — in one branded document you can hand to a developer or a colleague. It
                downloads the moment you give an email — the email lets the studio follow up
                once, personally, with anything this picture could not say.
              </p>
              {/* Honeypot — off-screen, aria-hidden, never stored. */}
              <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-px w-px overflow-hidden">
                <label>
                  Leave this field empty
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={trap}
                    onChange={(e) => setTrap(e.target.value)}
                  />
                </label>
              </div>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <label className="sr-only" htmlFor="img-email">Email for the full report</label>
                <input
                  id="img-email"
                  type="email"
                  className="input-dark flex-1"
                  placeholder="you@your-store.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void gatedPdf(); }}
                />
                <button
                  type="button"
                  onClick={() => void gatedPdf()}
                  disabled={gateState === 'saving'}
                  className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {gateState === 'saving' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  {gateState === 'done' ? 'Download the PDF again' : 'Email me the full report'}
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                We&apos;ll email nothing beyond this report and one personal follow-up — and
                nothing else unless you ask. Reply &apos;stop&apos; to any email and we stop.
              </p>
              {gateNote && <p className="mt-3 text-sm leading-relaxed text-slate-300">{gateNote}</p>}
              {gateState === 'done' && report && (
                <ReportShareButtons
                  report={report}
                  filename={`${reportFileStem('image-compressor')}.pdf`}
                  summaryBullets={shareBullets}
                  shareTitle="Image Compressor Report"
                  shareText="My image compressor report from SyncOps Studio"
                />
              )}
            </div>
          </>
        )}

        <div className="glass mt-6 rounded-lg p-6">
          <h2 className="h-display text-lg">What this tool cannot do</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            One image at a time in this first version — no bulk yet. It makes one file smaller;
            it cannot measure your page, count how many images it carries, or say what they
            weigh together. And it cannot prove a faster page — only a smaller file. The Deep
            Test measures the live page for real: every image, every tag, and what actually
            holds the load back.
          </p>
        </div>

        <ToolCta servicePath="/services/deep-test" serviceLabel="See Deep Test for AI-Built Apps" />
      </main>
      <Footer />
    </div>
  );
}
