import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, KeyRound, Loader2, Send, Sparkles, X } from 'lucide-react';
import {
  askAssistant,
  buildSnapshot,
  loadGeminiKey,
  type ChatTurn,
} from '../../lib/assistant';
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

export default function AssistantPanel({
  open,
  onClose,
  onOpenApiKeys,
}: {
  open: boolean;
  onClose: () => void;
  onOpenApiKeys: () => void;
}) {
  const lines = useServiceLines();
  const [keyState, setKeyState] = useState<'checking' | 'missing' | 'ready'>('checking');
  const keyRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<PanelMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const openedOnce = useRef(false);

  // Load the Gemini key the first time the panel opens.
  useEffect(() => {
    if (!open || openedOnce.current) return;
    openedOnce.current = true;
    loadGeminiKey()
      .then((k) => {
        keyRef.current = k;
        setKeyState(k ? 'ready' : 'missing');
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
      const answer = await askAssistant(keyRef.current, history, snapshot, question);
      const provenance = `Read: ${snapshot.sources.join(' · ')} — ${new Date(
        snapshot.takenAt,
      ).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
      setMessages((m) => [...m, { role: 'model', text: answer, provenance }]);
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
            <p className="telemetry">advisor · read-only · changes nothing</p>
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

        {keyState === 'checking' && (
          <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" /> Checking for your Gemini key…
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
                    Ask me about your studio — orders, leads, clients, what's waiting on you, or
                    what a tab does. I read the live console data before every answer and show
                    what I read under it. I can also draft replies and copy — I just can't change
                    anything.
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
