import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { loadActivity } from '@/lib/data/activity';
import { EVALUATION_GRACE_DAYS, parseWindow } from '@/lib/activity/summarize';
import { GapList, Section, WindowSwitch, ago, first, hours, ratio, td, th, type RawParams } from '../parts';

export const dynamic = 'force-dynamic';

/** One organization's activity (or the independent classes'): its classes, staff, parents and shifts. */
export default async function ScopeActivityPage({
  params,
  searchParams,
}: {
  params: Promise<{ scopeId: string }>;
  searchParams: Promise<RawParams>;
}) {
  await requirePermission('activity:read');
  const { scopeId } = await params;
  const days = parseWindow(first((await searchParams).days));
  const { now, scopes } = await loadActivity(days);
  const s = scopes.find((x) => x.id === scopeId);
  if (!s) notFound();

  const period = `last ${days} days`;
  const tk = s.timekeeping;

  return (
    <>
      <Link href={`/activity?days=${days}`} className="text-sm text-accent underline">
        All organizations
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold">{s.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {count(s.classes.length, 'class', 'classes')} · {count(s.students, 'student')} · {s.studentsAdded} added in
            the {period}
          </p>
        </div>
        <WindowSwitch path={`/activity/${s.id}`} days={days} />
      </div>

      <Section
        title="Worth asking about"
        note="Each of these is a question for the people involved, not a verdict. A teacher may evaluate in person, or a class may be on a break."
      >
        <GapList gaps={s.gaps} />
      </Section>

      <Section
        title="Classes"
        note={`Records name the class, not who made them, so a co-teacher's work counts toward the class. Evaluated counts homework given over ${EVALUATION_GRACE_DAYS} days ago.`}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-subtle">
                <th className={th}>Class</th>
                <th className={th}>Teachers</th>
                <th className={th}>Students</th>
                <th className={th}>Attendance days</th>
                <th className={th}>Last attendance</th>
                <th className={th}>Homework</th>
                <th className={th}>Evaluated</th>
              </tr>
            </thead>
            <tbody>
              {s.classes.map((c) => (
                <tr key={c.id} className="border-b border-subtle last:border-0">
                  <td className={td}>
                    <Link href={`/classes/${c.id}`} className="text-accent underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className={td}>{c.teacherNames.join(', ')}</td>
                  <td className={td}>{c.students}</td>
                  <td className={td}>{c.attendanceDays}</td>
                  <td className={td}>{c.lastAttendanceDay ?? '—'}</td>
                  <td className={td}>{c.homeworkGiven}</td>
                  <td className={td}>{ratio(c.homeworkOldEvaluated, c.homeworkOld)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Staff"
        note="Last active is the last time they signed in or the app refreshed their login, so it is accurate to about an hour."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-subtle">
                <th className={th}>Name</th>
                <th className={th}>Role</th>
                <th className={th}>Classes</th>
                <th className={th}>Last active</th>
                <th className={th}>Last signed in</th>
              </tr>
            </thead>
            <tbody>
              {s.people.map((p) => (
                <tr key={p.uid} className="border-b border-subtle last:border-0">
                  <td className={td}>
                    {p.name}
                    {p.email && p.email !== p.name && <div className="text-xs text-muted">{p.email}</div>}
                  </td>
                  <td className={td}>{p.roles.join(', ')}</td>
                  <td className={td}>{p.classNames.join(', ') || '—'}</td>
                  <td className={td}>{ago(p.lastActiveAt, now)}</td>
                  <td className={td}>{ago(p.lastSignInAt, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid gap-x-4 md:grid-cols-2">
        <Section title="Parents" note="Counted, not listed. The People page has each account.">
          <dl className="flex flex-col gap-1.5 text-sm">
            <Row label="Linked to a student here" value={String(s.parents.linked)} />
            <Row label="Used the app in the last 7 days" value={String(s.parents.activeLast7)} />
            {days !== 7 && <Row label={`Used the app in the ${period}`} value={String(s.parents.activeInWindow)} />}
            <Row label="Never signed in" value={String(s.parents.neverSignedIn)} />
            <Row label="Invites not accepted yet" value={String(s.parents.pendingInvites)} />
            <Row label="Students with no parent on the app" value={String(s.parents.studentsWithoutParent)} />
          </dl>
        </Section>

        {s.isOrg && (
          <Section title="Timekeeping">
            {tk === null ? (
              <p className="text-sm text-muted">Never set up.</p>
            ) : (
              <dl className="flex flex-col gap-1.5 text-sm">
                <Row label="Turned on" value={tk.enabled ? 'Yes' : 'No'} />
                <Row label={`Shifts in the ${period}, before today`} value={String(tk.shiftsPast)} />
                <Row label="Of those, started" value={ratio(tk.shiftsStarted, tk.shiftsPast)} />
                <Row label="Hours worked" value={hours(tk.minutesWorked)} />
                <Row label="Shifts from today on" value={String(tk.shiftsUpcoming)} />
              </dl>
            )}
          </Section>
        )}
      </div>
    </>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
