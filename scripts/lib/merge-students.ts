/**
 * Merge two records of one child: `keepId` stays, and `dropId`'s classes,
 * homework, attendance, invites and parents move onto it. See
 * scripts/merge-students.ts for how to run it.
 *
 * Built to be re-run: every write sets an absolute value, and the dropped
 * student goes last, so an interrupted merge is finished by running it again.
 * `onBackup` gets everything undoMerge() needs before the first write.
 *
 * What ilmTrack's triggers do meanwhile: writing an enrolment runs
 * syncStudentClasses, which works out the same class fields as here. Updating
 * an invite or homework sends nothing; *creating* one would, so undo marks the
 * invites it puts back as already emailed.
 */
import { FieldValue, Timestamp, type DocumentData, type Firestore, type Query } from 'firebase-admin/firestore';
import { studentIdsInClass } from '@/lib/data/roster';
import type { Class, Parent, Student } from '@/types';

const BATCH_LIMIT = 450;
const RECORDS = ['homework', 'attendance'] as const;
/** The app's Parents screen and Add Student allow two. */
const MAX_PARENTS = 2;
const PLACEMENT = ['classId', 'classIds', 'teacherId', 'invitedTeacherIds', 'parents', 'parentUserIds'] as const;

export class MergeError extends Error {}

export interface MergeInput {
  keepId: string;
  dropId: string;
  /** Parent emails to leave off the merged record. */
  leaveOut?: string[];
}

interface Saved {
  path: string;
  data: DocumentData;
}

export interface MergeBackup {
  keepId: string;
  dropId: string;
  savedAt: string;
  docs: Saved[];
  /** Parent accounts, and which of the two students each one had. */
  users: { uid: string; hadKeep: boolean; hadDrop: boolean }[];
}

export interface MergePlan {
  keepName: string;
  dropName: string;
  classes: { id: string; name: string; studentCount: number }[];
  joins: string[];
  homework: number;
  attendance: number;
  parents: Parent[];
  problems: string[];
}

const email = (value?: string) => (value ?? '').trim().toLowerCase();
const name = (s: Student) => `${s.firstName} ${s.lastName}`.replace(/\s+/g, ' ').trim();
const unique = <T>(items: (T | undefined | null | '')[]) => [...new Set(items.filter((i): i is T => !!i))];
const teachersOf = (c: Class) =>
  unique([c.teacherId, ...(c.admins ?? []).filter((a) => a.inviteStatus === 'accepted').map((a) => a.userId)]);
const day = (t: unknown) => (t instanceof Timestamp ? t.toDate().toDateString() : '');

/**
 * Keep's parents as they are (a mum and dad may share an email), then drop's
 * whose email isn't there yet. The same email in both is one parent, linked
 * if either was.
 */
function mergeParents(keep: Student, drop: Student, leaveOut: string[]): Parent[] {
  const wanted = (s: Student) => (s.parents ?? []).filter((p) => !leaveOut.includes(email(p.email)));
  const theirs = wanted(drop);
  const mine = wanted(keep).map((p) => {
    const linked = theirs.find((t) => t.userId && email(t.email) === email(p.email));
    return !p.userId && linked ? { ...p, userId: linked.userId, inviteStatus: linked.inviteStatus } : p;
  });
  return [...mine, ...theirs.filter((t) => !mine.some((p) => email(p.email) === email(t.email)))];
}

