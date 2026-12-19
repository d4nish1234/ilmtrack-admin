/**
 * How active each organization is, worked out from records ilmTrack already
 * keeps. Pure: the loader (src/lib/data/activity.ts) reads Firestore and Auth
 * and hands everything over as plain values, so this can be tested without
 * the emulator.
 *
 * Nothing here is tracked specially. Teacher work is counted from the records
 * it leaves (attendance, homework, students, shifts); "last active" comes from
 * Firebase Auth's own sign-in and token-refresh times. What people open or
 * abandon in the app isn't recorded anywhere yet (../ilmTrack/todo.md,
 * "Usage events").
 *
 * Records name the class, not the person who made them (`teacherId` is the
 * class owner), so work is counted per class, never per teacher.
 */

export const ACTIVITY_WINDOWS = [7, 30, 90] as const;
export type ActivityWindow = (typeof ACTIVITY_WINDOWS)[number];
export const DEFAULT_WINDOW: ActivityWindow = 30;

/** The `?days=` parameter, or the default when it is missing or not one we offer. */
export function parseWindow(value: string | undefined): ActivityWindow {
  const n = Number(value);
  return (ACTIVITY_WINDOWS as readonly number[]).includes(n) ? (n as ActivityWindow) : DEFAULT_WINDOW;
}

/** The scope id for classes that belong to no organization. */
export const INDEPENDENT = 'independent';

const DAY_MS = 86_400_000;
/** Homework younger than this isn't expected to be evaluated yet. */
export const EVALUATION_GRACE_DAYS = 7;

export interface ActivityInput {
  now: number;
  days: number;
  orgs: Array<{ id: string; name: string; memberUserIds: string[] }>;
  /** orgId -> timekeeping settings, for orgs that have a timekeeping document. */
  timekeeping: Map<string, { enabled: boolean; timezone: string | null }>;
  classes: Array<{ id: string; name: string; orgId?: string; teacherId: string; coTeacherIds: string[] }>;
  /** Active enrolments only: how the app decides who is in a class. */
  enrollments: Array<{ studentId: string; classId: string }>;
  students: Map<string, { parentUserIds: string[]; pendingParentEmails: string[]; createdAt: number }>;
  people: Map<string, { name: string; email: string; lastActiveAt?: number; lastSignInAt?: number }>;
  /**
   * Homework created in the window, plus the EVALUATION_GRACE_DAYS before it,
   * so evaluation can be judged on a full window's worth of homework that is
   * old enough to have been evaluated (otherwise a 7-day window has none).
   */
  homework: Array<{ classId: string; createdAt: number; evaluated: boolean }>;
  /** Attendance created in the window; `day` is the attendance date, 'yyyy-MM-dd'. */
  attendance: Array<{ classId: string; day: string }>;
  /** Weekly schedules from the week before the window onwards. */
  schedules: Array<{ orgId: string; teacherId: string; shifts: Array<{ id: string; date: string }> }>;
  /** Time entries from the window onwards. */
  timeEntries: Array<{ orgId: string; teacherId: string; shiftId: string; date: string; workedMinutes?: number }>;
}

export interface ClassActivity {
  id: string;
  name: string;
  teacherNames: string[];
  students: number;
  /** Distinct dates attendance was marked for. */
  attendanceDays: number;
  lastAttendanceDay?: string;
  homeworkGiven: number;
  /** Homework given more than EVALUATION_GRACE_DAYS ago, and how much of it was evaluated. */
  homeworkOld: number;
  homeworkOldEvaluated: number;
}

export interface PersonActivity {
  uid: string;
  name: string;
  email: string;
  roles: Array<'School admin' | 'Teacher'>;
  classNames: string[];
  lastActiveAt?: number;
  lastSignInAt?: number;
}

export interface ParentActivity {
  /** Parent accounts linked to a student here. */
  linked: number;
  activeLast7: number;
  activeInWindow: number;
  neverSignedIn: number;
  /** Parent emails invited but not yet joined. */
  pendingInvites: number;
  /** Students with no parent account linked. */
  studentsWithoutParent: number;
}

