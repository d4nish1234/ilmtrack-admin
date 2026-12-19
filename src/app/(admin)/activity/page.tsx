import Link from 'next/link';
import { requirePermission } from '@/lib/auth/session';
import { loadActivity } from '@/lib/data/activity';
import { parseWindow } from '@/lib/activity/summarize';
import { GapList, Section, WindowSwitch, first, ratio, td, th, type RawParams } from './parts';

export const dynamic = 'force-dynamic';

/**
 * How active each organization is, for super-admins. Counted from the records
 * ilmTrack already keeps; nothing is tracked for this page.
 */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  await requirePermission('activity:read');
  const days = parseWindow(first((await searchParams).days));
  const { scopes } = await loadActivity(days);
  const warnings = scopes.reduce((n, s) => n + s.gaps.filter((g) => g.level === 'warn').length, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold">Activity</h1>
          <p className="mt-1 text-sm text-muted">
            How much each organization uses ilmTrack, from the records the app already keeps.
          </p>
        </div>
        <WindowSwitch path="/activity" days={days} />
      </div>

      <Section
        title="Organizations"
        note={`Staff are school admins and teachers. Active means they used the app in the last 7 days. Evaluated counts homework given over a week ago. ${warnings} things to look at across all organizations.`}
      >
        {scopes.length === 0 ? (
          <p className="text-sm text-muted">No classes yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-subtle">
                  <th className={th}>Organization</th>
                  <th className={th}>Classes</th>
                  <th className={th}>Students</th>
                  <th className={th}>Staff active</th>
                  <th className={th}>Parents active</th>
                  <th className={th}>Attendance days</th>
                  <th className={th}>Homework</th>
                  <th className={th}>Evaluated</th>
                  <th className={th}>Shifts started</th>
                  <th className={th}>To look at</th>
                </tr>
              </thead>
              <tbody>
                {scopes.map((s) => {
                  const toLook = s.gaps.filter((g) => g.level === 'warn').length;
                  return (
                    <tr key={s.id} className="border-b border-subtle last:border-0">
                      <td className={td}>
                        <Link href={`/activity/${s.id}?days=${days}`} className="font-medium text-accent underline">
                          {s.name}
                        </Link>
                      </td>
                      <td className={td}>{s.classes.length}</td>
                      <td className={td}>{s.students}</td>
                      <td className={td}>{s.peopleActiveLast7} of {s.people.length}</td>
                      <td className={td}>{s.parents.activeLast7} of {s.parents.linked}</td>
                      <td className={td}>{s.attendanceDays}</td>
                      <td className={td}>{s.homeworkGiven}</td>
                      <td className={td}>{ratio(s.homeworkOldEvaluated, s.homeworkOld)}</td>
                      <td className={td}>
                        {s.timekeeping?.enabled ? ratio(s.timekeeping.shiftsStarted, s.timekeeping.shiftsPast) : 'Off'}
                      </td>
                      <td className={td}>{toLook === 0 ? '—' : toLook}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {scopes
        .filter((s) => s.gaps.some((g) => g.level === 'warn'))
        .map((s) => (
          <Section key={s.id} title={`${s.name}: to look at`}>
            <GapList gaps={s.gaps.filter((g) => g.level === 'warn')} />
          </Section>
        ))}
    </>
  );
}
