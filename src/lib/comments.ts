import type { QueryConstraint } from 'firebase/firestore';
import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';

/**
 * Field-note comments — one top-level `comments` doc per comment, replies
 * linked by parentId (one level deep). A comment is born 'pending' and
 * invisible to the public; the owner approves it from the console
 * moderation queue (Field Notes → Comments), at which point the public
 * subscription picks it up. The aiClass/aiDraft fields carry the AI
 * screening result and the drafted studio reply — owner-written only
 * (rules-enforced), always null at birth.
 *
 * Error style mirrors leads.ts: the public capture path never throws
 * (it reports failure as null so the article page can degrade honestly),
 * while owner mutations let errors surface to the console caller.
 */

export type CommentStatus = 'pending' | 'approved' | 'rejected' | 'spam';
export type CommentClass = 'spam' | 'question' | 'feedback' | 'lead';

export interface NoteComment {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  status: CommentStatus;
  parentId: string | null;
  isOwner: boolean;
  aiClass: CommentClass | null;
  aiDraft: string | null;
  /** ms epoch (converted from the server timestamp on read). */
  createdAt: number;
}

const COLLECTION = 'comments';
const LOCAL_KEY = 'syncops_comments';

const STATUSES: CommentStatus[] = ['pending', 'approved', 'rejected', 'spam'];
const CLASSES: CommentClass[] = ['spam', 'question', 'feedback', 'lead'];

function toMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const maybe = value as { toMillis?: () => number } | null;
  if (maybe && typeof maybe.toMillis === 'function') {
    try {
      return maybe.toMillis();
    } catch {
      /* fall through to now */
    }
  }
  // A just-written serverTimestamp reads back null until the server
  // acknowledges it — "now" is the honest local estimate for that doc.
  return Date.now();
}

function mapComment(id: string, d: Record<string, unknown>): NoteComment {
  return {
    id,
    postId: String(d.postId ?? ''),
    authorUid: String(d.authorUid ?? ''),
    authorName: String(d.authorName ?? ''),
    body: String(d.body ?? ''),
    status: STATUSES.includes(d.status as CommentStatus)
      ? (d.status as CommentStatus)
      : 'pending',
    parentId:
      typeof d.parentId === 'string' && d.parentId ? d.parentId : null,
    isOwner: d.isOwner === true,
    aiClass: CLASSES.includes(d.aiClass as CommentClass)
      ? (d.aiClass as CommentClass)
      : null,
    aiDraft: typeof d.aiDraft === 'string' && d.aiDraft ? d.aiDraft : null,
    createdAt: toMs(d.createdAt),
  };
}

/* ------------------------- demo-mode local store ------------------------ */

function readLocal(): NoteComment[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as NoteComment[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(list: NoteComment[]): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — comments stay in memory only */
  }
}

/** Demo-mode subscription: emit now, then poll the local store like
 *  portal.subscribeMessages does (2s, JSON-compare). */
function subscribeLocal(
  filter: (c: NoteComment) => boolean,
  sort: (a: NoteComment, b: NoteComment) => number,
  cb: (comments: NoteComment[]) => void,
): () => void {
  const emit = () => readLocal().filter(filter).sort(sort);
  let last = emit();
  cb(last);
  const timer = setInterval(() => {
    const next = emit();
    if (JSON.stringify(next) !== JSON.stringify(last)) {
      last = next;
      cb(next);
    }
  }, 2000);
  return () => clearInterval(timer);
}

/* ----------------------------- subscriptions ---------------------------- */

const byOldest = (a: NoteComment, b: NoteComment) =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);
const byNewest = (a: NoteComment, b: NoteComment) =>
  b.createdAt - a.createdAt || b.id.localeCompare(a.id);

type Sdk = Awaited<ReturnType<typeof firestoreSdk>>;
type ConstraintBuilder = (sdk: Sdk) => QueryConstraint[];

/** Shared live-subscription plumbing: build the query, sort client-side
 *  (so no composite index is ever required), and route failures to
 *  onError instead of ever rendering them as an empty list. */
function subscribeLive(
  build: ConstraintBuilder,
  sort: (a: NoteComment, b: NoteComment) => number,
  cb: (comments: NoteComment[]) => void,
  onError?: () => void,
): () => void {
  let unsub: (() => void) | undefined;
  let cancelled = false;
  (async () => {
    try {
      const liveDb = await getDb();
      if (!liveDb || cancelled) return;
      const sdk = await firestoreSdk();
      const { collection, onSnapshot, query } = sdk;
      const q = query(collection(liveDb, COLLECTION), ...build(sdk));
      if (cancelled) return;
      unsub = onSnapshot(
        q,
        (snap) => cb(snap.docs.map((s) => mapComment(s.id, s.data())).sort(sort)),
        (err) => {
          console.error('Comment subscription failed', err);
          onError?.();
        },
      );
    } catch (err) {
      console.error('Comment subscription failed', err);
      onError?.();
    }
  })();
  return () => {
    cancelled = true;
    unsub?.();
  };
}

/** Public list for one note: approved comments only, oldest first. */
export function subscribeApproved(
  postId: string,
  cb: (comments: NoteComment[]) => void,
  onError?: () => void,
): () => void {
  if (isDemoMode) {
    return subscribeLocal(
      (c) => c.postId === postId && c.status === 'approved',
      byOldest,
      cb,
    );
  }
  return subscribeLive(
    (sdk) => [sdk.where('postId', '==', postId), sdk.where('status', '==', 'approved')],
    byOldest,
    cb,
    onError,
  );
}

/** The signed-in reader's own comments on one note, any status — the
 *  public page marks the pending ones "Awaiting moderation". */
