'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import { clientAuth } from '@/lib/firebase-client';

/**
 * Both ways in, Google and email + password, in one component so they share
 * one "busy" state.
 *
 * While either runs, the whole card turns into a "Signing you in" screen.
 * Before, only the button that was pressed changed, so after a Google sign-in
 * the password form sat there, idle, until the first page arrived.
 *
 * Both mint the session cookie through POST /api/session, so resolveRole()
 * stays the only thing deciding who gets in. Google carries whatever second
 * factor is on the account, with no change to the mobile app.
 */
type Phase = 'idle' | 'google' | 'checking';

export default function SignIn() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  /** Turn a Firebase sign-in into a session, then go to the first page. */
  async function finish(credential: UserCredential) {
    setPhase('checking');
    const idToken = await credential.user.getIdToken();
    const response = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });

    if (!response.ok) {
      // Not allowed in. Don't leave a half-signed-in client session behind.
      await signOut(clientAuth);
      const { error: message } = await response.json().catch(() => ({ error: null }));
      setError(message ?? 'Sign-in failed.');
      setPhase('idle');
      return;
    }

    // Stay on the loading screen: replace() returns before the next page has
    // rendered, and that page's own loading skeleton takes over from here.
    const { redirectTo } = await response.json();
    router.replace(redirectTo ?? '/');
    router.refresh();
  }

  async function withGoogle() {
    setError(null);
    setPhase('google');
    try {
      const provider = new GoogleAuthProvider();
      // Always ask which account, rather than reusing whichever one the
      // browser happens to be signed into.
      provider.setCustomParameters({ prompt: 'select_account' });
      await finish(await signInWithPopup(clientAuth, provider));
    } catch (err) {
      setPhase('idle');
      const code = (err as { code?: string }).code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      setError(
        code === 'auth/account-exists-with-different-credential'
          ? 'This email already has an ilmTrack password. Sign in with your email and password instead.'
          : code === 'auth/operation-not-allowed'
            ? 'Google sign-in is not turned on for this Firebase project yet.'
            : 'Sign-in failed. Check your connection and try again.'
      );
    }
  }

  async function withPassword(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setPhase('checking');
    try {
      await finish(await signInWithEmailAndPassword(clientAuth, email, password));
    } catch (err) {
      setPhase('idle');
      const code = (err as { code?: string }).code;
      setError(
        code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found'
          ? 'Incorrect email or password.'
          : 'Sign-in failed. Check your connection and try again.'
      );
    }
  }

  if (phase !== 'idle') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-col items-center gap-5 rounded-2xl border border-subtle bg-surface px-8 py-12 text-center"
      >
        <span
          aria-hidden="true"
          className="h-11 w-11 animate-spin rounded-full border-4 border-accent-soft border-t-accent-solid"
        />
        <div>
          <h1 className="text-xl font-semibold">
            {phase === 'google' ? 'Waiting for Google…' : 'Signing you in…'}
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            {phase === 'google'
              ? 'Pick your account in the window that opened.'
              : 'Loading your classes. This usually takes a few seconds.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-8">
      <div>
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="mt-1.5 text-sm text-muted">Use the same account you use in the ilmTrack app.</p>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger-fg">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={withGoogle}
        className="flex h-12 items-center justify-center gap-2.5 rounded-[10px] border border-strong bg-surface text-[15px] font-medium hover:bg-surface-muted"
      >
        <GoogleMark />
        Continue with Google
      </button>

      <div className="flex items-center gap-3 text-xs text-faint">
        <span className="h-px flex-1 bg-subtle" />
        or use your email
        <span className="h-px flex-1 bg-subtle" />
      </div>

      <form onSubmit={withPassword} className="flex flex-col gap-3.5">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Email
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-11 rounded-[10px] border border-strong bg-surface px-3.5 text-[15px] font-normal"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Password
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 rounded-[10px] border border-strong bg-surface px-3.5 text-[15px] font-normal"
          />
        </label>
        <button
          type="submit"
          className="h-12 rounded-[10px] bg-accent-solid text-[15px] font-semibold text-accent-solid-fg hover:opacity-90"
        >
          Sign in
        </button>
      </form>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.6l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z" />
    </svg>
  );
}
