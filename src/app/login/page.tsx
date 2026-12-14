import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { landingPath } from '@/lib/auth/roles';
import Logo from '@/components/logo';
import SignIn from './sign-in';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const existing = await getSession();
  if (existing) redirect(landingPath(existing.role));
  const { error } = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <Logo size="lg" />
        {error === 'forbidden' && (
          <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn-fg">
            Your account does not have access to that page.
          </p>
        )}
        <SignIn />
        <p className="text-center text-sm text-muted">
          For teachers and school admins. Parents, please use the ilmTrack app.
        </p>
      </div>
    </main>
  );
}
