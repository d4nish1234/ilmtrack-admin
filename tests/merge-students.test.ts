/**
 * Merging two records of one child, against the Firestore emulator (see
 * transfer-student.test.ts for how to run it). Never production.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { fromJson, mergeStudents, planMerge, toJson, undoMerge, type MergeBackup } from '../scripts/lib/merge-students';

const PROJECT_ID = 'ilmtrack-merge-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
const db: Firestore = getFirestore(initializeApp({ projectId: PROJECT_ID }, `merge-${Date.now()}`));

const at = (d: string) => Timestamp.fromDate(new Date(`${d}T12:00:00`));
const data = async (path: string) => (await db.doc(path).get()).data();
const ids = async (col: string, studentId: string) =>
  (await db.collection(col).where('studentId', '==', studentId).get()).docs.map((d) => d.id).sort();
const dad = (extra = {}) => ({ firstName: 'Hasan', lastName: 'I', email: 'dad@x.co', inviteStatus: 'accepted', userId: 'dad', ...extra });

async function student(id: string, classIds: string[], parents: ReturnType<typeof dad>[], extra = {}) {
  await db.doc(`students/${id}`).set({
    firstName: 'Eesa', lastName: 'I', classId: classIds[0], teacherId: `t-${classIds[0]}`, parents,
    parentUserIds: parents.filter((p) => p.userId).map((p) => p.userId), invitedTeacherIds: [], ...extra,
  });
  for (const c of classIds) await db.doc(`enrollments/${id}_${c}`).set({ studentId: id, classId: c, active: true, joinedAt: at('2026-04-01') });
  for (const p of parents) await db.doc(`invites/${id}-${p.email}`).set({ email: p.email, studentId: id, status: p.inviteStatus });
}
const record = (col: string, id: string, studentId: string, classId: string, date: string, uids = ['dad']) =>
  db.doc(`${col}/${id}`).set({ studentId, classId, teacherId: `t-${classId}`, date: at(date), parentUserIds: uids });

/** Everything but the audit log, to compare before and after an undo. */
async function snapshot() {
  const all: Record<string, unknown> = {};
  for (const c of ['students', 'enrollments', 'homework', 'attendance', 'users', 'classes']) {
    for (const d of (await db.collection(c).get()).docs) all[d.ref.path] = d.data();
  }
  return all;
}

let backup: MergeBackup;
const merge = (leaveOut?: string[]) =>
  mergeStudents(db, { keepId: 'keep', dropId: 'drop', leaveOut }, (b) => { backup = fromJson(toJson(b)); });

beforeEach(async () => {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  for (const [id, orgId] of [['a', 'X'], ['b', 'X'], ['other', 'Y']]) {
    await db.doc(`classes/${id}`).set({ name: id, teacherId: `t-${id}`, orgId, admins: [], studentCount: 1 });
  }
  await db.doc('users/dad').set({ role: 'parent', studentIds: ['keep', 'drop', 'sister'] });
});

/** Two classes, the same parent: Eesa and Essa. */
async function twoClasses() {
  await student('keep', ['a'], [dad()]);
  await student('drop', ['b'], [dad()]);
  await record('homework', 'h1', 'keep', 'a', '2026-05-01');
  await record('homework', 'h2', 'drop', 'b', '2026-05-01');
  await record('attendance', 'a1', 'keep', 'a', '2026-05-02');
  await record('attendance', 'a2', 'drop', 'b', '2026-05-02');
}

