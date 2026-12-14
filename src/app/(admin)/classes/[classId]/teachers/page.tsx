import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { can } from '@/lib/auth/roles';
import { getClassTeachers } from '@/lib/data/classes';
import { listTeachers } from '@/lib/data/teachers';
import LinkTeacherForm from '../link-teacher-form';
import CoTeacherActions from '../co-teacher-actions';

export const dynamic = 'force-dynamic';

/** The Teachers tab: owner and co-teachers. Super-admins can link and unlink here. */
export default async function ClassTeachersPage({ params }: { params: Promise<{ classId: string }> }) {
  const session = await requirePermission('classes:read');
  const { classId } = await params;

  const teachers = await getClassTeachers(session, classId);
  if (!teachers) notFound();

  const mayLink = can(session.role, 'classes:linkTeacher');
  const mayUnlink = can(session.role, 'classes:unlinkTeacher');

  // Every teacher account, for the link picker: only for a role that can link.
  const linkedUids = new Set(
    [teachers.owner.uid, ...teachers.coTeachers.map((c) => c.userId)].filter(Boolean) as string[]
  );
  const linkedEmails = new Set(teachers.coTeachers.map((c) => c.email.toLowerCase()));
  const candidates = mayLink
    ? (await listTeachers()).filter((t) => !linkedUids.has(t.uid) && !linkedEmails.has(t.email.toLowerCase()))
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="overflow-x-auto rounded-2xl border border-subtle bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs tracking-wide text-muted uppercase">
            <tr>
              <th className="px-5 py-3 font-semibold">Teacher</th>
              <th className="px-5 py-3 font-semibold">Email</th>
              <th className="px-5 py-3 font-semibold">Role</th>
              {mayUnlink && (
                <th className="px-5 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-subtle">
            <tr>
              <td className="px-5 py-3.5 font-medium">{teachers.owner.name}</td>
              <td className="px-5 py-3.5 text-muted">{teachers.owner.email}</td>
              <td className="px-5 py-3.5">Owner</td>
              {mayUnlink && <td />}
            </tr>
            {teachers.coTeachers.map((c) => (
              <tr key={c.email}>
                <td className="px-5 py-3.5 font-medium">{c.name}</td>
                <td className="px-5 py-3.5 text-muted">{c.email}</td>
                <td className="px-5 py-3.5">
                  <span className="flex flex-wrap items-center gap-2">
                    Co-teacher
                    {c.inviteStatus !== 'accepted' && (
                      <span className="rounded-md bg-warn-bg px-2 py-0.5 text-xs font-medium text-warn-fg">
                        Invite not accepted
                      </span>
                    )}
                    {c.inconsistent && (
                      <span
                        className="rounded-md bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger-fg"
                        title="Marked accepted but has no account linked, so this teacher will not actually see the class."
                      >
                        Not linked to an account
                      </span>
                    )}
                    {c.orphanedUid && (
                      <span
                        className="rounded-md bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger-fg"
                        title="Points at a deleted account, almost always someone who signed up again. They see nothing. Unlink, then link them again to repair."
                      >
                        Deleted account
                      </span>
                    )}
                  </span>
                </td>
                {mayUnlink && (
                  <td className="px-5 py-2 text-right">
                    <CoTeacherActions classId={classId} teacherEmail={c.email} orphanedUid={c.orphanedUid} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {mayLink ? (
        <section className="rounded-2xl border border-subtle bg-surface p-5">
          <LinkTeacherForm classId={classId} teachers={candidates} />
        </section>
      ) : (
        <p className="text-[13px] text-muted">To add a co-teacher, the class owner invites them from the ilmTrack app.</p>
      )}
    </div>
  );
}