async function load(db: Firestore, { keepId, dropId, leaveOut = [] }: MergeInput) {
  if (keepId === dropId) throw new MergeError('Those are the same record.');
  const of = (collection: string, id: string) => db.collection(collection).where('studentId', '==', id).get();
  const [keepSnap, dropSnap] = await db.getAll(db.doc(`students/${keepId}`), db.doc(`students/${dropId}`));
  if (!keepSnap.exists) throw new MergeError(`No student ${keepId}.`);
  if (!dropSnap.exists) throw new MergeError(`No student ${dropId}. Already merged?`);

  const [keepEnrol, dropEnrol, keepInvites, dropInvites, keepHw, dropHw, keepAtt, dropAtt] = await Promise.all(
    ['enrollments', 'invites', ...RECORDS].flatMap((c) => [of(c, keepId), of(c, dropId)])
  );
  const keep = { ...(keepSnap.data() as Student), id: keepId };
  const drop = { ...(dropSnap.data() as Student), id: dropId };

  const activeIn = (snap: typeof keepEnrol, s: Student) =>
    unique([...snap.docs.filter((d) => d.data().active).map((d) => d.data().classId as string), s.classId]);
  const keepIn = activeIn(keepEnrol, keep);
  const dropIn = activeIn(dropEnrol, drop);
  const ids = unique([...keepIn, ...dropIn]);
  const classes = new Map(
    (ids.length ? await db.getAll(...ids.map((id) => db.doc(`classes/${id}`))) : [])
      .filter((c) => c.exists)
      .map((c) => [c.id, { ...(c.data() as Class & { orgId?: string }), id: c.id }])
  );

  const parents = mergeParents(keep, drop, leaveOut.map(email));
  const everyParent = [...(keep.parents ?? []), ...(drop.parents ?? [])];
  const leftOutUids = everyParent.filter((p) => leaveOut.map(email).includes(email(p.email))).map((p) => p.userId);
  const allUids = unique([...everyParent.map((p) => p.userId), ...(keep.parentUserIds ?? []), ...(drop.parentUserIds ?? [])]);
  const uids = allUids.filter((u) => !leftOutUids.includes(u));

  const problems: string[] = [];
  if (classes.size === 0) problems.push('Neither record is in a class that still exists.');
  if (parents.length > MAX_PARENTS) {
    problems.push(
      `Together they have ${parents.length} parents and the app allows ${MAX_PARENTS}. Leave one out with --leave-out: ${parents.map((p) => p.email).join(', ')}`
    );
  }
  for (const e of leaveOut) {
    if (!everyParent.some((p) => email(p.email) === email(e))) problems.push(`Neither record has a parent ${e}.`);
  }
  if (parents.length === 0) problems.push('That would leave the child with no parent.');
  const orgs = (list: string[]) => unique(list.map((id) => classes.get(id)?.orgId));
  const [a, b] = [orgs(keepIn), orgs(dropIn)];
  if (a.length && b.length && !a.some((o) => b.includes(o))) {
    problems.push('They are at different schools. Each school keeps its own record.');
  }
  const taken = new Set(keepAtt.docs.map((d) => `${d.data().classId} ${day(d.data().date)}`));
  const clash = dropAtt.docs.filter((d) => taken.has(`${d.data().classId} ${day(d.data().date)}`));
  if (clash.length > 0) {
    problems.push(`Both have attendance in the same class on: ${clash.map((d) => day(d.data().date)).join(', ')}. Delete one of each first.`);
  }

  return {
    keep, drop, keepSnap, dropSnap, keepEnrol, dropEnrol, keepInvites, dropInvites, classes, parents, uids, allUids, problems,
    keepIn, dropIn, records: { keep: [...keepHw.docs, ...keepAtt.docs], drop: [...dropHw.docs, ...dropAtt.docs] },
    counts: { homework: dropHw.size, attendance: dropAtt.size },
  };
}

/** What a merge would do. Writes nothing. */
export async function planMerge(db: Firestore, input: MergeInput): Promise<MergePlan> {
  const l = await load(db, input);
  return {
    keepName: name(l.keep),
    dropName: name(l.drop),
    classes: [...l.classes.values()].map((c) => ({ id: c.id, name: c.name, studentCount: c.studentCount })),
    joins: [...l.classes.keys()].filter((id) => !l.keepIn.includes(id)),
    ...l.counts,
    parents: l.parents,
    problems: l.problems,
  };
}

async function inBatches<T>(db: Firestore, items: T[], write: (batch: FirebaseFirestore.WriteBatch, item: T) => void) {
  for (let i = 0; i < items.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const item of items.slice(i, i + BATCH_LIMIT)) write(batch, item);
    await batch.commit();
  }
}

/** Counted, not adjusted, so it can't drift. */
async function recount(db: Firestore, classIds: string[]) {
  for (const id of classIds) {
    const ref = db.doc(`classes/${id}`);
    await db.runTransaction(async (t) => {
      if (!(await t.get(ref)).exists) return;
      const students = await studentIdsInClass(db, id, (q: Query) => t.get(q));
      t.update(ref, { studentCount: students.length });
    });
  }
}