describe('mergeStudents', () => {
  it('keeps one record in both classes, with all the history in its own class', async () => {
    await twoClasses();
    await merge();
    expect(await data('students/drop')).toBeUndefined();
    expect(await data('students/keep')).toMatchObject({
      classId: 'a', classIds: ['a', 'b'], teacherId: 't-a', invitedTeacherIds: ['t-a', 't-b'], parentUserIds: ['dad'],
    });
    expect(await ids('homework', 'keep')).toEqual(['h1', 'h2']);
    expect(await ids('attendance', 'keep')).toEqual(['a1', 'a2']);
    expect((await data('homework/h2'))!.classId).toBe('b');
    expect(await ids('enrollments', 'drop')).toEqual([]);
    expect((await data('enrollments/keep_b'))!.joinedAt).toEqual(at('2026-04-01'));
    expect((await data('users/dad'))!.studentIds).toEqual(['sister', 'keep']);
    expect(await ids('invites', 'keep')).toHaveLength(1);
    expect(await ids('invites', 'drop')).toEqual([]);
  });

  it('merges two records in the same class, and corrects its count', async () => {
    await student('keep', ['a', 'b'], [dad()]);
    await student('drop', ['a'], [dad()]);
    await db.doc('classes/a').update({ studentCount: 2 });
    await merge();
    expect((await data('classes/a'))!.studentCount).toBe(1);
    expect((await data('classes/b'))!.studentCount).toBe(1);
    expect(await ids('enrollments', 'keep')).toEqual(['keep_a', 'keep_b']);
  });

  it('refuses a third parent until told which to leave out, and gives history to the ones who stay', async () => {
    const mum = dad({ firstName: 'Sumaya', email: 'mum@x.co', userId: 'mum' });
    const oldDad = { firstName: 'Hasan', lastName: 'I', email: 'dad.old@x.co', inviteStatus: 'pending' } as never;
    await db.doc('users/mum').set({ role: 'parent', studentIds: ['keep'] });
    await student('keep', ['a'], [dad(), mum]);
    await student('drop', ['b'], [oldDad]);
    await record('attendance', 'a2', 'drop', 'b', '2026-05-02', []);
    await expect(merge()).rejects.toThrow(/3 parents/);
    expect(await data('students/drop')).toBeDefined();

    await merge(['Dad.Old@x.co']);
    expect((await data('students/keep'))!.parents.map((p: { email: string }) => p.email)).toEqual(['dad@x.co', 'mum@x.co']);
    expect((await data('attendance/a2'))!.parentUserIds).toEqual(['dad', 'mum']);
    expect(await ids('invites', 'keep')).toEqual(['keep-dad@x.co', 'keep-mum@x.co']);
    expect(await data('invites/drop-dad.old@x.co')).toBeUndefined();
  });

  it('keeps both parents when they share an email', async () => {
    await student('keep', ['a'], [dad(), dad({ firstName: 'Sumaya' })]);
    await student('drop', ['b'], [dad()]);
    await merge();
    expect((await data('students/keep'))!.parents.map((p: { firstName: string }) => p.firstName)).toEqual(['Hasan', 'Sumaya']);
  });

  it('keeps a parent waiting on their invite able to accept it', async () => {
    const pending = { firstName: 'P', lastName: 'A', email: 'p@x.co', inviteStatus: 'pending' } as never;
    await student('keep', ['a'], [pending]);
    await student('drop', ['b'], [pending]);
    await merge();
    const invites = await db.collection('invites').get();
    expect(invites.docs.map((d) => d.data())).toEqual([{ email: 'p@x.co', studentId: 'keep', status: 'pending' }]);
  });

  it('links a parent who had signed up on only one of the two', async () => {
    await student('keep', ['a'], [{ firstName: 'Hasan', lastName: 'I', email: 'DAD@x.co', inviteStatus: 'pending' } as never]);
    await student('drop', ['b'], [dad()]);
    await merge();
    const keep = (await data('students/keep'))!;
    expect(keep.parents).toHaveLength(1);
    expect(keep.parents[0]).toMatchObject({ userId: 'dad', inviteStatus: 'accepted' });
    expect((await db.collection('invites').get()).docs.map((d) => d.data().status)).toEqual(['accepted']);
  });

  it("keeps each class's Quran Mode", async () => {
    await twoClasses();
    await db.doc('students/keep').update({ surahAyahMode: true });
    await merge();
    expect((await data('enrollments/keep_a'))!.surahAyahMode).toBeUndefined();
    expect((await data('enrollments/keep_b'))!.surahAyahMode).toBe(false);
  });

  it('refuses different schools, and two attendance marks for one class and day', async () => {
    await student('keep', ['a'], [dad()]);
    await student('drop', ['other'], [dad()]);
    await expect(merge()).rejects.toThrow(/different schools/);
    await student('drop', ['a'], [dad()]);
    await db.doc('enrollments/drop_other').delete();
    await record('attendance', 'a1', 'keep', 'a', '2026-05-02');
    await record('attendance', 'a2', 'drop', 'a', '2026-05-02');
    await expect(merge()).rejects.toThrow(/same class on/);
  });

  it('finishes an interrupted merge when run again', async () => {
    await twoClasses();
    await db.doc('homework/h2').update({ studentId: 'keep' });
    await db.doc('enrollments/keep_b').set({ studentId: 'keep', classId: 'b', active: true });
    await merge();
    expect(await ids('attendance', 'keep')).toEqual(['a1', 'a2']);
    expect(await data('students/drop')).toBeUndefined();
    await expect(merge()).rejects.toThrow(/Already merged/);
  });

  it('previews without writing', async () => {
    await twoClasses();
    const before = await snapshot();
    expect(await planMerge(db, { keepId: 'keep', dropId: 'drop' })).toMatchObject({ joins: ['b'], homework: 1, attendance: 1, problems: [] });
    expect(await snapshot()).toEqual(before);
  });
});

describe('undoMerge', () => {
  it('puts everything back, twice over', async () => {
    await twoClasses();
    const before = await snapshot();
    await merge();
    await undoMerge(db, backup);
    await undoMerge(db, backup);
    const after = await snapshot();
    const sorted = (s: Record<string, unknown>) => ({ ...s, 'users/dad': [...(s['users/dad'] as { studentIds: string[] }).studentIds].sort() });
    const { updatedAt, ...keep } = after['students/keep'] as Record<string, unknown>;
    expect(updatedAt).toBeDefined();
    expect(sorted({ ...after, 'students/keep': keep })).toEqual(sorted(before));
    // Put back, but never emailed again.
    expect((await data('invites/drop-dad@x.co'))!.emailBatched).toBe(true);
  });

  it("gives work added since the merge to the record whose class it is in", async () => {
    await twoClasses();
    await merge();
    await record('homework', 'new', 'keep', 'b', '2026-06-01');
    await undoMerge(db, backup);
    expect((await data('homework/new'))!.studentId).toBe('drop');
  });
});
