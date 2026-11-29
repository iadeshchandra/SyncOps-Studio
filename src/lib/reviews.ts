import { firestoreSdk, getDb, isDemoMode } from './firebase';

export interface Review {
  /** The review's id IS the order id — one review per order. */
  id: string;
  orderId: string;
  clientName: string;
  rating: number;
  text: string;
  createdAt: number;
  published: boolean;
}

function mapReview(id: string, d: Record<string, unknown>): Review {
  return {
    id,
    orderId: String(d.orderId ?? id),
    clientName: String(d.clientName ?? ''),
    rating: Number(d.rating ?? 0),
    text: String(d.text ?? ''),
    createdAt: Number(d.createdAt ?? Date.now()),
    published: d.published === true,
  };
}

const LS_KEY = 'syncops_reviews';

function readLocal(): Review[] {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') as Review[];
  } catch {
    return [];
  }
}

function writeLocal(list: Review[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

/** Client leaves the completion review for their order. */
export async function submitReview(
  orderId: string,
  clientName: string,
  rating: number,
  text: string,
): Promise<void> {
  const clean = text.trim();
  if (rating < 1 || rating > 5) throw new Error('Please choose a star rating.');
  if (clean.length < 4) throw new Error('Please add a few words about the work.');
  const review: Review = {
    id: orderId,
    orderId,
    clientName,
    rating,
    text: clean,
    createdAt: Date.now(),
    published: false,
  };
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, setDoc } = await firestoreSdk();
    await setDoc(doc(liveDb, 'reviews', orderId), {
      orderId,
      clientName,
      rating,
      text: clean,
      createdAt: review.createdAt,
      published: false,
    });
    return;
  }
  const list = readLocal().filter((r) => r.id !== orderId);
  list.push(review);
  writeLocal(list);
}

export async function getReview(orderId: string): Promise<Review | null> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, getDoc } = await firestoreSdk();
    const snap = await getDoc(doc(liveDb, 'reviews', orderId));
    return snap.exists() ? mapReview(snap.id, snap.data()) : null;
  }
  return readLocal().find((r) => r.id === orderId) ?? null;
}

/** Owner: every review, newest first (console moderation). */
export async function listReviews(): Promise<Review[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs } = await firestoreSdk();
    const snap = await getDocs(collection(liveDb, 'reviews'));
    return snap.docs
      .map((d) => mapReview(d.id, d.data()))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  return [...readLocal()].sort((a, b) => b.createdAt - a.createdAt);
}

/** Public: published reviews only — the site's proof wall. */
export async function listPublishedReviews(): Promise<Review[]> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { collection, getDocs, query, where } = await firestoreSdk();
    // Query for published only (A6/C-08/E-X1): Firestore rules are not
    // filters — one unpublished review denied the whole unfiltered query,
    // so the public proof wall silently rendered nothing.
    const q = query(collection(liveDb, 'reviews'), where('published', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapReview(d.id, d.data()))
      .sort((a, b) => b.createdAt - a.createdAt);
  }
  return readLocal().filter((r) => r.published);
}

export async function setReviewPublished(id: string, published: boolean): Promise<void> {
  const liveDb = await getDb();
  if (!isDemoMode && liveDb) {
    const { doc, updateDoc } = await firestoreSdk();
    await updateDoc(doc(liveDb, 'reviews', id), { published });
    return;
  }
  writeLocal(readLocal().map((r) => (r.id === id ? { ...r, published } : r)));
}
