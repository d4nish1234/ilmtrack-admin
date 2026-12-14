import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { getClassHeader } from '@/lib/data/classes';
import ClassTabs from './class-tabs';

/**
 * One page per class, with tabs. The header costs three single-document
 * reads (the class, cached for the tab underneath, its owner and its school),
 * so it stays quick; each tab loads its own data under loading.tsx.
 */
export default async function ClassLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ classId: string }>;
}) {
  const session = await requirePermission('classes:read');
  const { classId } = await params;
  const cls = await getClassHeader(session, classId);
  // Missing and not-yours are answered the same way on purpose.
  if (!cls) notFound();

  return (
    <>
      <Link href="/classes" className="text-sm text-accent hover:underline">
        ← Classes
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold">{cls.name}</h1>
          <p className="mt-1.5 text-sm text-muted">
            {[cls.orgName, `Owner: ${cls.ownerName}`, `${cls.studentCount} ${cls.studentCount === 1 ? 'student' : 'students'}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {cls.mayImport && (
          <Link
            href={`/classes/${cls.id}/import`}
            className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-accent-solid px-4 text-sm font-semibold text-accent-solid-fg hover:opacity-90"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
            </svg>
            Import students
          </Link>
        )}
      </div>
      <ClassTabs classId={cls.id} />
      <div className="mt-6">{children}</div>
    </>
  );
}
