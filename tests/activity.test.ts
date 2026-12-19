/**
 * The activity page's counting (src/lib/activity/summarize.ts) and who may
 * see it. Pure, so no emulator needed.
 */
import { describe, expect, it } from 'vitest';
import { can } from '@/lib/auth/roles';
import {
  INDEPENDENT,
  dayIn,
  parseWindow,
  summarizeActivity,
  type ActivityInput,
} from '@/lib/activity/summarize';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-18T17:00:00Z');
const TZ = 'America/Toronto';

function input(over: Partial<ActivityInput> = {}): ActivityInput {
  return {
    now: NOW,
    days: 30,
    orgs: [{ id: 'org1', name: 'Crescent', memberUserIds: ['admin'] }],
    timekeeping: new Map([['org1', { enabled: true, timezone: TZ }]]),
    classes: [
      { id: 'c1', name: 'Hifz', orgId: 'org1', teacherId: 't1', coTeacherIds: ['t2'] },
      { id: 'c2', name: 'Nazra', orgId: 'org1', teacherId: 't2', coTeacherIds: [] },
      { id: 'solo', name: 'Tutoring', teacherId: 't3', coTeacherIds: [] },
    ],
    enrollments: [
      { studentId: 's1', classId: 'c1' },
      { studentId: 's2', classId: 'c1' },
      { studentId: 's2', classId: 'c2' },
      { studentId: 's3', classId: 'solo' },
    ],
    students: new Map([
      ['s1', { parentUserIds: ['p1'], pendingParentEmails: [], createdAt: NOW - 3 * DAY }],
      ['s2', { parentUserIds: ['p2'], pendingParentEmails: ['Mum@x.com'], createdAt: NOW - 60 * DAY }],
      ['s3', { parentUserIds: [], pendingParentEmails: ['mum@x.com'], createdAt: NOW - 60 * DAY }],
    ]),
    people: new Map([
      ['admin', { name: 'Ada Admin', email: 'a@x.com', lastActiveAt: NOW - 1 * DAY }],
      ['t1', { name: 'Tariq', email: 't1@x.com', lastActiveAt: NOW - 2 * DAY }],
      ['t2', { name: 'Zainab', email: 't2@x.com', lastActiveAt: NOW - 40 * DAY }],
      ['t3', { name: 'Sana', email: 't3@x.com' }],
      ['p1', { name: 'P One', email: 'p1@x.com', lastActiveAt: NOW - 2 * DAY }],
      ['p2', { name: 'P Two', email: 'p2@x.com' }],
    ]),
    homework: [
      { classId: 'c1', createdAt: NOW - 20 * DAY, evaluated: true },
      { classId: 'c1', createdAt: NOW - 15 * DAY, evaluated: false },
      { classId: 'c1', createdAt: NOW - 10 * DAY, evaluated: false },
      // Too new to expect an evaluation.
      { classId: 'c1', createdAt: NOW - 2 * DAY, evaluated: false },
      // Given before the window, but in the week the evaluation figure looks back over.
      { classId: 'c1', createdAt: NOW - 33 * DAY, evaluated: true },
      // Too old for either.
      { classId: 'c1', createdAt: NOW - 40 * DAY, evaluated: false },
    ],
    attendance: [
      { classId: 'c1', day: '2026-12-10' },
      { classId: 'c1', day: '2026-12-10' },
      { classId: 'c1', day: '2026-12-17' },
    ],
    schedules: [
      {
        orgId: 'org1',
        teacherId: 't1',
        shifts: [
          { id: 'a', date: '2026-12-15' },
          { id: 'b', date: '2026-12-16' },
          { id: 'c', date: '2026-12-18' }, // today: not yet missed
          { id: 'old', date: '2026-10-01' }, // before the window
        ],
      },
    ],
    timeEntries: [{ orgId: 'org1', teacherId: 't1', shiftId: 'a', date: '2026-12-15', workedMinutes: 90 }],
    ...over,
  };
}

const org = (i = input()) => summarizeActivity(i).find((s) => s.id === 'org1')!;

describe('who sees activity', () => {
  it('is super-admins only', () => {
    expect(can('super-admin', 'activity:read')).toBe(true);
    expect(can('org-admin', 'activity:read')).toBe(false);
    expect(can('teacher', 'activity:read')).toBe(false);
  });
});

describe('parseWindow', () => {
  it('accepts only the offered periods', () => {
    expect(parseWindow('7')).toBe(7);
    expect(parseWindow('90')).toBe(90);
    expect(parseWindow('31')).toBe(30);
    expect(parseWindow(undefined)).toBe(30);
  });
});

describe('dayIn', () => {
  it('falls back to the server calendar for a timezone it does not know', () => {
    expect(dayIn(NOW, 'Not/AZone')).toBe(dayIn(NOW));
  });

  it('uses the timezone given', () => {
    const lateEvening = Date.parse('2026-12-18T03:00:00Z');
    expect(dayIn(lateEvening, 'America/Toronto')).toBe('2026-12-17');
    expect(dayIn(lateEvening, 'UTC')).toBe('2026-12-18');
  });
});

