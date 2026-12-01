import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  OctagonAlert,
  Send,
  Sparkles,
  ThumbsDown,
  Trash2,
} from 'lucide-react';
import { cx } from '../../lib/format';
import { useAuth } from '../../lib/auth';
import { useAllArticles } from '../../lib/articles';
import { complete, hasAnyProvider, loadAiConfig } from '../../lib/aiRouter';
import {
  deleteComment,
  postOwnerReply,
  saveAiScreen,
  setStatus,
  subscribeQueue,
  type CommentClass,
  type CommentStatus,
  type NoteComment,
} from '../../lib/comments';

type Filter = CommentStatus | 'all';
const FILTERS: [Filter, string][] = [
  ['pending', 'Pending'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['spam', 'Spam'],
  ['all', 'All'],
];

const STATUS_CHIP: Record<CommentStatus, string> = {
  pending: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  approved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  rejected: 'border-slate-600/60 bg-slate-800/60 text-slate-400',
  spam: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

const CLASS_CHIP: Record<CommentClass, string> = {
  spam: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  question: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  feedback: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  lead: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};

const fmtWhen = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

interface ScreenResult {
  cls: CommentClass;
  reason: string;
  /** Router provenance of the answering provider. */
  by?: string;
}

const CLASSES: CommentClass[] = ['spam', 'question', 'feedback', 'lead'];

/** Parse the screening model's strict three-line answer. Throws with a
 *  plain message when the answer is not in the agreed shape — the row
 *  shows it and nothing is saved. */
function parseScreen(raw: string): { result: ScreenResult; draft: string | null } {
  const grab = (label: string) => {
    const m = raw.match(new RegExp(`^${label}:\\s*(.+)$`, 'mi'));
    return m ? m[1].trim() : '';
  };
  const cls = grab('CLASS').toLowerCase() as CommentClass;
  if (!CLASSES.includes(cls)) {
    throw new Error('The AI answer did not include a usable classification — nothing was saved.');
  }
  const reason = grab('REASON');
  const replyRaw = grab('REPLY');
  const draft =
    (cls === 'question' || cls === 'feedback') && replyRaw && replyRaw.toUpperCase() !== 'NONE'
      ? replyRaw
      : null;
  return { result: { cls, reason }, draft };
}

/**
 * Field Notes → Comments: the moderation queue. Pending first; every
 * public word passes through here. "Screen with AI" classifies a
 * pending comment and drafts the studio's reply — the owner still
 * approves, edits and posts everything by hand.
 */
export default function CommentsQueue() {
  const { user } = useAuth();
  const { articles } = useAllArticles();
  const [comments, setComments] = useState<NoteComment[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('pending');
  /* Tri-state AI availability through the router (lib/aiRouter):
   * undefined = checking, null = no provider key, true = ready. */
  const [aiKey, setAiKey] = useState<boolean | null | undefined>(undefined);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [screeningId, setScreeningId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [screenNotes, setScreenNotes] = useState<Record<string, ScreenResult>>({});
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  useEffect(() => subscribeQueue(setComments, () => setLoadFailed(true)), []);

  useEffect(() => {
    let cancelled = false;
    loadAiConfig()
      .then((cfg) => {
        if (!cancelled) setAiKey(hasAnyProvider(cfg) ? true : null);
      })
      .catch(() => {
        if (!cancelled) setAiKey(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of articles) map.set(a.id, a.title);
    return map;
  }, [articles]);

  const counts = useMemo(() => {
    const map: Record<Filter, number> = {
      pending: 0,
      approved: 0,
      rejected: 0,
      spam: 0,
      all: comments?.length ?? 0,
    };
    for (const c of comments ?? []) map[c.status] += 1;
    return map;
  }, [comments]);

  const visible = useMemo(
    () => (comments ?? []).filter((c) => filter === 'all' || c.status === filter),
    [comments, filter],
  );

  const setError = (id: string, text: string) =>
    setRowError((prev) => ({ ...prev, [id]: text }));
  const clearError = (id: string) =>
    setRowError((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const moderate = async (c: NoteComment, status: CommentStatus) => {
    if (busyId) return;
    setBusyId(c.id);
    clearError(c.id);
    try {
      await setStatus(c.id, status);
    } catch (err) {
      setError(c.id, err instanceof Error ? err.message : 'That change could not be saved.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (c: NoteComment) => {
    if (busyId) return;
    setBusyId(c.id);
    clearError(c.id);
    try {
      await deleteComment(c.id);
      setArmedDeleteId(null);
    } catch (err) {
      setError(c.id, err instanceof Error ? err.message : 'The comment could not be deleted.');
    } finally {
      setBusyId(null);
    }
  };

  const screen = async (c: NoteComment) => {
    if (!aiKey || screeningId) return;
    setScreeningId(c.id);
    clearError(c.id);
    try {
      const title = titleById.get(c.postId) ?? c.postId;
      const res = await complete('screening', [
          `A reader commented on the SyncOps Studio field note titled "${title}".`,
          '',
          `COMMENT by ${c.authorName}:`,
          c.body,
          '',
          'Classify the comment as exactly one of: spam, question, feedback, lead.',
          '- spam: junk, link-selling, gibberish, abuse — anything not genuinely engaging with the note.',
          '- question: asks something the studio could answer.',
          "- feedback: an opinion, experience or correction about the note's topic.",
          "- lead: signals the writer's own business has a tracking or measurement problem the studio's services could solve.",
          '',
          'Then give a one-line reason for the classification.',
          'Then, ONLY when the class is question or feedback, draft a reply in the studio voice: short (1–3 sentences), warm, expert. Never invent prices, timelines, results or promises. If the question needs a fact you do not have, warmly acknowledge it and say the studio will check and follow up here.',
          '',
          'Answer in EXACTLY this format, nothing else:',
          'CLASS: <spam|question|feedback|lead>',
          'REASON: <one line>',
          'REPLY: <the draft reply, or NONE>',
        ].join('\n'));
      const { result, draft } = parseScreen(res.text);
      await saveAiScreen(c.id, result.cls, draft);
      setScreenNotes((prev) => ({
        ...prev,
        [c.id]: { ...result, by: res.label },
      }));
      if (draft) {
        setReplyDrafts((prev) => ({ ...prev, [c.id]: draft }));
      }
    } catch (err) {
      // The provider's own words, verbatim — and nothing was saved.
      setError(c.id, err instanceof Error ? err.message : 'Screening failed — nothing was saved.');
    } finally {
      setScreeningId(null);
    }
  };

  const postReply = async (c: NoteComment) => {
    if (!user || busyId) return;
    const text = (replyDrafts[c.id] ?? c.aiDraft ?? '').trim();
    if (!text) {
      setError(c.id, 'Write a reply first (or screen the comment to draft one).');
      return;
    }
    setBusyId(c.id);
    clearError(c.id);
    try {
      await postOwnerReply({
        postId: c.postId,
        authorUid: user.uid,
        authorName: user.name || 'SyncOps Studio',
        body: text,
        parentId: c.id,
      });
      setReplyDrafts((prev) => ({ ...prev, [c.id]: '' }));
    } catch (err) {
      setError(c.id, err instanceof Error ? err.message : 'The reply could not be posted.');
    } finally {
      setBusyId(null);
    }
  };

  if (loadFailed) {
    return (
      <div className="glass rounded-lg p-6 text-sm text-rose-300">
        The comments queue could not load. Check the connection and reopen this view.
      </div>
    );
  }
  if (comments === null) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading comments…</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Comment status">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            className={cx(
              'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
              filter === value
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700/80 text-slate-400 hover:text-slate-200',
            )}
          >
            {label}
            <span className="ml-1.5 font-mono text-[10px] text-slate-500">
              {counts[value]}
            </span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="glass rounded-lg p-8 text-center text-sm text-slate-400">
          {filter === 'pending'
            ? 'The queue is clear — no comments waiting for moderation.'
            : `No ${filter === 'all' ? '' : `${filter} `}comments yet.`}
        </div>
      ) : (
        <ul className="space-y-4">
          {visible.map((c) => {
            const title = titleById.get(c.postId) ?? c.postId;
            const note = screenNotes[c.id];
            const replyValue = replyDrafts[c.id] ?? c.aiDraft ?? '';
            const canReply = c.status === 'pending' || c.status === 'approved';
            return (
              <li key={c.id} className="glass rounded-lg p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cx(
                      'rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em]',
                      STATUS_CHIP[c.status],
                    )}
                  >
                    {c.status}
                  </span>
                  {c.aiClass && (
                    <span
                      className={cx(
                        'rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em]',
                        CLASS_CHIP[c.aiClass],
                      )}
                    >
                      AI: {c.aiClass}
                    </span>
                  )}
                  {c.isOwner && (
                    <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-emerald-300">
                      Studio reply
                    </span>
                  )}
                  {c.parentId && (
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-slate-500">
                      Reply
                    </span>
                  )}
                  <span className="text-sm font-semibold text-slate-200">{c.authorName}</span>
                  <span className="font-mono text-[11px] text-slate-500">{fmtWhen(c.createdAt)}</span>
                  <a
                    href={`/notes/${c.postId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-cyan-300 transition-colors hover:text-cyan-200"
                  >
                    {title}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">
                  {c.body}
                </p>

                {(note || (c.aiClass && c.aiDraft)) && (
                  <div className="mt-3 rounded-md border border-slate-800 bg-slate-950/60 p-3 text-xs leading-relaxed text-slate-400">
                    <span className="telemetry text-cyan-400">AI SCREEN</span>
                    {note ? (
                      <p className="mt-1.5">
                        Classified <span className="text-slate-200">{note.cls}</span>
                        {note.reason ? <> — {note.reason}</> : null}
                        {note.by ? <> · by {note.by}</> : null}
                      </p>
                    ) : (
                      <p className="mt-1.5">
                        Classified <span className="text-slate-200">{c.aiClass}</span> in an
                        earlier screening.
                      </p>
                    )}
                    {c.aiDraft && <p className="mt-1 text-slate-300">Draft reply: “{c.aiDraft}”</p>}
                  </div>
                )}

                {rowError[c.id] && (
                  <p className="mt-3 text-sm text-rose-400">{rowError[c.id]}</p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {c.status !== 'approved' && (
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs !text-emerald-300"
                      onClick={() => void moderate(c, 'approved')}
                      disabled={busyId === c.id}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                  )}
                  {c.status !== 'rejected' && (
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      onClick={() => void moderate(c, 'rejected')}
                      disabled={busyId === c.id}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Reject
                    </button>
                  )}
                  {c.status !== 'spam' && (
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs !text-rose-300/90"
                      onClick={() => void moderate(c, 'spam')}
                      disabled={busyId === c.id}
                    >
                      <OctagonAlert className="h-3.5 w-3.5" /> Spam
                    </button>
                  )}
                  {c.status === 'pending' && (
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs !text-cyan-300"
                      onClick={() => void screen(c)}
                      disabled={screeningId === c.id || aiKey === undefined || !aiKey}
                      title={
                        aiKey === null
                          ? 'Add an AI provider key in the API Keys tab to enable AI screening'
                          : undefined
                      }
                    >
                      {screeningId === c.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Screen with AI
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost ml-auto !px-3 !py-1.5 text-xs !text-rose-400/90 hover:!text-rose-300"
                    onClick={() =>
                      armedDeleteId === c.id ? void remove(c) : setArmedDeleteId(c.id)
                    }
                    disabled={busyId === c.id}
                  >
                    {busyId === c.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    {armedDeleteId === c.id ? 'Confirm delete?' : 'Delete'}
                  </button>
                </div>

                {aiKey === null && c.status === 'pending' && (
                  <p className="mt-2 text-xs text-slate-500">
                    AI screening needs an AI provider key — add one in the API Keys tab.
                  </p>
                )}

                {canReply && !c.parentId && (
                  <div className="mt-4 border-t border-slate-800 pt-4">
                    <label htmlFor={`reply-${c.id}`} className="label-dark">
                      Reply as SyncOps Studio
                    </label>
                    <textarea
                      id={`reply-${c.id}`}
                      className="input-dark mt-2 min-h-16 w-full resize-y"
                      value={replyValue}
                      maxLength={1000}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder="Write the studio's reply — it appears publicly under this comment…"
                    />
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        className="btn-primary !px-3 !py-1.5 text-xs"
                        onClick={() => void postReply(c)}
                        disabled={busyId === c.id || !replyValue.trim()}
                      >
                        {busyId === c.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Post reply
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
