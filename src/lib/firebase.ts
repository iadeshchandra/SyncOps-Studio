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

/** Project id for unauthenticated REST reads of public docs (marketing
 *  routes read platformConfig/public this way — no SDK, no Listen
 *  channel). Undefined in demo mode. */
export const firebaseProjectId: string | undefined = firebaseConfig.projectId;

export interface FirebaseHandles {
  app: FirebaseApp | null;
  db: Firestore | null;
  auth: Auth | null;
}

/**
 * App, Firestore and Auth initialise independently: the public config
 * fetch needs only app+firestore, and dragging the Auth SDK along with
 * it (~100 KB) starved the hero's fonts on slow connections. Each
 * promise is cached, so every SDK still loads exactly once.
 */
let appPromise: Promise<FirebaseApp | null> | null = null;
let dbPromise: Promise<Firestore | null> | null = null;
let authPromise: Promise<Auth | null> | null = null;

function ensureApp(): Promise<FirebaseApp | null> {
  if (isDemoMode) return Promise.resolve(null);
  if (!appPromise) {
    appPromise = import('firebase/app').then(({ initializeApp }) =>
      initializeApp(firebaseConfig),
    );
  }
  return appPromise;
}

export function ensureFirebase(): Promise<FirebaseHandles> {
  return Promise.all([ensureApp(), getDb(), getAuth()]).then(([app, db, auth]) => ({
    app,
    db,
    auth,
  }));
}

export function getDb(): Promise<Firestore | null> {
  if (isDemoMode) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = Promise.all([ensureApp(), import('firebase/firestore')]).then(
      ([app, { getFirestore }]) => (app ? getFirestore(app) : null),
    );
  }
  return dbPromise;
}

export function getAuth(): Promise<Auth | null> {
  if (isDemoMode) return Promise.resolve(null);
  if (!authPromise) {
    authPromise = Promise.all([ensureApp(), import('firebase/auth')]).then(
      ([app, { getAuth: loadAuth }]) => (app ? loadAuth(app) : null),
    );
  }
  return authPromise;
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
