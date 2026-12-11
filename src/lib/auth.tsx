import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { OAuthCredential, User } from 'firebase/auth';
import { authSdk, getAuth, isDemoMode } from './firebase';
import { sendSignupWelcome } from './welcome';
import { waitForPaintWindow } from './siteConfig';
import type { FirebaseError } from 'firebase/app';

export interface DemoUser {
  uid: string;
  name: string;
  email: string;
  /** Mirrors Firebase's email_verified — the rules require it for order access. */
  emailVerified: boolean;
  /** Sign-in provider ids on the account ('password', 'google.com', …). */
  providers: string[];
}

interface AuthContextValue {
  user: DemoUser | null;
  loading: boolean;
  signInDemo(): void;
  signInEmail(email: string, password: string): Promise<void>;
  signUpEmail(name: string, email: string, password: string): Promise<void>;
  signInGoogle(): Promise<void>;
  connectGoogle(): Promise<void>;
  changeEmail(newEmail: string): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  deleteAuthUser(currentPassword: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  signOut(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const STORAGE_KEY = 'syncops_user';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toDemoUser(u: User): DemoUser {
  return {
    uid: u.uid,
    name: u.displayName ?? u.email?.split('@')[0] ?? 'Client',
    email: u.email ?? '',
    emailVerified: u.emailVerified,
    providers: u.providerData.map((p) => p.providerId),
  };
}

/**
 * A Google credential that collided with an existing password account
 * (one email = one account). Kept in memory only; after the client signs
 * in with their password we link it, so both doors open the same account.
 */
let pendingGoogleCredential: OAuthCredential | null = null;

function readStoredUser(): DemoUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DemoUser) : null;
  } catch {
    return null;
  }
}

function writeStoredUser(u: DemoUser | null): void {
  try {
    if (u) localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable — session-only auth */
  }
}

function firebaseErrorMessage(err: unknown, fallback: string): string {
  const code = (err as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in.';
    case 'auth/weak-password':
      return 'Password must be at least 12 characters.';
    case 'auth/credential-already-in-use':
      return 'That Google account is already linked to a different account.';
    case 'auth/requires-recent-login':
      return 'For security, please sign out, sign in again, and retry.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a little and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was cancelled.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    default:
      return fallback;
  }
}

/* Routes that need auth state to render at all: the SDK initialises
 * immediately there. Everywhere else (public marketing) the first
 * getAuth() waits for the paint window — the firebase chunk is
 * ~211KB gzip and pulling it during first paint starved the hero
 * font swap (mobile-LCP batch). Signed-in header state may appear a
 * beat later on marketing pages; sign-in itself is unaffected
 * because every sign-in entry point lives on an immediate route and
 * each auth action calls getAuth() directly. */
