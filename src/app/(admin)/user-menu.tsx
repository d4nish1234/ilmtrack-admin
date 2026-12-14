'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { clientAuth } from '@/lib/firebase-client';

/** The account button at the top right: who you are, your role, sign out. */
export default function UserMenu({ email, roleLabel }: { email: string; roleLabel: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  async function handleSignOut() {
    setSigningOut(true);
    await fetch('/api/session', { method: 'DELETE' });
    await signOut(clientAuth).catch(() => {});
    router.replace('/login');
    router.refresh();
  }

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-10 items-center gap-2 rounded-full border border-subtle bg-surface py-1 pr-3 pl-1 text-sm font-medium hover:bg-surface-muted"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent uppercase"
        >
          {email.slice(0, 2)}
        </span>
        <span className="hidden sm:inline">{roleLabel}</span>
        <span className="sr-only">Account menu</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-2 w-64 rounded-xl border border-subtle bg-surface p-2 shadow-lg"
        >
          <div className="px-3 py-2">
            <div className="truncate text-sm font-medium">{email}</div>
            <div className="text-xs text-muted">{roleLabel}</div>
          </div>
          <button
            type="button"
            role="menuitem"
            disabled={signingOut}
            onClick={handleSignOut}
            className="mt-1 w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-muted disabled:opacity-50"
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
