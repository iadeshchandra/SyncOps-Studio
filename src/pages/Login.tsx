import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  Activity,
  BadgeCheck,
  Tag,
  Chrome,
  Zap,
  Eye,
  EyeOff,
  AlertTriangle,
  Loader2,
  Terminal,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { isDemoMode } from '../lib/firebase';
import { useSiteConfig } from '../lib/siteConfig';
import { cx } from '../lib/format';
import { tooFastToBeHuman, hasLeadThrottle, setLeadThrottle } from '../lib/leads';

const TESTIMONIALS = [
  {
    quote: 'Great to work with. Knows how to get the job done.',
    name: 'tanya7474',
    role: 'Fiverr review · United States',
  },
  {
    quote: 'Would highly recommend working with him. He knows his stuff.',
    name: 'bongeka_buhle',
    role: 'Fiverr review · South Africa',
  },
  {
    quote: 'He always does a great job.',
    name: 'smartkft',
    role: 'Fiverr review · Italy · repeat client',
  },
];

const BADGES = [
  { icon: ShieldCheck, label: 'Secure sign-in' },
  { icon: Lock, label: 'Encrypted channel' },
  { icon: Activity, label: '4.9/5 client rating' },
  { icon: BadgeCheck, label: 'Verification Guarantee' },
  { icon: Tag, label: 'Fixed-scope pricing' },
];

