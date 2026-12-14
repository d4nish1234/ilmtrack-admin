import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { can } from '@/lib/auth/roles';
import { getClassStudents } from '@/lib/data/classes';
import { features } from '@/lib/data/app-config';
import StudentActions from './student-actions';

export const dynamic = 'force-dynamic';

/** The Students tab: who is in the class, and whether their parents have joined. */
export default async function ClassStudentsPage({ params }: { params: Promise<{ classId: string }> }) {
  const session = await requirePermission('classes:read');
  const { classId } = await params;

  const students = await getClassStudents(session, classId);
  if (!students) notFound();

  // Permission says *whether the role may*; the flag says *whether it is
  // switched on yet*. Super-admins are never gated: the flag exists to roll
  // the feature out to org admins, not to disable support tooling.
  const mayTransfer =
    can(session.role, 'students:transfer') &&
    (session.role !== 'org-admin' || (await features()).orgAdminTransfer);

  const waiting = students.reduce(
    (n, s) => n + s.parents.filter((p) => p.inviteStatus !== 'accepted').length,
    0
  );

  if (students.length === 0) {
    return (
      <p className="rounded-2xl border border-subtle bg-surface px-6 py-10 text-center text-[15px] text-muted">
        No students yet. Add them one at a time in the ilmTrack app, or import a list with{' '}
        <strong className="font-semibold text-body">Import students</strong> above.
      </p>
    );
  }

  return (
    <>
      {waiting > 0 && (
        <p className="mb-4 text-sm text-muted">
          <span className="mr-2 rounded-full bg-warn-bg px-2.5 py-1 text-[13px] font-medium text-warn-fg">
            {waiting} {waiting === 1 ? 'parent has' : 'parents have'} not joined yet
          </span>
          They see their child once they sign up in the app with the email below.
        </p>
      )}

      <div className="overflow-x-auto rounded-2xl border border-subtle bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="px-5 py-3 font-semibold">Student</th>
              <th className="px-5 py-3 font-semibold">Parents</th>
              {mayTransfer && (
                <th className="w-14 px-3 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle">
            {students.map((s) => (
              <tr key={s.id}>
                <td className="px-5 py-3.5 align-top font-medium">{s.name}</td>
                <td className="px-5 py-3.5">
                  {s.parents.length === 0 ? (
                    <span className="text-faint">—</span>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {s.parents.map((p) => (
                        <li key={p.email} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            {p.name} <span className="text-muted">{p.email}</span>
                          </span>
                          {p.inviteStatus === 'accepted' ? (
                            <span className="rounded-md bg-ok-bg px-2 py-0.5 text-xs font-medium text-ok-fg">Joined</span>
                          ) : (
                            <span className="rounded-md bg-warn-bg px-2 py-0.5 text-xs font-medium text-warn-fg">Invited</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                {mayTransfer && (
                  <td className="px-3 py-2 align-top">
                    <StudentActions studentId={s.id} studentName={s.name} classId={classId} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-[13px] text-muted">
        Adding or changing one student? Do it in the ilmTrack app.
      </p>
    </>
  );
}
