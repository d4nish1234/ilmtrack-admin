import 'server-only';

import type { Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { EVALUATION_GRACE_DAYS, dayIn, summarizeActivity, type ActivityInput, type ScopeActivity } from '@/lib/activity/summarize';
import type { Attendance, Class, Homework, Organization, Student, User } from '@/types';

/**
 * Reads what the activity page counts, for every organization at once. The
 * counting itself is in src/lib/activity/summarize.ts.
 *
 * Every read is either a whole small collection or one single-field range
 * (`createdAt`, `weekStart`, `date`), which Firestore indexes by itself, so
 * this needs no composite index. At the current scale (about 13 classes and
 * 66 students) that is a handful of reads per page view by one super-admin.
 */

const DAY_MS = 86_400_000;

const millis = (t: Timestamp | undefined): number => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);

const parseTime = (s: string | null | undefined): number | undefined => {
  if (!s) return undefined;
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? undefined : ms;
};

/** Every Auth account's last sign-in and last token refresh (roughly, last use of the app). */
async function authTimes(): Promise<Map<string, { email: string; lastActiveAt?: number; lastSignInAt?: number }>> {
  const out = new Map<string, { email: string; lastActiveAt?: number; lastSignInAt?: number }>();
  let pageToken: string | undefined;
  do {
    const page = await getAdminAuth().listUsers(1000, pageToken);
    for (const u of page.users) {
      const signIn = parseTime(u.metadata.lastSignInTime);
      const refresh = parseTime(u.metadata.lastRefreshTime);
      const active = Math.max(signIn ?? -Infinity, refresh ?? -Infinity);
      out.set(u.uid, {
        email: u.email ?? '',
        lastSignInAt: signIn,
        lastActiveAt: Number.isFinite(active) ? active : undefined,
      });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return out;
}

export async function loadActivity(days: number, now = Date.now()): Promise<{ now: number; scopes: ScopeActivity[] }> {
  const db = getAdminDb();
  const since = now - days * DAY_MS;
  // A day of slack either side of the window for the wall-clock date strings,
  // whose timezone is the organization's; summarize() trims to the exact days.
  const firstWeek = dayIn(since - 8 * DAY_MS);
  const firstDay = dayIn(since - DAY_MS);
  const sinceTs = new Date(since);

  const [orgsSnap, tkSnap, classesSnap, enrolSnap, studentsSnap, usersSnap, hwSnap, attSnap, schedSnap, entriesSnap, auth] =
    await Promise.all([
      db.collection('organizations').select('name', 'memberUserIds').get(),
      db.collection('timekeeping').select('enabled', 'timezone').get(),
      db.collection('classes').select('name', 'orgId', 'teacherId', 'admins').get(),
      db.collection('enrollments').where('active', '==', true).select('studentId', 'classId').get(),
      db.collection('students').select('parents', 'parentUserIds', 'createdAt').get(),
      db.collection('users').select('firstName', 'lastName', 'email').get(),
      db.collection('homework').where('createdAt', '>=', new Date(since - EVALUATION_GRACE_DAYS * DAY_MS)).select('classId', 'createdAt', 'status', 'evaluation').get(),
      db.collection('attendance').where('createdAt', '>=', sinceTs).select('classId', 'date').get(),
      db.collection('schedules').where('weekStart', '>=', firstWeek).select('orgId', 'teacherId', 'shifts').get(),
      db.collection('timeEntries').where('date', '>=', firstDay).select('orgId', 'teacherId', 'shiftId', 'date', 'workedMinutes').get(),
      authTimes(),
    ]);

  const timekeeping: ActivityInput['timekeeping'] = new Map(
    tkSnap.docs.map((d) => [d.id, { enabled: d.get('enabled') === true, timezone: d.get('timezone') ?? null }])
  );

  const classes = classesSnap.docs.map((d) => {
    const c = d.data() as Class;
    return {
      id: d.id,
      name: c.name || '(no name)',
      orgId: c.orgId || undefined,
      teacherId: c.teacherId,
      // Accepted co-teachers only: a pending invite can't do anything yet.
      coTeacherIds: (c.admins || [])
        .filter((a) => a.userId && a.inviteStatus === 'accepted' && a.userId !== c.teacherId)
        .map((a) => a.userId!),
    };
  });

  // Attendance dates are counted on the class's organization calendar.
  const orgOfClass = new Map(classes.map((c) => [c.id, c.orgId]));
  const tzOfClass = (classId: string) => timekeeping.get(orgOfClass.get(classId) ?? '')?.timezone ?? null;

  const people: ActivityInput['people'] = new Map();
  for (const d of usersSnap.docs) {
    const u = d.data() as Pick<User, 'firstName' | 'lastName' | 'email'>;
    const a = auth.get(d.id);
    people.set(d.id, {
      name: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email || a?.email || '(no name)',
      email: u.email || a?.email || '',
      lastActiveAt: a?.lastActiveAt,
      lastSignInAt: a?.lastSignInAt,
    });
  }
  // An account with no profile document (an org admin added by email, say) still has Auth times.
  for (const [uid, a] of auth) {
    if (!people.has(uid)) people.set(uid, { name: a.email || '(no name)', ...a });
  }

  const scopes = summarizeActivity({
    now,
    days,
    orgs: orgsSnap.docs.map((d) => ({
      id: d.id,
      name: (d.data() as Organization).name || '(no name)',
      memberUserIds: (d.data() as Organization).memberUserIds || [],
    })),
    timekeeping,
    classes,
    enrollments: enrolSnap.docs.map((d) => ({ studentId: d.get('studentId'), classId: d.get('classId') })),
    students: new Map(
      studentsSnap.docs.map((d) => {
        const s = d.data() as Pick<Student, 'parents' | 'parentUserIds' | 'createdAt'>;
        return [
          d.id,
          {
            parentUserIds: s.parentUserIds || [],
            pendingParentEmails: (s.parents || [])
              .filter((p) => !p.userId && p.inviteStatus !== 'accepted' && p.email)
              .map((p) => p.email),
            createdAt: millis(s.createdAt),
          },
        ];
      })
    ),
    people,
    homework: hwSnap.docs.map((d) => {
      const h = d.data() as Pick<Homework, 'classId' | 'createdAt' | 'status' | 'evaluation'>;
      // The app's Evaluate sheet sets the stars and moves the status off 'assigned' together.
      return { classId: h.classId, createdAt: millis(h.createdAt), evaluated: h.status !== 'assigned' || h.evaluation != null };
    }),
    attendance: attSnap.docs.map((d) => {
      const a = d.data() as Pick<Attendance, 'classId' | 'date'>;
      return { classId: a.classId, day: dayIn(millis(a.date), tzOfClass(a.classId)) };
    }),
    schedules: schedSnap.docs.map((d) => ({
      orgId: d.get('orgId'),
      teacherId: d.get('teacherId'),
      shifts: ((d.get('shifts') as Array<{ id: string; date: string }> | undefined) || []).map((s) => ({ id: s.id, date: s.date })),
    })),
    timeEntries: entriesSnap.docs.map((d) => ({
      orgId: d.get('orgId'),
      teacherId: d.get('teacherId'),
      shiftId: d.get('shiftId'),
      date: d.get('date'),
      workedMinutes: d.get('workedMinutes'),
    })),
  });
  return { now, scopes };
}
