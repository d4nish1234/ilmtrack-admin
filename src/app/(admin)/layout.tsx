import { Suspense } from 'react';
import Link from 'next/link';
import { can, type Role } from '@/lib/auth/roles';
import { requireSession } from '@/lib/auth/session';
import Logo from '@/components/logo';
import NavLinks, { type NavItem } from './nav-links';
import UserMenu from './user-menu';

/**
 * The shell. It reads nothing itself, so it renders at once, and loading.tsx
 * can show a skeleton while the page underneath loads. The part that needs
 * the session (the nav and the account menu) streams in under its own
 * <Suspense>. Per the Next.js docs, a layout that awaits cookies or data
 * blocks navigation and hides loading.tsx; that was the long blank wait after
 * signing in.
 *
 * Any valid role may render the header; each page guards what it shows with
 * its own requirePermission().
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-subtle bg-surface">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-7">
            <Link href="/classes" aria-label="ilmTrack, your classes">
              <Logo />
            </Link>
            <Suspense fallback={null}>
              <SessionNav />
            </Suspense>
          </div>
          <Suspense fallback={<span className="h-9 w-9 rounded-full bg-surface-muted" />}>
            <SessionUser />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-[1120px] px-6 pt-8 pb-16">{children}</main>
    </div>
  );
}

const ROLE_LABELS: Record<Role, string> = {
  'super-admin': 'Super admin',
  'org-admin': 'School admin',
  teacher: 'Teacher',
};

async function SessionNav() {
  const session = await requireSession();
  const items: NavItem[] = [{ href: '/classes', label: 'Classes' }];
  if (can(session.role, 'orgs:read')) {
    items.push({
      href: '/organizations',
      label: session.role === 'super-admin' ? 'Organizations' : 'Organization',
    });
  }
  if (can(session.role, 'users:read')) items.push({ href: '/users', label: 'People' });
  if (can(session.role, 'activity:read')) items.push({ href: '/activity', label: 'Activity' });
  if (can(session.role, 'system:read')) items.push({ href: '/health', label: 'Health' });
  return <NavLinks items={items} />;
}

async function SessionUser() {
  const session = await requireSession();
  return <UserMenu email={session.email} roleLabel={ROLE_LABELS[session.role]} />;
}
