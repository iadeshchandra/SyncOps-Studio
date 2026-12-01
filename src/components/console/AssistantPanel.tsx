import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ASSISTANT_SYSTEM_PROMPT,
  assistantUserText,
  buildSnapshot,
  type ChatTurn,
} from '../../lib/assistant';
import { complete, hasAnyProvider, loadAiConfig } from '../../lib/aiRouter';
import {
  approveBriefItem,
  computeBrief,
  dismissBriefItem,
  recordFollowUpSent,
  type BriefItem,
  type BriefResult,
} from '../../lib/brief';
import { loadRelayConfig, sendFollowUpViaRelay } from '../../lib/followup';
import type { ServiceLine } from '../../data/services';
import { useServiceLines } from '../../lib/siteConfig';
import { copyText } from '../../lib/report';

// Studio Assistant — Phase 1 (Advisor). A read-only chat dock for the owner:
// it reads a live snapshot of console data (see lib/assistant.ts), answers
// from it with provenance under every answer, and drafts text. It writes
// NOTHING — no Firestore writes, no settings changes. Rendered through a
// body portal per the overlay law, full-width on phones.

interface PanelMessage {
  role: 'user' | 'model';
  text: string;
  provenance?: string;
}

const SUGGESTIONS = [
  'What needs my attention today?',
  'How much pipeline value is open right now?',
  'Summarise my latest leads',
  'Which services are currently hidden?',
  'Draft a polite follow-up to my newest lead',
];

const WATCHER_LABELS: Record<BriefItem['watcher'], string> = {
  operations: 'Operations',
  money: 'Money',
  qa: 'QA guardian',
  security: 'Security',
  content: 'Content',
};

/** The Proactive Brief — Phase 2's front door. Runs the deterministic
 * watcher review (lib/brief.ts) when the panel opens and presents what
 * needs the owner, with the work already prepared. Approving runs only
 * the item's whitelisted action; dismissing is remembered by state
 * fingerprint. Works with no Gemini key at all — the brief is arithmetic. */
