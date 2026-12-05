import type { FirebaseApp } from 'firebase/app';
import type { Firestore } from 'firebase/firestore';
import type { Auth } from 'firebase/auth';

/**
 * Firebase bootstrap — LAZY since Batch 4 of the 2026-11-29 deep audit.
 *
 * The SDK (~600 KB) used to load before first paint because this module
 * initialised it synchronously and every data module imported the
 * singletons. Now the SDK loads on first actual use — a config fetch, a
 * sign-in, an order read — through ensureFirebase(), whose promise is
 * cached so initialisation happens exactly once. Public pages keep the
 * behaviour they always had: paint the built-in defaults first, flip
 * when the live data lands.
 *
 * The studio site runs in two modes:
 *  - LIVE: all VITE_FIREBASE_* env vars are set. Firestore is real.
 *  - DEMO: env vars are absent. Every feature keeps working against
 *    local mock state; the accessors resolve to null and no SDK code
 *    is ever downloaded.
 */
const firebaseConfig = {
  // The Google sign-in prompt shows this domain ("Sign in to ..."), so it
  // MUST be the brand domain users recognise - never the raw project URL.
  // Deliberately NOT read from VITE_FIREBASE_AUTH_DOMAIN: the CI secret
  // still holds <project>.firebaseapp.com, and any value from it would
  // put the project URL back in front of users. The domain is public,
  // not a credential, so pinning it here is safe. It must stay listed in
  // Firebase Console -> Authentication -> Settings -> Authorized domains
  // (verified 2026-12-05: syncopsstudio.web.app is listed, type Custom).
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: 'syncopsstudio.web.app',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isDemoMode: boolean = !firebaseConfig.apiKey || !firebaseConfig.projectId;

export interface FirebaseHandles {
  app: FirebaseApp | null;
  db: Firestore | null;
  auth: Auth | null;
}

const DEMO_HANDLES: FirebaseHandles = { app: null, db: null, auth: null };

let handlesPromise: Promise<FirebaseHandles> | null = null;

export function ensureFirebase(): Promise<FirebaseHandles> {
  if (isDemoMode) return Promise.resolve(DEMO_HANDLES);
  if (!handlesPromise) {
    handlesPromise = (async () => {
      const [{ initializeApp }, { getFirestore }, { getAuth }] = await Promise.all([
        import('firebase/app'),
        import('firebase/firestore'),
        import('firebase/auth'),
      ]);
      const app = initializeApp(firebaseConfig);
      return { app, db: getFirestore(app), auth: getAuth(app) };
    })();
  }
  return handlesPromise;
}

export async function getDb(): Promise<Firestore | null> {
  return (await ensureFirebase()).db;
}

export async function getAuth(): Promise<Auth | null> {
  return (await ensureFirebase()).auth;
}

/** The Firestore SDK namespace, loaded on demand (module-cached by the
 *  runtime, so repeat calls are free after the first). */
export function firestoreSdk(): Promise<typeof import('firebase/firestore')> {
  return import('firebase/firestore');
}

/** The Auth SDK namespace, loaded on demand. */
export function authSdk(): Promise<typeof import('firebase/auth')> {
  return import('firebase/auth');
}