const AUTH_IMMEDIATE = (path: string) =>
  path === '/login' || path.startsWith('/client') || path.startsWith('/ekanto') || path.startsWith('/auth');

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<DemoUser | null>(null);
  const [loading, setLoading] = useState(true);
  const { pathname } = useLocation();
  const startedRef = useRef(false);
  const unsubRef = useRef<(() => void) | undefined>(undefined);
  const cancelledRef = useRef(false);

  useEffect(() => () => {
    cancelledRef.current = true;
    unsubRef.current?.();
  }, []);

  useEffect(() => {
    if (startedRef.current) return;
    if (isDemoMode) {
      startedRef.current = true;
      setUser(readStoredUser());
      setLoading(false);
      return;
    }
    // Lazy Firebase (Batch 4): the subscription starts once the SDK has
    // loaded on first use; a redirect sign-in's session is delivered by
    // the first callback exactly as before. On marketing routes the
    // start is idle-gated (above); navigating into an auth route
    // before the gate passes starts it immediately (this effect
    // re-runs on pathname, and startedRef makes the start once-only).
    if (!AUTH_IMMEDIATE(pathname)) {
      let live = true;
      void waitForPaintWindow().then(() => {
        if (live && !startedRef.current && !AUTH_IMMEDIATE(window.location.pathname)) {
          startAuth();
        }
      });
      return () => { live = false; };
    }
    startAuth();

    function startAuth() {
      if (startedRef.current) return;
      startedRef.current = true;
      const cancelled = () => cancelledRef.current;
      (async () => {
      const liveAuth = await getAuth();
      if (!liveAuth) {
        if (!cancelled()) {
          setUser(readStoredUser());
          setLoading(false);
        }
        return;
      }
      const { onAuthStateChanged } = await authSdk();
      if (cancelled()) return;
      unsubRef.current = onAuthStateChanged(liveAuth, (u) => {
        setUser(u ? toDemoUser(u) : null);
        setLoading(false);
      });
      })();
    }
  }, [pathname]);

  const value: AuthContextValue = {
    user,
    loading,

    signInDemo() {
      const u: DemoUser = {
        uid: 'demo-architect',
          emailVerified: true,
        providers: ['password'],
        name: 'Demo Client',
        email: 'demo@syncops.studio',
      };
      writeStoredUser(u);
      setUser(u);
    },

    async signInEmail(email: string, password: string) {
      if (!EMAIL_RE.test(email)) throw new Error('Please enter a valid email address.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters.');
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth) {
        const u: DemoUser = {
          uid: `demo-${Date.now().toString(36)}`,
          emailVerified: true,
          providers: ['password'],
          name: email.split('@')[0] ?? 'Client',
          email,
        };
        writeStoredUser(u);
        setUser(u);
        return;
      }
      try {
        const { linkWithCredential, signInWithEmailAndPassword } = await authSdk();
        const cred = await signInWithEmailAndPassword(liveAuth, email, password);
        // One email, one account: if a Google sign-in just collided with
        // this password account, link the two now that identity is proven.
        if (pendingGoogleCredential) {
          try {
            await linkWithCredential(cred.user, pendingGoogleCredential);
          } catch {
            /* already linked or stale — the account itself is what matters */
          }
          pendingGoogleCredential = null;
        }
        setUser(toDemoUser(cred.user));
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Sign-in failed. Please try again.'));
      }
    },

    async signUpEmail(name: string, email: string, password: string) {
      if (name.trim().length < 2) throw new Error('Please enter your name.');
      if (!EMAIL_RE.test(email)) throw new Error('Please enter a valid email address.');
      if (password.length < 12) throw new Error('Password must be at least 12 characters.');
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth) {
        const u: DemoUser = {
          uid: `demo-${Date.now().toString(36)}`,
          emailVerified: true,
          providers: ['password'],
          name: name.trim(),
          email,
        };
        writeStoredUser(u);
        setUser(u);
        return;
      }
      try {
        const { createUserWithEmailAndPassword, sendEmailVerification, updateProfile } = await authSdk();
        const cred = await createUserWithEmailAndPassword(liveAuth, email, password);
        await updateProfile(cred.user, { displayName: name.trim() });
        // Identity (Deep Review #2, A2): order access requires a verified
        // email, so the verification email goes out with every sign-up.
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal — the portal offers a resend.
        }
        setUser(toDemoUser({ ...cred.user, displayName: name.trim() } as User));
        // Welcome Pack (owner-approved 2026-12-01): the branded
        // registration welcome rides the relay — the Worker verifies
        // this token is fresh from signup and sends to its own address.
        // Fire-and-forget; it can never fail the signup.
        void sendSignupWelcome();
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Account creation failed. Please try again.'));
      }
    },

    async signInGoogle() {
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth) {
        const u: DemoUser = {
          uid: 'demo-google-1',
          emailVerified: true,
          providers: ['google.com'],
          name: 'Demo Client',
          email: 'demo.client@gmail.com',
        };
        writeStoredUser(u);
        setUser(u);
        return;
      }
      const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = await authSdk();
      try {
        const cred = await signInWithPopup(liveAuth, new GoogleAuthProvider());
        setUser(toDemoUser(cred.user));
      } catch (err) {
        const code = (err as { code?: string })?.code ?? '';
        // One email, one account: this Google email already has a password
        // account. Keep the credential; once the client proves the password
        // (signInEmail), the two are linked into the single account.
        if (code === 'auth/account-exists-with-different-credential') {
          pendingGoogleCredential = GoogleAuthProvider.credentialFromError(err as FirebaseError);
          throw new Error(
            'This email already has an account with a password. Sign in with your password below — Google will be linked to the same account automatically.',
          );
        }
        // In-app browsers (WhatsApp/Gmail) and strict popup blockers refuse
        // popups — fall back to a full-page redirect, which lands back here
        // signed in (A13).
        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/cancelled-popup-request'
        ) {
          await signInWithRedirect(liveAuth, new GoogleAuthProvider());
          return;
        }
        throw new Error(firebaseErrorMessage(err, 'Google sign-in failed. Please try again.'));
      }
    },

    async connectGoogle() {
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth?.currentUser) return;
      try {
        const { GoogleAuthProvider, linkWithPopup } = await authSdk();
        const cred = await linkWithPopup(liveAuth.currentUser, new GoogleAuthProvider());
        setUser(toDemoUser(cred.user));
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Could not connect Google. Please try again.'));
      }
    },

    async changeEmail(newEmail: string) {
      const target = newEmail.trim().toLowerCase();
      if (!EMAIL_RE.test(target)) throw new Error('Please enter a valid email address.');
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth?.currentUser) return;
      try {
        const { verifyBeforeUpdateEmail } = await authSdk();
        // verifyBeforeUpdateEmail: the new address must prove itself by
        // verification link before it becomes the account email — an
        // unverified address can never take over an account.
        await verifyBeforeUpdateEmail(liveAuth.currentUser, target);
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Could not start the email change.'));
      }
    },

    async changePassword(currentPassword: string, newPassword: string) {
      if (newPassword.length < 12) throw new Error('New password must be at least 12 characters.');
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth?.currentUser) return;
      const current = liveAuth.currentUser;
      try {
        const { EmailAuthProvider, reauthenticateWithCredential, updatePassword } = await authSdk();
        const credential = EmailAuthProvider.credential(current.email ?? '', currentPassword);
        await reauthenticateWithCredential(current, credential);
        await updatePassword(current, newPassword);
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Could not change the password.'));
      }
    },

    async deleteAuthUser(currentPassword: string) {
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth?.currentUser) {
        writeStoredUser(null);
        setUser(null);
        return;
      }
      const current = liveAuth.currentUser;
      try {
        const {
          EmailAuthProvider,
          GoogleAuthProvider,
          reauthenticateWithCredential,
          reauthenticateWithPopup,
        } = await authSdk();
        // Deletion always re-proves identity first (recent-login rule).
        if (current.providerData.some((p) => p.providerId === 'password')) {
          const credential = EmailAuthProvider.credential(current.email ?? '', currentPassword);
          await reauthenticateWithCredential(current, credential);
        } else {
          await reauthenticateWithPopup(current, new GoogleAuthProvider());
        }
        await current.delete();
        writeStoredUser(null);
        setUser(null);
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Could not delete the account.'));
      }
    },

    async resetPassword(email: string) {
      const target = email.trim().toLowerCase();
      if (!EMAIL_RE.test(target)) throw new Error('Enter the email address for your account first.');
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth) return; // demo accounts have no real inbox
      try {
        const { sendPasswordResetEmail } = await authSdk();
        await sendPasswordResetEmail(liveAuth, target);
      } catch (err) {
        throw new Error(firebaseErrorMessage(err, 'Could not send the reset email. Please try again.'));
      }
    },

    async resendVerification() {
      const liveAuth = await getAuth();
      if (isDemoMode || !liveAuth?.currentUser) return;
      if (liveAuth.currentUser.emailVerified) return;
      const { sendEmailVerification } = await authSdk();
      await sendEmailVerification(liveAuth.currentUser);
    },

    signOut() {
      writeStoredUser(null);
      setUser(null);
      void (async () => {
        const liveAuth = await getAuth();
        if (!liveAuth) return;
        const { signOut: firebaseSignOut } = await authSdk();
        await firebaseSignOut(liveAuth);
      })();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>.');
  return ctx;
}