describe('summarizeActivity', () => {
  it('splits classes into their organization and the independent ones', () => {
    const scopes = summarizeActivity(input());
    expect(scopes.map((s) => s.id)).toEqual(['org1', INDEPENDENT]);
    expect(scopes[1].classes.map((c) => c.id)).toEqual(['solo']);
  });

  it('counts a class whose organization was deleted as independent', () => {
    const scopes = summarizeActivity(input({ orgs: [] }));
    expect(scopes.map((s) => s.id)).toEqual([INDEPENDENT]);
    expect(scopes[0].classes).toHaveLength(3);
  });

  it('counts a student in two classes once', () => {
    const s = org();
    expect(s.students).toBe(2);
    expect(s.studentsAdded).toBe(1);
  });

  it('counts attendance days, not records', () => {
    const hifz = org().classes.find((c) => c.id === 'c1')!;
    expect(hifz.attendanceDays).toBe(2);
    expect(hifz.lastAttendanceDay).toBe('2026-12-17');
  });

  it('judges evaluation only on homework over a week old', () => {
    const hifz = org().classes.find((c) => c.id === 'c1')!;
    expect(hifz.homeworkGiven).toBe(4);
    expect(hifz.homeworkOld).toBe(4);
    expect(hifz.homeworkOldEvaluated).toBe(2);
  });

  it('still judges evaluation in a 7-day window', () => {
    const hifz = org(input({ days: 7 })).classes.find((c) => c.id === 'c1')!;
    expect(hifz.homeworkGiven).toBe(1);
    expect(hifz.homeworkOld).toBe(1); // the one from 10 days ago
  });

  it('lists school admins and teachers once each, with their roles', () => {
    const people = org().people;
    expect(people.map((p) => [p.name, p.roles])).toEqual([
      ['Ada Admin', ['School admin']],
      ['Tariq', ['Teacher']],
      ['Zainab', ['Teacher']],
    ]);
    expect(people.find((p) => p.uid === 't2')!.classNames).toEqual(['Hifz', 'Nazra']);
    expect(org().peopleActiveLast7).toBe(2);
  });

  it('counts parents, invites and students with no parent', () => {
    expect(org().parents).toEqual({
      linked: 2,
      activeLast7: 1,
      activeInWindow: 1,
      neverSignedIn: 1,
      pendingInvites: 1,
      studentsWithoutParent: 0,
    });
    const solo = summarizeActivity(input()).find((s) => s.id === INDEPENDENT)!;
    expect(solo.parents.studentsWithoutParent).toBe(1);
    expect(solo.parents.pendingInvites).toBe(1);
  });

  it('counts past shifts in the window, started ones, and upcoming ones', () => {
    expect(org().timekeeping).toEqual({
      enabled: true,
      shiftsPast: 2,
      shiftsStarted: 1,
      shiftsUpcoming: 1,
      minutesWorked: 90,
    });
  });

  it('has no timekeeping for an org that never set it up', () => {
    expect(org(input({ timekeeping: new Map() })).timekeeping).toBeNull();
  });
});

describe('pending parent invites', () => {
  it('does not count a sibling entry for a parent who already joined', () => {
    const students = new Map(input().students);
    students.set('s1', { parentUserIds: ['p1'], pendingParentEmails: ['P1@x.com'], createdAt: NOW });
    expect(org(input({ students })).parents.pendingInvites).toBe(1); // only s2's
  });
});

describe('gaps', () => {
  const texts = (i = input()) => org(i).gaps.map((g) => g.text);

  it('flags a class with students and no attendance', () => {
    expect(texts()).toContain('Nazra: no attendance marked in the last 30 days (1 student).');
  });

  it('flags homework mostly left unevaluated', () => {
    expect(texts()).toContain("Hifz: 2 of 4 homework items given over a week ago haven't been evaluated.");
  });

  it('flags shifts never started, but not today', () => {
    expect(texts()).toContain('1 of 2 past shifts in the last 30 days was never started.');
  });

  it('flags timekeeping turned on with nothing scheduled', () => {
    expect(texts(input({ schedules: [], timeEntries: [] }))).toContain(
      'Timekeeping is on, but no shifts are scheduled in the last 30 days or ahead.'
    );
  });

  it('flags staff who went quiet or never signed in', () => {
    expect(texts()).toContain('Not active in the last 30 days: Zainab.');
    const solo = summarizeActivity(input()).find((s) => s.id === INDEPENDENT)!;
    expect(solo.gaps.map((g) => g.text)).toContain('Never signed in: Sana.');
  });

  it('skips classes with no students', () => {
    const empty = input({ enrollments: [] });
    expect(texts(empty).some((t) => t.startsWith('Hifz') || t.startsWith('Nazra'))).toBe(false);
  });
});