export default function Login() {
  const { user, loading, signInDemo, signInEmail, signUpEmail, signInGoogle, resetPassword } = useAuth();
  const { config } = useSiteConfig();
  // Console-saved testimonials carry `author`; the compiled-in fallback uses
  // `name`. Normalize to one display shape so both render identically.
  const testimonials = (config.testimonials ?? TESTIMONIALS).map((t) => ({
    quote: t.quote,
    role: t.role,
    name: 'author' in t ? t.author : t.name,
  }));
  const navigate = useNavigate();
  const location = useLocation();
  // Only known in-app destinations are honoured — never an arbitrary
  // URL. '/notes/…' is the field-note discussion's return path: a reader
  // sent here to sign in lands back on the note they were reading.
  // '/extensions/…' is the plan-purchase return path: a buyer sent here
  // mid-checkout lands back on the extension page and the flow resumes.
  const fromState = (location.state as { from?: string } | null)?.from;
  const destination =
    fromState &&
    (fromState.startsWith('/client/') ||
      fromState.startsWith('/notes/') ||
      fromState.startsWith('/extensions/'))
      ? fromState
      : '/client/dashboard';
  const [tab, setTab] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Forgot-password spam layers: the reset email goes to any address
  // typed here, so a bot could spray it. Honeypot + time gate + one
  // send per browser session — all invisible, same success notice.
  const [trap, setTrap] = useState('');
  const shownAt = useRef(Date.now());

  // One-time confirmation after a self-service account deletion: the profile
  // page leaves a session flag before deleting, so the redirect back here
  // carries a clear "it is done" signal instead of silence.
  useEffect(() => {
    if (sessionStorage.getItem('syncops_account_deleted')) {
      sessionStorage.removeItem('syncops_account_deleted');
      setNotice(
        'Your account was deleted. If you ever need your project records, contact the studio and we will help.',
      );
    }
  }, []);

  const forgot = async () => {
    if (busy) return;
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError('Enter your email above first, then tap “Forgot password?”.');
      return;
    }
    if (trap.trim() || tooFastToBeHuman(shownAt.current, 1500)) {
      // Bot, or a scripted submit: the same success notice, but no
      // reset email is sent. (1.5s here, not 3s — a password manager
      // can autofill the email the instant the page opens, so a human
      // can legitimately reach this button fast.)
      setNotice('Password reset email sent — check your inbox and follow its link to set a new password.');
      return;
    }
    if (hasLeadThrottle('forgot-password')) {
      // One reset email per browser session — the link is already on its way.
      setNotice('Password reset email already sent from this browser — check your inbox (and spam) for its link.');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(email);
      setLeadThrottle('forgot-password');
      setNotice('Password reset email sent — check your inbox and follow its link to set a new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the reset email.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
      </div>
    );
  }
  if (user) return <Navigate to={destination} replace />;

  const go = () => navigate(destination);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (tab === 'signin') await signInEmail(email.trim(), password);
      else await signUpEmail(name.trim(), email.trim(), password);
      go();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signInGoogle();
      go();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const demo = () => {
    signInDemo();
    go();
  };

  return (
    <div className="grid min-h-screen bg-slate-950 lg:grid-cols-2">
      {/* left showcase panel */}
      <div className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-indigo-950/60 via-slate-950 to-slate-950"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -left-32 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 right-0 h-[28rem] w-[28rem] rounded-full bg-emerald-500/10 blur-3xl"
        />

        <div className="relative flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-400">
            <Terminal className="h-5 w-5" />
          </span>
          <p className="h-display text-lg">SyncOps Studio</p>
        </div>

        <div className="relative max-w-xl">
          <p className="eyebrow mb-4">client_portal</p>
          <h1 className="h-display text-4xl leading-tight xl:text-5xl">
            Your build, engineered live.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-400">
            Watch every milestone land in real time — and talk directly to the Lead Architect
            building it.
          </p>

          <div className="mt-8 space-y-3">
            {testimonials.map((t) => (
              <figure key={t.name} className="glass rounded-lg p-4">
                <blockquote className="text-sm leading-relaxed text-slate-300">
                  “{t.quote}”
                </blockquote>
                <figcaption className="mt-2 font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">
                  {t.name} — {t.role}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>

        <div className="relative">
          <div className="flex flex-wrap items-center gap-2.5">
            {BADGES.map((b) => (
              <span
                key={b.label}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-xs font-semibold text-slate-300"
              >
                <b.icon className="h-3.5 w-3.5 text-emerald-400" />
                {b.label}
              </span>
            ))}
          </div>
          <p className="telemetry mt-4">every setup verified in the platform&rsquo;s own test log</p>
        </div>
      </div>

      {/* right auth panel */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          {/* mobile brand strip — the showcase panel is desktop-only, so
              phones get the brand, the studio line and one trust row here,
              or the page is a bare form with nothing to trust at a glance. */}
          <div className="mb-6 lg:hidden">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-400">
                <Terminal className="h-5 w-5" />
              </span>
              <p className="h-display text-lg">SyncOps Studio</p>
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-200">Work that proves itself.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-xs font-semibold text-slate-300">
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                4.9/5 client rating
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-xs font-semibold text-slate-300">
                <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
                Verification Guarantee
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/60 px-2.5 py-1 text-xs font-semibold text-slate-300">
                <Tag className="h-3.5 w-3.5 text-emerald-400" />
                Fixed-scope pricing
              </span>
            </div>
          </div>

          {isDemoMode && (
            <div className="mb-5 flex items-start gap-2 rounded-md border border-amber-700/60 bg-amber-950/40 px-3.5 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-sm text-amber-200">
                <span className="font-bold">Demo environment</span> — no Firebase configured. Any
                well-formed email works here.
              </p>
            </div>
          )}

          <p className="eyebrow mb-2">client_access</p>
          <h2 className="h-display text-2xl">Client Portal</h2>
          <p className="mt-2 text-sm text-slate-400">
            Sign in to follow your build, message your architect, review deliveries and share project files.
          </p>

          {/* tabs */}
          <div className="mt-6 grid grid-cols-2 rounded-md border border-slate-800 bg-slate-950/70 p-1">
            {(['signin', 'signup'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setError(null);
                }}
                className={cx(
                  'rounded px-4 py-2.5 text-sm font-bold transition-all',
                  tab === t ? 'bg-slate-800 text-slate-50' : 'text-slate-500 hover:text-slate-300',
                )}
              >
                {t === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="mt-5 space-y-4">
            {tab === 'signup' && (
              <div>
                <label htmlFor="login-name" className="label-dark">
                  Full name
                </label>
                <input
                  id="login-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ava Founder"
                  className="input-dark"
                  autoComplete="name"
                />
              </div>
            )}
            <div>
              <label htmlFor="login-email" className="label-dark">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@brand.com"
                className="input-dark"
                autoComplete="email"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="label-dark">
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'signup' ? 'Create a password you\u2019ll remember' : 'Your password'}
                  className="input-dark pr-11"
                  autoComplete={tab === 'signin' ? 'current-password' : 'new-password'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-500 hover:text-slate-300"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
              {tab === 'signup' && (
                <p className="mt-1.5 text-xs text-slate-400">Minimum 12 characters — a short phrase you can remember works best.</p>
              )}

            {/* Honeypot for the forgot-password flow: off-screen, invisible
                to people and screen readers. A filled trap means a bot. */}
            <div aria-hidden="true" className="absolute -left-[9999px] top-0 h-0 w-0 overflow-hidden">
              <label htmlFor="login-website">Website</label>
              <input
                id="login-website"
                name="website"
                type="text"
                autoComplete="off"
                tabIndex={-1}
                value={trap}
                onChange={(e) => setTrap(e.target.value)}
              />
            </div>

            {tab === 'signin' && (
              <div className="-mt-1 text-right">
                <button
                  type="button"
                  onClick={forgot}
                  className="text-xs font-semibold text-emerald-300 underline-offset-2 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-md border border-rose-800/60 bg-rose-950/50 px-3 py-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <p className="text-sm text-rose-200">{error}</p>
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 rounded-md border border-emerald-800/60 bg-emerald-950/50 px-3 py-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <p className="text-sm text-emerald-200">{notice}</p>
              </div>
            )}

            <button type="submit" disabled={busy} className="btn-primary w-full">
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {tab === 'signin' ? 'Signing in…' : 'Creating account…'}
                </>
              ) : tab === 'signin' ? (
                'Sign In'
              ) : (
                'Create Account'
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-slate-800" />
            <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-slate-400">or</p>
            <span className="h-px flex-1 bg-slate-800" />
          </div>

          <button onClick={google} disabled={busy} className="btn-ghost w-full">
            <Chrome className="h-4 w-4 text-slate-300" />
            Continue with Google
          </button>

          {isDemoMode && (
            <button onClick={demo} className="btn-ghost mt-3 w-full border-emerald-700/60 bg-emerald-950/40 hover:border-emerald-500/70">
              <Zap className="h-4 w-4 text-emerald-400" />
              Continue with Demo Client Account
            </button>
          )}

          <p className="telemetry mt-6 text-center">
            every setup verified in the platform&rsquo;s own test log
          </p>
        </div>
      </div>
    </div>
  );
}
