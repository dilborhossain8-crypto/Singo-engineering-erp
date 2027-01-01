import React, { useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { AppThemeId } from '../lib/types';
import { APP_THEMES } from './TopBar';

const LOGO_URL = '/assets/aistudio/20540d03-83bf-4ce6-ae1f-9ecb7ec45938_beaa713a.jpeg';
const HERO_IMAGE_URL = '/src/assets/images/singo_epc_tower_hero_1798627998208.jpg';

interface AuthScreenProps {
  darkMode: boolean;
  onToggleDark: (e: React.MouseEvent<HTMLButtonElement>) => void;
  appTheme: AppThemeId;
  onChangeAppTheme: (theme: AppThemeId, e?: React.MouseEvent<HTMLButtonElement>) => void;
}

type AuthMode = 'signin' | 'reset';

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

const inputBase =
  'w-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-[var(--app-surface)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-ring)] transition-all duration-150';

export function AuthScreen({
  darkMode,
  onToggleDark,
  appTheme,
  onChangeAppTheme,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [workEmail, setWorkEmail] = useState(() => {
    try {
      return localStorage.getItem('singo-last-email') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [busyAction, setBusyAction] = useState<'form' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestGoogleFallback, setSuggestGoogleFallback] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setInfoMsg(null);
    setSuggestGoogleFallback(false);
  };

  const persistEmailHint = (email: string) => {
    try {
      if (email) {
        localStorage.setItem('singo-last-email', email);
      } else {
        localStorage.removeItem('singo-last-email');
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleGoogleSignIn = async () => {
    setBusyAction('google');
    setError(null);
    setInfoMsg(null);
    setSuggestGoogleFallback(false);

    const trimmedEmail = workEmail.trim();
    if (trimmedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      persistEmailHint(trimmedEmail);
    }

    try {
      await setPersistence(
        auth,
        keepSignedIn ? browserLocalPersistence : browserSessionPersistence
      );

      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({
        ...(trimmedEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
          ? { login_hint: trimmedEmail }
          : {}),
        prompt: 'select_account',
      });

      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Google sign-in was closed before completion.');
      } else if (code === 'auth/popup-blocked') {
        setError('Your browser blocked the sign-in popup. Allow popups for this site and try again.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
      }
      setBusyAction(null);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setSuggestGoogleFallback(false);

    const trimmedEmail = workEmail.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid work email address.');
      return;
    }

    if (mode === 'reset') {
      setBusyAction('form');
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfoMsg(`Password reset instructions sent to ${trimmedEmail}.`);
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/user-not-found') {
          setError('No password account found for this email. Try signing in with Google.');
          setSuggestGoogleFallback(true);
        } else {
          setError(err instanceof Error ? err.message : 'Unable to send reset email right now.');
        }
      } finally {
        setBusyAction(null);
      }
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setBusyAction('form');
    persistEmailHint(trimmedEmail);

    try {
      await setPersistence(
        auth,
        keepSignedIn ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithEmailAndPassword(auth, trimmedEmail, password);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email & password sign-in is disabled for this workspace. Use Google sign-in above if your Admin provisioned your account.'
        );
        setSuggestGoogleFallback(true);
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setError(
          'Incorrect email or password, or your account has not been created by an Admin yet.'
        );
        setSuggestGoogleFallback(true);
      } else if (code === 'auth/too-many-requests') {
        setError('Too many attempts. Wait a moment or sign in with Google.');
      } else {
        setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
      }
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-x-hidden bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Full-Bleed Architectural Engineering Backdrop */}
      <div aria-hidden="true" className="fixed inset-0 z-0">
        {!imgFailed ? (
          <img
            src={HERO_IMAGE_URL}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="erp-hero-zoom w-full h-full object-cover object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900" />
        )}
        {/* Measured Adaptive Scrim for Crisp Foreground & Header Contrast */}
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/60 to-slate-950/88 dark:from-slate-950/82 dark:via-slate-950/72 dark:to-slate-950/92" />
      </div>

      {/* Minimalist Top Bar */}
      <header className="relative z-10 w-full max-w-[1360px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={LOGO_URL}
            alt="Singo Engineering"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover ring-1 ring-white/25 shrink-0"
          />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
            Singo Engineering
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/55 backdrop-blur-md border border-white/15"
            aria-label="Color theme palette"
          >
            {APP_THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.label}
                aria-label={`Use ${t.label} theme`}
                onClick={(e) => onChangeAppTheme(t.id, e)}
                className={`w-3 h-3 rounded-full transition-transform duration-150 cursor-pointer ${
                  appTheme === t.id
                    ? 'scale-120 ring-2 ring-offset-2 ring-offset-slate-950 ring-white/80'
                    : 'opacity-75 hover:opacity-100 hover:scale-110'
                }`}
                style={{ backgroundColor: t.swatch }}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={(e) => onToggleDark(e)}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-white/15 bg-slate-950/55 backdrop-blur-md text-xs font-medium text-white/90 hover:bg-slate-900/75 active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="relative w-3.5 h-3.5 inline-flex items-center justify-center">
              <Sun
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ${
                  darkMode ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'
                }`}
              />
              <Moon
                className={`w-3.5 h-3.5 absolute transition-all duration-200 ${
                  darkMode ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'
                }`}
              />
            </span>
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>
      </header>

      {/* Sculpted Centered Monolith Login Form */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
        <div className="erp-auth-form w-full max-w-[432px] rounded-3xl bg-[var(--glass-surface)] backdrop-blur-2xl border border-[var(--app-border)] shadow-2xl overflow-hidden">
          {/* Thin Signature Gradient Top Accent Bar */}
          <div className="h-1 w-full bg-gradient-to-r from-[var(--accent)] via-[var(--accent-deep)] to-[var(--accent)]" aria-hidden="true" />

          <div className="p-7 sm:p-9 space-y-6">
            {/* Brand Emblem & Heading */}
            <div className="text-center space-y-2.5">
              <img
                src={LOGO_URL}
                alt="Singo Engineering logo"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-2xl object-cover mx-auto ring-1 ring-[var(--app-border)] shadow-xs"
              />
              <div className="space-y-1">
                <h1
                  className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white"
                  style={{ textWrap: 'balance' }}
                >
                  {mode === 'signin' ? 'Sign in to Singo ERP' : 'Reset your password'}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'signin'
                    ? 'Enter your Admin-issued workspace credentials to access projects and records.'
                    : 'We will email you a link to set a new password.'}
                </p>
              </div>
            </div>

            {/* Back to Sign In link when in password reset mode */}
            {mode === 'reset' && (
              <div>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
              </div>
            )}

            {/* One-Click Google SSO Primary Option */}
            {mode !== 'reset' && (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleGoogleSignIn}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] hover:bg-[var(--app-surface)] hover:border-[var(--accent)] text-slate-800 dark:text-slate-100 active:scale-[0.985] disabled:opacity-60 transition-all duration-150 cursor-pointer"
                >
                  {busyAction === 'google' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Connecting Google…</span>
                    </>
                  ) : (
                    <>
                      <GoogleMark />
                      <span>Continue with Google</span>
                    </>
                  )}
                </button>

                <div className="relative flex items-center">
                  <div className="flex-1 border-t border-[var(--app-border)]" />
                  <span className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    or continue with email
                  </span>
                  <div className="flex-1 border-t border-[var(--app-border)]" />
                </div>
              </div>
            )}

            {/* Email & Password Form */}
            <form onSubmit={handleFormSubmit} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={workEmail}
                    onChange={(e) => setWorkEmail(e.target.value)}
                    placeholder="name@singo.co.in"
                    className={`${inputBase} pl-10 pr-9 py-2.5`}
                  />
                  {workEmail && (
                    <button
                      type="button"
                      onClick={() => setWorkEmail('')}
                      aria-label="Clear email"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {mode !== 'reset' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchMode('reset')}
                        className="text-xs font-medium text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${inputBase} pl-10 pr-10 py-2.5`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode !== 'reset' && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none pt-0.5">
                  <input
                    type="checkbox"
                    checked={keepSignedIn}
                    onChange={(e) => setKeepSignedIn(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--accent)] cursor-pointer"
                  />
                  <span>Remember me on this device</span>
                </label>
              )}

              <button
                type="submit"
                disabled={isBusy}
                className="group w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)] hover:-translate-y-[1px] hover:shadow-[0_12px_24px_-12px_var(--accent-glow)] active:translate-y-0 active:scale-[0.985] disabled:opacity-60 transition-all duration-150 shadow-sm cursor-pointer"
              >
                {busyAction === 'form' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{mode === 'signin' ? 'Signing in…' : 'Sending reset link…'}</span>
                  </>
                ) : (
                  <>
                    <span>{mode === 'signin' ? 'Sign In' : 'Send Reset Link'}</span>
                    <ArrowRight className="w-4 h-4 opacity-85 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </>
                )}
              </button>

              <div className="pt-2 border-t border-[var(--app-border)] flex items-start gap-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                <span>
                  New ERP user accounts can only be created by a System Administrator. Contact your Admin for login access.
                </span>
              </div>
            </form>
          </div>
        </div>
      </main>

      {/* Right-Side Footer Auth Notifications */}
      {(error || infoMsg) && (
        <div className="no-print fixed bottom-4 right-4 z-50 w-[340px] sm:w-[376px] max-w-[calc(100vw-2rem)] space-y-2">
          {error && (
            <div
              role="alert"
              className="erp-notif-enter rounded-2xl border border-rose-300 dark:border-rose-800 bg-[var(--app-surface)]/95 backdrop-blur-md shadow-2xl px-4 py-3 text-xs text-slate-900 dark:text-slate-100 space-y-2"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    Sign-in Alert
                  </div>
                  <p className="mt-0.5 leading-relaxed">{error}</p>
                  {suggestGoogleFallback && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleGoogleSignIn}
                      className="mt-1.5 inline-flex items-center gap-1.5 font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] underline underline-offset-2 cursor-pointer"
                    >
                      Continue with Google instead
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss alert"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="erp-notif-enter rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-[var(--app-surface)]/95 backdrop-blur-md shadow-2xl px-4 py-3 text-xs text-slate-900 dark:text-slate-100"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Done
                  </div>
                  <p className="mt-0.5 leading-relaxed">{infoMsg}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoMsg(null)}
                  aria-label="Dismiss message"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quiet Corporate Footer */}
      <footer className="relative z-10 w-full max-w-[1360px] mx-auto px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300/80">
        <span>© {new Date().getFullYear()} Singo Engineering India Pvt Ltd · Guwahati, Assam</span>
        <span className="font-mono tabular-nums">CIN: U45201AS2018PTC</span>
      </footer>
    </div>
  );
}
