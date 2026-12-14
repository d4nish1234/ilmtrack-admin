import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { getVisibleClass, mayImportInto } from '@/lib/data/classes';
import ImportFlow from './import-flow';

export const dynamic = 'force-dynamic';

/**
 * Import students from a CSV. The page reads the file and shows the result;
 * the importStudents Cloud Function in ilmTrack checks every row, decides who
 * may import, and writes the students exactly as the app does.
 */
export default async function ImportStudentsPage({ params }: { params: Promise<{ classId: string }> }) {
  const session = await requirePermission('students:import');
  const { classId } = await params;
  const cls = await getVisibleClass(session, classId);
  if (!cls) notFound();

  if (!mayImportInto(session, cls)) {
    return (
      <p className="rounded-2xl border border-subtle bg-surface px-6 py-10 text-center text-[15px] text-muted">
        Only this class&rsquo;s teachers and its school&rsquo;s admins can import students into it.
      </p>
    );
  }

  return <ImportFlow classId={cls.id} className={cls.name} uid={session.uid} />;
}