export function subscribeMine(
  postId: string,
  uid: string,
  cb: (comments: NoteComment[]) => void,
  onError?: () => void,
): () => void {
  if (isDemoMode) {
    return subscribeLocal(
      (c) => c.postId === postId && c.authorUid === uid,
      byOldest,
      cb,
    );
  }
  return subscribeLive(
    (sdk) => [sdk.where('postId', '==', postId), sdk.where('authorUid', '==', uid)],
    byOldest,
    cb,
    onError,
  );
}

/** Owner moderation queue: every comment, every status, newest first. */
export function subscribeQueue(
  cb: (comments: NoteComment[]) => void,
  onError?: () => void,
): () => void {
  if (isDemoMode) {
    return subscribeLocal(() => true, byNewest, cb);
  }
  return subscribeLive(() => [], byNewest, cb, onError);
}

/* ------------------------------- mutations ------------------------------ */

export interface NewCommentInput {
  postId: string;
  authorUid: string;
  authorName: string;
  body: string;
  parentId?: string | null;
  /** True when the signed-in author is the studio owner (client-side
   *  isOwnerEmail). The rules verify this against the real owner check:
   *  a comment's isOwner flag must equal the writer's actual status, so
   *  the public composer must declare it honestly or the owner's own
   *  comments are denied (proven live 2026-12-02: owner posts failed
   *  12/12 while the shape was hardcoded false). */
  authorIsOwner?: boolean;
}

/** Post a reader comment (born 'pending'). Never throws — resolves the
 *  created comment, or null when it could not be persisted, so the
 *  caller can say so honestly instead of showing a false thanks. */
export async function addComment(input: NewCommentInput): Promise<NoteComment | null> {
  const body = input.body.trim();
  const authorName = input.authorName.trim().slice(0, 80);
  if (!body || body.length > 1000 || !authorName || !input.postId || !input.authorUid) {
    return null;
  }
  const base = {
    postId: input.postId,
    authorUid: input.authorUid,
    authorName,
    body,
    parentId: input.parentId ?? null,
  };
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { addDoc, collection, serverTimestamp } = await firestoreSdk();
      const ref = await addDoc(collection(liveDb, COLLECTION), {
        ...base,
        status: 'pending',
        isOwner: input.authorIsOwner === true,
        aiClass: null,
        aiDraft: null,
        createdAt: serverTimestamp(),
      });
      return { ...base, id: ref.id, status: 'pending', isOwner: input.authorIsOwner === true, aiClass: null, aiDraft: null, createdAt: Date.now() };
    }
    const created: NoteComment = {
      ...base,
      id: `cmt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending',
      isOwner: input.authorIsOwner === true,
      aiClass: null,
      aiDraft: null,
      createdAt: Date.now(),
    };
    writeLocal([created, ...readLocal()]);
    return created;
  } catch {
    return null;
  }
}

/** Post the studio's reply under a comment (console path): created
 *  directly 'approved' with isOwner true — the rules reserve exactly
 *  this shape for the owner. Throws on failure so the console can show
 *  the error instead of pretending the reply landed. */
export async function postOwnerReply(input: NewCommentInput): Promise<NoteComment> {
  const body = input.body.trim();
  if (!body || body.length > 1000) throw new Error('Reply cannot be empty or over 1000 characters.');
  if (!input.parentId) throw new Error('A reply needs a parent comment.');
  const authorName = (input.authorName.trim() || 'SyncOps Studio').slice(0, 80);
  const base = {
    postId: input.postId,
    authorUid: input.authorUid,
    authorName,
    body,
    parentId: input.parentId,
  };
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { addDoc, collection, serverTimestamp } = await firestoreSdk();
    const ref = await addDoc(collection(liveDb, COLLECTION), {
      ...base,
      status: 'approved',
      isOwner: true,
      aiClass: null,
      aiDraft: null,
      createdAt: serverTimestamp(),
    });
    await logAudit('comments.reply', `${input.postId} · under ${input.parentId}`);
    return { ...base, id: ref.id, status: 'approved', isOwner: true, aiClass: null, aiDraft: null, createdAt: Date.now() };
  }
  const created: NoteComment = {
    ...base,
    id: `cmt_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    status: 'approved',
    isOwner: true,
    aiClass: null,
    aiDraft: null,
    createdAt: Date.now(),
  };
  writeLocal([created, ...readLocal()]);
  await logAudit('comments.reply', `${input.postId} · under ${input.parentId}`);
  return created;
}

/** Moderation transition (owner-only in live mode, rules-enforced). */
export async function setStatus(commentId: string, status: CommentStatus): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, COLLECTION, commentId), { status });
  } else {
    writeLocal(readLocal().map((c) => (c.id === commentId ? { ...c, status } : c)));
  }
  await logAudit('comments.status', `${commentId} → ${status}`);
}

/** Save the AI screening result (class + drafted reply) on a comment. */
export async function saveAiScreen(
  commentId: string,
  aiClass: CommentClass,
  aiDraft: string | null,
): Promise<void> {
  const draft = aiDraft && aiDraft.trim() ? aiDraft.trim().slice(0, 2000) : null;
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, COLLECTION, commentId), { aiClass, aiDraft: draft });
  } else {
    writeLocal(
      readLocal().map((c) => (c.id === commentId ? { ...c, aiClass, aiDraft: draft } : c)),
    );
  }
  await logAudit('comments.screen', `${commentId} → ${aiClass}`);
}

/** Delete a comment outright (owner-only in live mode, rules-enforced). */
export async function deleteComment(commentId: string): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { deleteDoc, doc } = await firestoreSdk();
    await deleteDoc(doc(liveDb, COLLECTION, commentId));
  } else {
    writeLocal(readLocal().filter((c) => c.id !== commentId));
  }
  await logAudit('comments.delete', commentId);
}