function BriefSection({
  lines,
  onOpenTab,
}: {
  lines: ServiceLine[];
  onOpenTab?: (tab: string) => void;
}) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [result, setResult] = useState<BriefResult | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draftOpen, setDraftOpen] = useState<string | null>(null);
  const [draftCopied, setDraftCopied] = useState<string | null>(null);
  // Layer 2 send state: the owner's edits to a sendable draft, the last
  // send error per item (Brevo's own words via the relay), and the
  // session's what/why lines for completed sends.
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const [sentLines, setSentLines] = useState<string[]>([]);

  const run = async () => {
    setPhase('loading');
    try {
      const r = await computeBrief(lines);
      setResult(r);
      setGone(new Set());
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  };

  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const approve = async (item: BriefItem) => {
    if (item.send && item.action.kind === 'sendFollowUp') {
      // One-touch send: console → relay → Brevo. The item resolves
      // only on Brevo's confirmation (via the relay); any failure
      // surfaces Brevo's own error text and the item stays.
      setBusyId(item.id);
      setSendErrors((e) => ({ ...e, [item.id]: '' }));
      try {
        const cfg = await loadRelayConfig();
        if (!cfg) {
          throw new Error(
            'The relay is not set up yet — add the two relay entries (Worker URL + relay token) in the API Keys tab first.',
          );
        }
        const draft = edits[item.id] ?? { subject: item.send.subject, body: item.send.body };
        const { messageId } = await sendFollowUpViaRelay(cfg, {
          to: item.send.leadEmail,
          subject: draft.subject,
          body: draft.body,
        });
        await recordFollowUpSent(item, messageId);
        setSentLines((l) => [
          `Sent to ${item.send!.leadEmail} — why: ${item.send!.decision} · Brevo message ${messageId} · ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`,
          ...l,
        ]);
        setGone((s) => new Set(s).add(item.id));
      } catch (err) {
        setSendErrors((e) => ({
          ...e,
          [item.id]: err instanceof Error ? err.message : 'The send failed.',
        }));
      } finally {
        setBusyId(null);
      }
      return;
    }
    setBusyId(item.id);
    try {
      await approveBriefItem(item);
      if (item.action.kind === 'openTab') {
        onOpenTab?.(item.action.tab);
      } else {
        setGone((s) => new Set(s).add(item.id));
      }
    } catch {
      /* the item stays — the owner can retry */
    } finally {
      setBusyId(null);
    }
  };

  const markHandled = async (item: BriefItem) => {
    if (item.action.kind !== 'sendFollowUp') return;
    setBusyId(item.id);
    try {
      await approveBriefItem({
        ...item,
        action: { kind: 'markLeadRead', leadId: item.action.leadId },
      });
      setGone((s) => new Set(s).add(item.id));
    } catch {
      /* the item stays */
    } finally {
      setBusyId(null);
    }
  };

  const dismiss = async (item: BriefItem) => {
    setBusyId(item.id);
    try {
      await dismissBriefItem(item);
      setGone((s) => new Set(s).add(item.id));
    } catch {
      /* the item stays */
    } finally {
      setBusyId(null);
    }
  };

  const visible = (result?.items ?? []).filter((i) => !gone.has(i.id));
  const preparedCount = visible.filter((i) => i.prepared).length;

  return (
    <div className="max-h-[46%] shrink-0 overflow-y-auto border-b border-slate-800/80 px-4 py-3">
      <div className="flex items-center gap-2">
        <ClipboardList className="h-4 w-4 text-emerald-300" />
        <p className="h-display text-[13px]">Your brief</p>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => void run()}
          className="flex items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-emerald-300"
        >
          <RefreshCw className="h-3 w-3" /> Re-run review
        </button>
      </div>
      {phase === 'loading' && (
        <p className="mt-2 flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          Reviewing your studio since your last visit…
        </p>
      )}
      {phase === 'error' && (
        <p className="mt-2 text-xs text-rose-300">
          The review could not finish — your data is untouched. Try “Re-run review”.
        </p>
      )}
      {phase === 'ready' && result && (
        <>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
            {visible.length === 0 ? (
              <>All clear — nothing needs you since your last visit.</>
            ) : (
              <>
                <span className="text-slate-100">
                  {visible.length} thing{visible.length === 1 ? '' : 's'} need{visible.length === 1 ? 's' : ''} you
                  {preparedCount > 0 ? ` · ${preparedCount} prepared` : ''}
                </span>{' '}
                — reviewed since{' '}
                {result.firstRun
                  ? 'the beginning (first review, looking back 30 days)'
                  : new Date(result.since).toLocaleString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                . Nothing here changes anything without your tap.
              </>
            )}
          </p>
          {sentLines.length > 0 && (
            <div className="mt-2 space-y-1">
              {sentLines.map((line, i) => (
                <p key={i} className="rounded-md border border-emerald-400/25 bg-emerald-400/5 px-2.5 py-1.5 text-[11px] leading-relaxed text-emerald-200">
                  {line}
                </p>
              ))}
            </div>
          )}
          <div className="mt-2.5 space-y-2.5">
            {visible.map((item) => (
              <div key={item.id} className="glass rounded-lg p-3.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-200">
                    {WATCHER_LABELS[item.watcher]}
                  </span>
                  <p className="telemetry">{item.provenance}</p>
                </div>
                <p className="mt-2 text-sm font-medium leading-snug text-slate-100">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.detail}</p>
                {item.send && (
                  <div className="mt-2 rounded-md border border-slate-800 bg-slate-900/70 p-2.5">
                    <p className="text-[11px] leading-relaxed text-slate-300">
                      <span className="font-semibold text-emerald-300">Decision: </span>
                      {item.send.decision}
                    </p>
                    <input
                      className="field mt-2 !py-1.5 text-xs"
                      value={edits[item.id]?.subject ?? item.send.subject}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [item.id]: {
                            subject: e.target.value,
                            body: prev[item.id]?.body ?? item.send!.body,
                          },
                        }))
                      }
                      aria-label="Email subject"
                    />
                    <textarea
                      className="field mt-1.5 min-h-[118px] text-xs leading-relaxed"
                      value={edits[item.id]?.body ?? item.send.body}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [item.id]: {
                            subject: prev[item.id]?.subject ?? item.send!.subject,
                            body: e.target.value,
                          },
                        }))
                      }
                      aria-label="Email body"
                    />
                    {sendErrors[item.id] && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-rose-300">
                        {sendErrors[item.id]}
                      </p>
                    )}
                  </div>
                )}
                {item.prepared && !item.send && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setDraftOpen((d) => (d === item.id ? null : item.id))}
                      className="flex items-center gap-1 text-[11px] font-medium text-emerald-300 transition hover:text-emerald-200"
                    >
                      <ChevronDown
                        className={`h-3 w-3 transition ${draftOpen === item.id ? 'rotate-180' : ''}`}
                      />
                      {draftOpen === item.id ? 'Hide the prepared work' : 'See the prepared work'}
                    </button>
                    {draftOpen === item.id && (
                      <div className="mt-1.5 rounded-md border border-slate-800 bg-slate-900/70 p-2.5">
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                          {item.prepared}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            void copyText(item.prepared ?? '');
                            setDraftCopied(item.id);
                            setTimeout(() => setDraftCopied((c) => (c === item.id ? null : c)), 1500);
                          }}
                          className="mt-2 flex items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-emerald-300"
                        >
                          <Copy className="h-3 w-3" /> {draftCopied === item.id ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void approve(item)}
                    className="btn-primary !px-3 !py-1.5 text-xs"
                  >
                    {busyId === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <span className="flex items-center gap-1">
                        <Check className="h-3.5 w-3.5" /> {item.approveLabel}
                      </span>
                    )}
                  </button>
                  {item.send && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void markHandled(item)}
                      className="rounded-md border border-slate-700/80 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
                    >
                      Mark handled instead
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void dismiss(item)}
                    className="rounded-md border border-slate-700/80 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function AssistantPanel({
  open,
  onClose,
  onOpenApiKeys,
  onOpenTab,
}: {
  open: boolean;
  onClose: () => void;
  onOpenApiKeys: () => void;
  onOpenTab?: (tab: string) => void;
}) {
  const lines = useServiceLines();
  const [keyState, setKeyState] = useState<'checking' | 'missing' | 'ready'>('checking');
  /** True once any router provider is configured (lib/aiRouter). */
  const keyRef = useRef<boolean>(false);
  const [messages, setMessages] = useState<PanelMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const openedOnce = useRef(false);

  // Check the AI router's providers the first time the panel opens.
  useEffect(() => {
    if (!open || openedOnce.current) return;
    openedOnce.current = true;
    loadAiConfig()
      .then((cfg) => {
        const ready = hasAnyProvider(cfg);
        keyRef.current = ready;
        setKeyState(ready ? 'ready' : 'missing');
      })
      .catch(() => setKeyState('missing'));
  }, [open ]);

  useEffect(() => {
    if (open) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }
  }, [open, onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy, open]);

  if (!open) return null;

  const send = async (raw?: string) => {
    const question = (raw ?? input).trim();
    if (!question || busy || !keyRef.current) return;
    setInput('');
    setError(null);
    setBusy(true);
    const history: ChatTurn[] = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: question }]);
    try {
      const snapshot = await buildSnapshot(lines);
      const res = await complete('assistant', assistantUserText(snapshot, question), {
        system: ASSISTANT_SYSTEM_PROMPT,
        history: history.slice(-6),
        temperature: 0.2,
        maxOutputTokens: 1200,
      });
      const provenance = `Read: ${snapshot.sources.join(' · ')} — ${new Date(
        snapshot.takenAt,
      ).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · Answered by ${res.label}`;
      setMessages((m) => [...m, { role: 'model', text: res.text, provenance }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[130] flex justify-end">
      <button
        type="button"
        aria-label="Close assistant"
        onClick={onClose}
        className="absolute inset-0 hidden bg-black/50 sm:block"
      />
      <section className="relative flex h-full w-full flex-col border-l border-slate-800 bg-slate-950 shadow-2xl sm:w-[430px]">
        <header className="flex items-center gap-3 border-b border-slate-800/80 px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-400/10 text-emerald-300">
            <Sparkles className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="h-display text-sm">Studio Assistant</p>
            <p className="telemetry">brief first · advisor · acts only on your tap</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md border border-slate-800 p-2 text-slate-400 transition hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <BriefSection lines={lines} onOpenTab={onOpenTab} />

        {keyState === 'checking' && (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" /> Checking for your AI key…
          </div>
        )}

        {keyState === 'missing' && (
          <div className="flex-1 overflow-y-auto p-4">
            <div className="glass rounded-lg p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/10 text-amber-300">
                <KeyRound className="h-5 w-5" />
              </span>
              <h3 className="h-display mt-3 text-base">One key unlocks the assistant</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                The assistant runs on Google's Gemini free tier — no cost, no card. It needs a
                Gemini API key stored in this console:
              </p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-slate-300">
                <li>
                  Open <span className="text-slate-100">aistudio.google.com/apikey</span> and create
                  a key (free).
                </li>
                <li>In the API Keys tab, add it with the “Google Gemini” preset.</li>
                <li>Come back here — the assistant wakes up automatically.</li>
              </ol>
              <button type="button" onClick={onOpenApiKeys} className="btn-primary mt-4 w-full">
                Open the API Keys tab
              </button>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                The key lives in the owner-only keys document — the database rules make it
                unreadable to anyone but you, and it is never sent to the public site or the
                client portal.
              </p>
            </div>
          </div>
        )}

        {keyState === 'ready' && (
          <>
            <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {messages.length === 0 && (
                <div>
                  <p className="text-sm leading-relaxed text-slate-300">
                    The brief above is my round of your studio since your last visit. You can also
                    ask me anything — orders, leads, clients, what's waiting on you, or what a tab
                    does. I read the live console data before every answer and show what I read
                    under it.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => void send(s)}
                        className="rounded-full border border-slate-700/80 px-3 py-1.5 text-xs text-slate-200 transition hover:border-emerald-400/50 hover:text-emerald-200"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[85%] rounded-lg rounded-br-sm bg-emerald-500/15 px-3.5 py-2.5 text-sm leading-relaxed text-emerald-50">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={i} className="flex justify-start">
                    <div className="max-w-[92%] rounded-lg rounded-bl-sm border border-slate-800 bg-slate-900/60 px-3.5 py-2.5">
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                        {m.text}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-800/80 pt-2">
                        <p className="telemetry">{m.provenance}</p>
                        <button
                          type="button"
                          onClick={() => {
                            void copyText(m.text);
                            setCopied(i);
                            setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500);
                          }}
                          className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-400 transition hover:text-emerald-300"
                        >
                          <Copy className="h-3 w-3" /> {copied === i ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  </div>
                ),
              )}
              {busy && (
                <div className="flex items-center gap-2 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  Reading your console data…
                </div>
              )}
              {error && (
                <p className="rounded-lg border border-rose-800/60 bg-rose-950/30 px-3.5 py-2.5 text-sm text-rose-200">
                  {error}
                </p>
              )}
            </div>
            <form
              className="flex items-end gap-2 border-t border-slate-800/80 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                placeholder="Ask about your studio…"
                className="field max-h-28 flex-1 resize-none"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="btn-primary shrink-0 !px-3.5"
                aria-label="Send"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}
