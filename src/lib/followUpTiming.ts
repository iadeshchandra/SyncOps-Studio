/**
 * Follow-up timing for the Proactive Brief's lead watchers — owner-
 * editable from the console (Platform tab → Follow-up timing), stored in
 * the same owner-only document the brief already keeps its state in
 * (platformConfig/assistantState), so no new collection and no rules
 * change. The brief reads it on every run: a saved value takes effect
 * on the next brief, with no deploy.
 *
 * The defaults ARE the values the brief shipped with (1 / 3 / 5 days):
 * with nothing saved, behaviour is exactly what it was before this
 * setting existed. A malformed saved value falls back per-field to its
 * default — a bad config can never break or silence the brief.
 *
 * Quote leads are NOT governed here: they asked for a reply, so the
 * brief answers them at any age. That exemption is a law in brief.ts,
 * not a timing value, and this config cannot change it.
 */
import { firestoreSdk, getDb, isDemoMode } from './firebase';
import { logAudit } from './admin';

export interface FollowUpTiming {
  /** Days an unanswered passive lead waits before the brief drafts the
   *  first follow-up (the cover note for auditor leads). 0 = same day. */
  firstTouchDays: number;
  /** Quiet days after the hand report is sent before Nudge A. */
  nudgeADays: number;
  /** Quiet days after the first follow-up before Nudge B (the last). */
  nudgeBDays: number;
}

/** The brief's original hardcoded delays — the behaviour when the
 *  owner has never saved a timing setting. */
export const FOLLOW_UP_TIMING_DEFAULTS: FollowUpTiming = {
  firstTouchDays: 1,
  nudgeADays: 3,
  nudgeBDays: 5,
};

/** Owner-settable ranges — the console enforces the same bounds, and
 *  the sanitizer falls back to the default for anything outside them. */
export const FOLLOW_UP_TIMING_LIMITS = {
  firstTouchDays: { min: 0, max: 14 },
  nudgeADays: { min: 1, max: 30 },
  nudgeBDays: { min: 1, max: 30 },
} as const;

const STATE_DOC = 'assistantState';
const LOCAL_STATE_KEY = 'syncops_assistant_state';

function cleanField(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = Math.round(value);
  return rounded >= min && rounded <= max ? rounded : fallback;
}

/** Read a raw saved value into a safe timing: every field validated
 *  independently, anything absent/malformed/out-of-range becomes its
 *  shipped default. Never throws. */
export function sanitizeFollowUpTiming(raw: unknown): FollowUpTiming {
  const r = (raw ?? {}) as Partial<Record<keyof FollowUpTiming, unknown>>;
  return {
    firstTouchDays: cleanField(
      r.firstTouchDays,
      FOLLOW_UP_TIMING_DEFAULTS.firstTouchDays,
      FOLLOW_UP_TIMING_LIMITS.firstTouchDays.min,
      FOLLOW_UP_TIMING_LIMITS.firstTouchDays.max,
    ),
    nudgeADays: cleanField(
      r.nudgeADays,
      FOLLOW_UP_TIMING_DEFAULTS.nudgeADays,
      FOLLOW_UP_TIMING_LIMITS.nudgeADays.min,
      FOLLOW_UP_TIMING_LIMITS.nudgeADays.max,
    ),
    nudgeBDays: cleanField(
      r.nudgeBDays,
      FOLLOW_UP_TIMING_DEFAULTS.nudgeBDays,
      FOLLOW_UP_TIMING_LIMITS.nudgeBDays.min,
      FOLLOW_UP_TIMING_LIMITS.nudgeBDays.max,
    ),
  };
}

/** The effective timing: the owner's saved values where valid, the
 *  shipped defaults everywhere else. Mirrors loadBriefState's storage
 *  (Firestore assistantState doc live, localStorage in demo mode). */
export async function loadFollowUpTiming(): Promise<FollowUpTiming> {
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, getDoc } = await firestoreSdk();
      const snap = await getDoc(doc(liveDb, 'platformConfig', STATE_DOC));
      if (!snap.exists()) return { ...FOLLOW_UP_TIMING_DEFAULTS };
      return sanitizeFollowUpTiming((snap.data() as { followUpTiming?: unknown }).followUpTiming);
    }
  } catch {
    /* fall through to local */
  }
  try {
    const state = JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) ?? '{}') as {
      followUpTiming?: unknown;
    };
    return sanitizeFollowUpTiming(state.followUpTiming);
  } catch {
    return { ...FOLLOW_UP_TIMING_DEFAULTS };
  }
}

/** Persist the owner's timing through the same merge-write the brief
 *  state uses. Sanitized first, so the stored value is always in
 *  range; the brief picks it up on its next run. */
export async function saveFollowUpTiming(timing: FollowUpTiming): Promise<void> {
  const clean = sanitizeFollowUpTiming(timing);
  try {
    const liveDb = await getDb();
    if (!isDemoMode && liveDb) {
      const { doc, setDoc } = await firestoreSdk();
      await setDoc(
        doc(liveDb, 'platformConfig', STATE_DOC),
        { followUpTiming: clean, updatedAt: Date.now() },
        { merge: true },
      );
      await logAudit(
        'settings.followUpTiming',
        `first=${clean.firstTouchDays}d nudgeA=${clean.nudgeADays}d nudgeB=${clean.nudgeBDays}d`,
      );
      return;
    }
  } catch {
    /* fall through to local */
  }
  try {
    const state = JSON.parse(localStorage.getItem(LOCAL_STATE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify({ ...state, followUpTiming: clean }));
  } catch {
    /* storage unavailable — the setting just won't persist in demo mode */
  }
  await logAudit(
    'settings.followUpTiming',
    `first=${clean.firstTouchDays}d nudgeA=${clean.nudgeADays}d nudgeB=${clean.nudgeBDays}d`,
  );
}