export interface TimekeepingActivity {
  enabled: boolean;
  /** Shifts in the window dated before today, in the org's timezone. */
  shiftsPast: number;
  shiftsStarted: number;
  shiftsUpcoming: number;
  minutesWorked: number;
}

export interface Gap {
  level: 'warn' | 'info';
  text: string;
}

export interface ScopeActivity {
  id: string;
  name: string;
  isOrg: boolean;
  classes: ClassActivity[];
  students: number;
  studentsAdded: number;
  /** School admins and teachers here. */
  people: PersonActivity[];
  /** How many of them used the app in the last 7 days. */
  peopleActiveLast7: number;
  parents: ParentActivity;
  attendanceDays: number;
  homeworkGiven: number;
  homeworkOld: number;
  homeworkOldEvaluated: number;
  /** Null for orgs that never set timekeeping up, and for independent classes. */
  timekeeping: TimekeepingActivity | null;
  gaps: Gap[];
}

/** 'yyyy-MM-dd' for an instant, on a timezone's calendar (the server's when none). */
export function dayIn(at: number, timeZone?: string | null): string {
  const format = (tz: string | undefined) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  try {
    return format(timeZone || undefined);
  } catch {
    // A timezone Intl doesn't know: count on the server's calendar rather than fail the page.
    return format(undefined);
  }
}

const isActiveSince = (p: { lastActiveAt?: number } | undefined, since: number) =>
  p?.lastActiveAt !== undefined && p.lastActiveAt >= since;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function listNames(names: string[]): string {
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
}

/** Every organization, then the independent classes if there are any. */
export function summarizeActivity(input: ActivityInput): ScopeActivity[] {
  const scopes: ScopeActivity[] = [...input.orgs]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((org) =>
      summarizeScope(input, {
        id: org.id,
        name: org.name,
        isOrg: true,
        adminIds: org.memberUserIds,
        classes: input.classes.filter((c) => c.orgId === org.id),
      })
    );

  const knownOrgs = new Set(input.orgs.map((o) => o.id));
  // A class whose orgId points at a deleted organization belongs to nobody, so
  // it is counted with the independent ones rather than lost.
  const independent = input.classes.filter((c) => !c.orgId || !knownOrgs.has(c.orgId));
  if (independent.length > 0) {
    scopes.push(
      summarizeScope(input, {
        id: INDEPENDENT,
        name: 'Independent classes',
        isOrg: false,
        adminIds: [],
        classes: independent,
      })
    );
  }
  return scopes;
}