export async function mergeStudents(
  db: Firestore,
  input: MergeInput,
  onBackup: (backup: MergeBackup) => void | Promise<void>
): Promise<MergePlan> {
  const { keepId, dropId } = input;
  const l = await load(db, input);
  const plan = await planMerge(db, input);
  if (l.problems.length > 0) throw new MergeError(l.problems.join('\n'));

  const users = l.allUids.length ? await db.getAll(...l.allUids.map((u) => db.doc(`users/${u}`))) : [];
  await onBackup({
    keepId,
    dropId,
    savedAt: new Date().toISOString(),
    docs: [
      l.keepSnap, l.dropSnap, ...l.keepEnrol.docs, ...l.dropEnrol.docs, ...l.keepInvites.docs, ...l.dropInvites.docs,
      ...l.records.keep, ...l.records.drop,
    ].map((d) => ({ path: d.ref.path, data: d.data()! })),
    users: users.filter((u) => u.exists).map((u) => ({
      uid: u.id,
      hadKeep: (u.data()!.studentIds ?? []).includes(keepId),
      hadDrop: (u.data()!.studentIds ?? []).includes(dropId),
    })),
  });

  // 1. The kept student joins the other's classes, and gets both sets of parents.
  const classes = [...l.classes.values()].sort(
    (x, y) => Number(y.id === l.keep.classId) - Number(x.id === l.keep.classId) || x.id.localeCompare(y.id)
  );
  const first = db.batch();
  first.update(l.keepSnap.ref, {
    classId: classes[0].id,
    classIds: classes.map((c) => c.id),
    teacherId: classes[0].teacherId,
    invitedTeacherIds: unique(classes.flatMap(teachersOf)),
    parents: l.parents,
    parentUserIds: l.uids,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const enrolment = (snap: typeof l.keepEnrol, classId: string) =>
    snap.docs.find((d) => d.data().classId === classId && d.data().active)?.data();
  for (const c of classes) {
    const mine = enrolment(l.keepEnrol, c.id);
    const theirs = enrolment(l.dropEnrol, c.id);
    if (mine && !theirs) continue;
    // Quran Mode as that class has it. Where nothing was saved the app falls
    // back to the student's own setting, so a class that had it off says so.
    const mode = mine
      ? mine.surahAyahMode ?? theirs?.surahAyahMode
      : theirs?.surahAyahMode ?? l.dropSnap.data()!.surahAyahMode ?? (l.keepSnap.data()!.surahAyahMode ? false : undefined);
    first.set(db.doc(`enrollments/${keepId}_${c.id}`), {
      ...(mine ?? theirs ?? { joinedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() }),
      studentId: keepId,
      classId: c.id,
      active: true,
      ...(mode === undefined ? {} : { surahAyahMode: mode }),
    });
  }
  await first.commit();

  // 2. Records. Each stays in its own class.
  await inBatches(db, [...l.records.keep, ...l.records.drop], (b, d) =>
    b.update(d.ref, { studentId: keepId, parentUserIds: l.uids })
  );

  // 3. Invites follow, one per parent, and parents' accounts point at one child.
  const invited = new Set<string>();
  const staying = new Set(l.parents.map((p) => email(p.email)));
  const invites = [...l.keepInvites.docs, ...l.dropInvites.docs];
  // An accepted one wins over one still waiting for the same parent.
  invites.sort((x, y) => Number(y.data().status === 'accepted') - Number(x.data().status === 'accepted'));
  await inBatches(db, invites, (b, d) => {
    const to = email(d.data().email);
    if (!staying.has(to) || invited.has(to)) return b.delete(d.ref);
    invited.add(to);
    return b.update(d.ref, { studentId: keepId });
  });
  for (const u of users) {
    if (!u.exists) continue;
    const has = ((u.data()!.studentIds ?? []) as string[]).filter((id) => id !== dropId && id !== keepId);
    await u.ref.update({ studentIds: l.uids.includes(u.id) ? [...has, keepId] : has });
  }

  // 4. Anything a teacher added to the old record since step 2, then the old record.
  for (const collection of RECORDS) {
    const late = await db.collection(collection).where('studentId', '==', dropId).get();
    await inBatches(db, late.docs, (b, d) => b.update(d.ref, { studentId: keepId, parentUserIds: l.uids }));
  }
  const last = db.batch();
  for (const d of l.dropEnrol.docs) last.delete(d.ref);
  last.delete(l.dropSnap.ref);
  await last.commit();
  await recount(db, classes.map((c) => c.id));

  await db.collection('adminAuditLog').add({
    action: 'student.merge',
    actorUid: 'script',
    actorEmail: 'scripts/merge-students.ts',
    studentId: keepId,
    studentName: plan.keepName,
    mergedStudentId: dropId,
    mergedStudentName: plan.dropName,
    moved: l.counts,
    createdAt: FieldValue.serverTimestamp(),
  });
  return plan;
}

/** Put both records back as the backup has them. Safe to re-run. */
export async function undoMerge(db: Firestore, backup: MergeBackup): Promise<void> {
  const { keepId, dropId } = backup;
  const saved = (path: string) => backup.docs.find((d) => d.path === path)?.data;
  const inCollection = (c: string) => backup.docs.filter((d) => d.path.startsWith(`${c}/`));
  const keep = saved(`students/${keepId}`)!;
  const drop = saved(`students/${dropId}`)!;
  const enrolments = inCollection('enrollments');
  const classesOf = (id: string, s: DocumentData) =>
    unique([...enrolments.filter((e) => e.data.studentId === id && e.data.active).map((e) => e.data.classId as string), s.classId as string]);
  const keepIn = classesOf(keepId, keep);
  const dropIn = classesOf(dropId, drop);
  const onlyDrop = dropIn.filter((id) => !keepIn.includes(id));

  if (!(await db.doc(`students/${keepId}`).get()).exists) throw new MergeError(`Student ${keepId} is gone.`);

  // Enrolments with the student: its create trigger writes one only if missing.
  const first = db.batch();
  for (const e of enrolments) first.set(db.doc(e.path), e.data);
  for (const id of onlyDrop) first.delete(db.doc(`enrollments/${keepId}_${id}`));
  first.set(db.doc(`students/${dropId}`), drop);
  // Only what the merge set: a name corrected since then stays.
  first.update(
    db.doc(`students/${keepId}`),
    Object.fromEntries(PLACEMENT.map((f) => [f, keep[f] === undefined ? FieldValue.delete() : keep[f]]))
  );
  await first.commit();

  for (const collection of RECORDS) {
    const before = new Map(inCollection(collection).map((d) => [d.path, d.data]));
    const now = await db.collection(collection).where('studentId', 'in', [keepId, dropId]).get();
    await inBatches(db, now.docs, (b, d) => {
      const was = before.get(d.ref.path);
      if (was) b.update(d.ref, { studentId: was.studentId, parentUserIds: was.parentUserIds ?? [] });
      // Added after the merge, in a class only the other record was in.
      else if (onlyDrop.includes(d.data().classId)) b.update(d.ref, { studentId: dropId, parentUserIds: drop.parentUserIds ?? [] });
    });
  }

  await inBatches(db, inCollection('invites'), (b, i) => b.set(db.doc(i.path), { ...i.data, emailBatched: true }));
  for (const u of backup.users) {
    const ref = db.doc(`users/${u.uid}`);
    const now = await ref.get();
    if (!now.exists) continue;
    const others = ((now.data()!.studentIds ?? []) as string[]).filter((id) => id !== keepId && id !== dropId);
    await ref.update({ studentIds: [...others, ...(u.hadKeep ? [keepId] : []), ...(u.hadDrop ? [dropId] : [])] });
  }
  await recount(db, unique([...keepIn, ...dropIn]));
  await db.collection('adminAuditLog').add({
    action: 'student.merge.undo',
    actorUid: 'script',
    actorEmail: 'scripts/merge-students.ts',
    studentId: keepId,
    mergedStudentId: dropId,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/** JSON that keeps Firestore timestamps. */
export const toJson = (backup: MergeBackup): string => {
  const plain = (v: unknown): unknown =>
    v instanceof Timestamp ? { __time: [v.seconds, v.nanoseconds] }
    : Array.isArray(v) ? v.map(plain)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
    : v;
  return JSON.stringify(plain(backup), null, 1);
};
export const fromJson = (json: string): MergeBackup =>
  JSON.parse(json, (_, v) => (v && Array.isArray(v.__time) ? new Timestamp(v.__time[0], v.__time[1]) : v));
