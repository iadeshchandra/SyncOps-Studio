import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Loader2, LogIn, MessageSquare, Reply, Send, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isOwnerEmail } from '../lib/admin';
import {
  addComment,
  subscribeApproved,
  subscribeMine,
  type NoteComment,
} from '../lib/comments';
import { cx } from '../lib/format';
import { tooFastToBeHuman } from '../lib/leads';

const MAX_BODY = 1000;

/** 'just now' / '5m ago' / '3h ago' / '2d ago', then a plain date. */
function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function CommentRow({
  comment,
  mine,
  replies,
  canReply,
  onReply,
}: {
  comment: NoteComment;
  mine: boolean;
  replies: NoteComment[];
  /** Reply action — top-level approved comments only (one level deep). */
  canReply?: boolean;
  onReply?: (c: NoteComment) => void;
}) {
  return (
    <li>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-200">
          {comment.authorName}
        </span>
        {comment.isOwner && (
          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-emerald-300">
            <BadgeCheck className="h-3 w-3" /> SyncOps Studio
          </span>
        )}
        {mine && comment.status === 'pending' && (
          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-amber-300">
            Awaiting moderation
          </span>
        )}
        <span className="font-mono text-[11px] text-slate-500">
          {relativeTime(comment.createdAt)}
        </span>
      </div>
      {/* Plain text only — React escapes it, links stay inert text. */}
      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-300">
        {comment.body}
      </p>
      {canReply && onReply && comment.status === 'approved' && (
        <button
          type="button"
          onClick={() => onReply(comment)}
          className="-my-1.5 mt-2 inline-flex items-center gap-1.5 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-emerald-300"
        >
          <Reply className="h-3.5 w-3.5" /> Reply
        </button>
      )}
      {replies.length > 0 && (
        <ul className="mt-4 space-y-4 border-l border-slate-800 pl-4 sm:ml-2 sm:pl-5">
          {replies.map((r) => (
            <CommentRow key={r.id} comment={r} mine={false} replies={[]} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Discussion under a field note. Approved comments are public; a
 * signed-in reader's own pending comments appear in place, marked
 * "Awaiting moderation". A failed read shows one honest line and never
 * touches the article around it.
 */
export default function NoteComments({ postId }: { postId: string }) {
  const { user, loading: authLoading } = useAuth();
  const [approved, setApproved] = useState<NoteComment[] | null>(null);
  const [mine, setMine] = useState<NoteComment[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [body, setBody] = useState('');
  // Honeypot + time gate: comments need a signed-in account, so the
  // barrier is already higher — these two layers catch the scripted
  // accounts. No throttle: a reader may legitimately post more than
  // one comment. A caught submit shows the normal posted note and the
  // text is kept, so a (very fast) human loses nothing.
  const [trap, setTrap] = useState('');
  const shownAt = useRef(Date.now());
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState('');
  const [justPosted, setJustPosted] = useState(false);
  /* Reply mode: the one composer serves both — a reply is a comment
   * with parentId set, born 'pending' like every other comment. */
  const [replyTo, setReplyTo] = useState<NoteComment | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setApproved(null);
    setMine([]);
    setLoadFailed(false);
    setJustPosted(false);
    setReplyTo(null);
    return subscribeApproved(postId, setApproved, () => setLoadFailed(true));
  }, [postId]);

  useEffect(() => {
    if (!user) {
      setMine([]);
      return;
    }
    return subscribeMine(postId, user.uid, setMine);
  }, [postId, user]);

  /* Public list = approved, plus my own not-yet-approved comments in
   * chronological place (my approved ones already arrive via the
   * public subscription — dedupe by id). */
  const visible = useMemo(() => {
    if (approved === null) return null;
    const byId = new Map<string, NoteComment>();
    for (const c of approved) byId.set(c.id, c);
    for (const c of mine) {
      if (!byId.has(c.id) && c.status === 'pending') byId.set(c.id, c);
    }
    return [...byId.values()].sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
  }, [approved, mine]);

  const { topLevel, repliesByParent } = useMemo(() => {
    const tops: NoteComment[] = [];
    const replies = new Map<string, NoteComment[]>();
    for (const c of visible ?? []) {
      if (c.parentId) {
        const list = replies.get(c.parentId) ?? [];
        list.push(c);
        replies.set(c.parentId, list);
      } else {
        tops.push(c);
      }
    }
    return { topLevel: tops, repliesByParent: replies };
  }, [visible]);

  const approvedCount = approved?.length ?? 0;

  const startReply = (c: NoteComment) => {
    setReplyTo(c);
    setJustPosted(false);
    setPostError('');
    window.setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      composerRef.current?.focus({ preventScroll: true });
    }, 0);
  };

  const submit = async () => {
    if (!user || posting) return;
    if (trap.trim() || tooFastToBeHuman(shownAt.current)) {
      // Bot: the normal posted appearance, but nothing is saved — and
      // the text is kept, so a (very fast) human loses nothing.
      setJustPosted(true);
      return;
    }
    const text = body.trim();
    if (!text) return;
    setPosting(true);
    setPostError('');
    const created = await addComment({
      postId,
      authorUid: user.uid,
      authorName: user.name || user.email.split('@')[0] || 'Reader',
      body: text,
      parentId: replyTo?.id ?? null,
      authorIsOwner: isOwnerEmail(user.email),
    });
    setPosting(false);
    if (created) {
      setBody('');
      setReplyTo(null);
      setJustPosted(true);
    } else {
      setPostError('Your comment could not be posted — please check your connection and try again.');
    }
  };

  return (
    <section aria-label="Discussion" className="glass rounded-lg p-6 sm:p-8">
      <div className="flex items-center gap-2.5">
        <MessageSquare className="h-5 w-5 text-emerald-400" />
        <h2 className="h-display text-xl">Discussion</h2>
        {approved !== null && !loadFailed && (
          <span className="font-mono text-xs text-slate-500">
            {approvedCount} {approvedCount === 1 ? 'comment' : 'comments'}
          </span>
        )}
      </div>

      {loadFailed ? (
        <p className="mt-5 text-sm text-slate-400">Comments could not load.</p>
      ) : visible === null ? (
        <div className="mt-6 space-y-3" aria-hidden="true">
          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-800/70" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-slate-800/70" />
        </div>
      ) : (
        <>
          {topLevel.length === 0 ? (
            <p className="mt-5 text-sm text-slate-400">
              No comments yet — start the discussion.
            </p>
          ) : (
            <ul className="mt-6 space-y-6">
              {topLevel.map((c) => (
                <CommentRow
                  key={c.id}
                  comment={c}
                  mine={!!user && c.authorUid === user.uid}
                  replies={repliesByParent.get(c.id) ?? []}
                  canReply={!!user}
                  onReply={startReply}
                />
              ))}
            </ul>
          )}

          <div className="mt-8 border-t border-slate-800 pt-6">
            {authLoading ? (
              <div className="h-4 w-48 animate-pulse rounded bg-slate-800/70" />
            ) : user ? (
              <div>
                {/* Honeypot: off-screen, invisible to people and screen readers.
                    A filled trap means a bot — handled in submit, never stored. */}
                <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden">
                  <label htmlFor="note-comment-website">Website</label>
                  <input
                    id="note-comment-website"
                    name="website"
                    type="text"
                    autoComplete="off"
                    tabIndex={-1}
                    value={trap}
                    onChange={(e) => setTrap(e.target.value)}
                  />
                </div>
                {replyTo ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label htmlFor="note-comment-body" className="label-dark">
                      Reply to {replyTo.authorName} — as {user.name}
                    </label>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="-my-1.5 inline-flex items-center gap-1 py-1.5 text-xs font-semibold text-slate-400 transition-colors hover:text-slate-200"
                    >
                      <X className="h-3.5 w-3.5" /> Cancel reply
                    </button>
                  </div>
                ) : (
                  <label htmlFor="note-comment-body" className="label-dark">
                    Comment as {user.name}
                  </label>
                )}
                {replyTo && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-500">
                    Replies are reviewed before they appear — the same quick moderation
                    check as every comment.
                  </p>
                )}
                <textarea
                  id="note-comment-body"
                  ref={composerRef}
                  className="input-dark mt-2 min-h-24 w-full resize-y"
                  value={body}
                  maxLength={MAX_BODY}
                  onChange={(e) => {
                    setBody(e.target.value);
                    if (justPosted) setJustPosted(false);
                  }}
                  placeholder={replyTo ? 'Write your reply…' : 'Ask a question, share what worked for you…'}
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <span
                    className={cx(
                      'font-mono text-[11px]',
                      body.length >= MAX_BODY ? 'text-amber-300' : 'text-slate-500',
                    )}
                  >
                    {body.length}/{MAX_BODY}
                  </span>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void submit()}
                    disabled={posting || !body.trim()}
                  >
                    {posting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {replyTo ? 'Post reply' : 'Post comment'}
                  </button>
                </div>
                {justPosted && (
                  <p className="mt-3 text-sm text-emerald-300">
                    Posted — comments appear after a quick moderation check.
                  </p>
                )}
                {postError && <p className="mt-3 text-sm text-rose-400">{postError}</p>}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-400">
                  Join the discussion — sign in or create a free account to comment.
                </p>
                <Link
                  to="/login"
                  state={{ from: `/notes/${postId}` }}
                  className="btn-ghost shrink-0"
                >
                  <LogIn className="h-4 w-4" /> Sign in to comment
                </Link>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