function summarizeScope(
  input: ActivityInput,
  scope: { id: string; name: string; isOrg: boolean; adminIds: string[]; classes: ActivityInput['classes'] }
): ScopeActivity {
  const { now, days } = input;
  const since = now - days * DAY_MS;
  const week = now - 7 * DAY_MS;
  const graceCutoff = now - EVALUATION_GRACE_DAYS * DAY_MS;
  const classIds = new Set(scope.classes.map((c) => c.id));
  const nameOf = (uid: string) => input.people.get(uid)?.name ?? '(unknown account)';

  // Students, by class and overall (a student in two classes here counts once).
  const studentsByClass = new Map<string, Set<string>>();
  for (const e of input.enrollments) {
    if (!classIds.has(e.classId)) continue;
    if (!studentsByClass.has(e.classId)) studentsByClass.set(e.classId, new Set());
    studentsByClass.get(e.classId)!.add(e.studentId);
  }
  const studentIds = new Set([...studentsByClass.values()].flatMap((s) => [...s]));

  // Per class.
  const classes: ClassActivity[] = scope.classes
    .map((c) => {
      const days = [...new Set(input.attendance.filter((a) => a.classId === c.id).map((a) => a.day))].sort();
      const all = input.homework.filter((h) => h.classId === c.id);
      const hw = all.filter((h) => h.createdAt >= since);
      // Old enough to have been evaluated: the window, moved back by the grace period.
      const old = all.filter((h) => h.createdAt < graceCutoff && h.createdAt >= since - EVALUATION_GRACE_DAYS * DAY_MS);
      return {
        id: c.id,
        name: c.name,
        teacherNames: [c.teacherId, ...c.coTeacherIds].map(nameOf),
        students: studentsByClass.get(c.id)?.size ?? 0,
        attendanceDays: days.length,
        lastAttendanceDay: days.at(-1),
        homeworkGiven: hw.length,
        homeworkOld: old.length,
        homeworkOldEvaluated: old.filter((h) => h.evaluated).length,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // People: school admins and everyone who teaches here.
  const roles = new Map<string, Set<PersonActivity['roles'][number]>>();
  const taught = new Map<string, string[]>();
  const addRole = (uid: string, role: PersonActivity['roles'][number]) => {
    if (!roles.has(uid)) roles.set(uid, new Set());
    roles.get(uid)!.add(role);
  };
  for (const uid of scope.adminIds) addRole(uid, 'School admin');
  for (const c of scope.classes) {
    for (const uid of [c.teacherId, ...c.coTeacherIds]) {
      addRole(uid, 'Teacher');
      taught.set(uid, [...(taught.get(uid) ?? []), c.name]);
    }
  }
  const people: PersonActivity[] = [...roles.entries()]
    .map(([uid, r]) => {
      const p = input.people.get(uid);
      return {
        uid,
        name: p?.name ?? '(unknown account)',
        email: p?.email ?? '',
        roles: (['School admin', 'Teacher'] as const).filter((x) => r.has(x)),
        classNames: (taught.get(uid) ?? []).sort(),
        lastActiveAt: p?.lastActiveAt,
        lastSignInAt: p?.lastSignInAt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  // Parents.
  const parentIds = new Set<string>();
  const pendingEmails = new Set<string>();
  let studentsWithoutParent = 0;
  let studentsAdded = 0;
  for (const id of studentIds) {
    const s = input.students.get(id);
    if (!s) continue;
    for (const uid of s.parentUserIds) parentIds.add(uid);
    for (const email of s.pendingParentEmails) pendingEmails.add(email.toLowerCase());
    if (s.parentUserIds.length === 0) studentsWithoutParent++;
    if (s.createdAt >= since) studentsAdded++;
  }
  const parentList = [...parentIds].map((uid) => input.people.get(uid));
  // A parent who joined through one child may still be unlinked on a sibling's
  // record; they have joined, so that isn't an invite waiting.
  for (const p of parentList) if (p?.email) pendingEmails.delete(p.email.toLowerCase());
  const parents: ParentActivity = {
    linked: parentIds.size,
    activeLast7: parentList.filter((p) => isActiveSince(p, week)).length,
    activeInWindow: parentList.filter((p) => isActiveSince(p, since)).length,
    neverSignedIn: parentList.filter((p) => p?.lastActiveAt === undefined).length,
    pendingInvites: pendingEmails.size,
    studentsWithoutParent,
  };

  // Timekeeping, on the organization's own calendar.
  const tk = scope.isOrg ? input.timekeeping.get(scope.id) : undefined;
  let timekeeping: TimekeepingActivity | null = null;
  if (tk) {
    const today = dayIn(now, tk.timezone);
    const firstDay = dayIn(since, tk.timezone);
    const entries = input.timeEntries.filter((e) => e.orgId === scope.id);
    const started = new Set(entries.map((e) => `${e.teacherId}_${e.date}_${e.shiftId}`));
    let shiftsPast = 0;
    let shiftsStarted = 0;
    let shiftsUpcoming = 0;
    for (const week of input.schedules) {
      if (week.orgId !== scope.id) continue;
      for (const shift of week.shifts) {
        if (shift.date >= today) shiftsUpcoming++;
        else if (shift.date >= firstDay) {
          shiftsPast++;
          if (started.has(`${week.teacherId}_${shift.date}_${shift.id}`)) shiftsStarted++;
        }
      }
    }
    timekeeping = {
      enabled: tk.enabled,
      shiftsPast,
      shiftsStarted,
      shiftsUpcoming,
      minutesWorked: entries
        .filter((e) => e.date >= firstDay && e.date <= today)
        .reduce((sum, e) => sum + (e.workedMinutes ?? 0), 0),
    };
  }

  const summary: ScopeActivity = {
    id: scope.id,
    name: scope.name,
    isOrg: scope.isOrg,
    classes,
    students: studentIds.size,
    studentsAdded,
    people,
    peopleActiveLast7: people.filter((p) => isActiveSince(p, week)).length,
    parents,
    attendanceDays: classes.reduce((n, c) => n + c.attendanceDays, 0),
    homeworkGiven: classes.reduce((n, c) => n + c.homeworkGiven, 0),
    homeworkOld: classes.reduce((n, c) => n + c.homeworkOld, 0),
    homeworkOldEvaluated: classes.reduce((n, c) => n + c.homeworkOldEvaluated, 0),
    timekeeping,
    gaps: [],
  };
  summary.gaps = findGaps(summary, days, since);
  return summary;
}

/**
 * Things worth asking about. Each is a question for the people involved, not a
 * verdict: a teacher may evaluate in person, or a class may be on a break.
 */
function findGaps(s: ScopeActivity, days: number, since: number): Gap[] {
  const gaps: Gap[] = [];
  const period = `in the last ${days} days`;

  for (const c of s.classes) {
    if (c.students === 0) continue;
    if (c.attendanceDays === 0) {
      gaps.push({ level: 'warn', text: `${c.name}: no attendance marked ${period} (${plural(c.students, 'student')}).` });
    }
    if (c.homeworkGiven === 0) {
      gaps.push({ level: 'info', text: `${c.name}: no homework given ${period}.` });
    }
    const waiting = c.homeworkOld - c.homeworkOldEvaluated;
    if (c.homeworkOld > 0 && waiting * 2 >= c.homeworkOld) {
      gaps.push({
        level: 'warn',
        text: `${c.name}: ${waiting} of ${plural(c.homeworkOld, 'homework item')} given over a week ago ${waiting === 1 ? "hasn't" : "haven't"} been evaluated.`,
      });
    }
  }

  const tk = s.timekeeping;
  if (tk?.enabled) {
    if (tk.shiftsPast === 0 && tk.shiftsUpcoming === 0) {
      gaps.push({ level: 'warn', text: `Timekeeping is on, but no shifts are scheduled ${period} or ahead.` });
    }
    const missed = tk.shiftsPast - tk.shiftsStarted;
    if (missed > 0) {
      gaps.push({ level: 'warn', text: `${missed} of ${plural(tk.shiftsPast, 'past shift')} ${period} ${missed === 1 ? 'was' : 'were'} never started.` });
    }
  }

  const neverSignedIn = s.people.filter((p) => p.lastActiveAt === undefined).map((p) => p.name);
  const quiet = s.people
    .filter((p) => p.lastActiveAt !== undefined && p.lastActiveAt < since)
    .map((p) => p.name);
  if (quiet.length > 0) {
    gaps.push({ level: 'warn', text: `Not active ${period}: ${listNames(quiet)}.` });
  }
  if (neverSignedIn.length > 0) {
    gaps.push({ level: 'warn', text: `Never signed in: ${listNames(neverSignedIn)}.` });
  }

  const p = s.parents;
  if (p.linked > 0 && p.activeInWindow * 2 < p.linked) {
    gaps.push({ level: 'info', text: `Only ${p.activeInWindow} of ${plural(p.linked, 'linked parent')} used the app ${period}.` });
  }
  if (p.pendingInvites > 0) {
    gaps.push({ level: 'info', text: `${plural(p.pendingInvites, 'parent invite')} not accepted yet.` });
  }
  if (p.studentsWithoutParent > 0) {
    gaps.push({ level: 'info', text: `${plural(p.studentsWithoutParent, 'student')} with no parent on the app.` });
  }
  return gaps;
}
