import type { DocumentSnapshot, Firestore, Query, QuerySnapshot } from 'firebase-admin/firestore';

/**
 * Who is in a class: its active `enrollments`, as the app reads it. A student
 * can be in several classes, and `students.classId` names only one of them.
 * That field counts too, for a student whose enrolment ilmTrack's create
 * trigger hasn't written yet.
 *
 * `read` lets a transaction do the reading.
 */
export async function studentIdsInClass(
  db: Firestore,
  classId: string,
  read: (q: Query) => Promise<QuerySnapshot> = (q) => q.get()
): Promise<string[]> {
  const [enrolled, filed] = await Promise.all([
    read(db.collection('enrollments').where('classId', '==', classId).where('active', '==', true)),
    read(db.collection('students').where('classId', '==', classId)),
  ]);
  return [...new Set([...enrolled.docs.map((d) => d.data().studentId as string), ...filed.docs.map((d) => d.id)])].filter(Boolean);
}

/** Everyone in a class. `fields` limits what is fetched. */
export async function studentsInClass(db: Firestore, classId: string, fields?: string[]): Promise<DocumentSnapshot[]> {
  const ids = await studentIdsInClass(db, classId);
  if (ids.length === 0) return [];
  const refs = ids.map((id) => db.collection('students').doc(id));
  const docs = await (fields ? db.getAll(...refs, { fieldMask: fields }) : db.getAll(...refs));
  return docs.filter((d) => d.exists);
}

/** The classes a student is in now. */
export async function classIdsOf(db: Firestore, studentId: string, filedUnder?: string): Promise<string[]> {
  const rows = await db.collection('enrollments').where('studentId', '==', studentId).where('active', '==', true).get();
  return [...new Set([...rows.docs.map((d) => d.data().classId as string), filedUnder])].filter((id): id is string => !!id);
}
