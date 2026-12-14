import 'server-only';

import { cache } from 'react';
import { getAdminDb } from '@/lib/firebase-admin';
import type { Class, Organization, Student, User } from '@/types';
import type { Session } from '@/lib/auth/session';

/**
 * Read queries for the portal. Every function takes the caller's Session so
 * that a future narrower role (e.g. organization-owner) can be scoped here,
 * in one place, rather than in each page.
 */

/**
 * The one place class visibility is decided.
 *
 * Reads the class document itself rather than any denormalized array, so it
 * stays correct even when users/{uid}.adminClassIds has drifted — which does
 * happen; see the "accepted but no userId" case the detail page flags.
 */
/**
 * Owner, or a co-teacher who has actually accepted. A pending invite grants
 * nothing — it matches no data in the app either.
 */
function isClassTeacher(
  session: Session,
  cls: Pick<Class, 'teacherId' | 'admins'>
): boolean {
  return (
    cls.teacherId === session.uid ||
    (cls.admins || []).some((a) => a.userId === session.uid && a.inviteStatus === 'accepted')
  );
}

function canSeeClass(
  session: Session,
  cls: Pick<Class, 'teacherId' | 'admins' | 'orgId'>
): boolean {
  switch (session.role) {
    case 'super-admin':
      return true;
    case 'org-admin':
      // Their organizations' classes, plus anything they would see as a plain
      // teacher. Becoming an org admin must not *remove* access to a class
      // they personally own — roles here are a single value, so without this
      // fallthrough the teacher branch would never run for them.
      //
      // Never a class with no orgId on the organization path: a standalone
      // class belongs to nobody's org and must not become visible just
      // because this caller administers one somewhere.
      return (
        (Boolean(cls.orgId) && session.orgIds.includes(cls.orgId!)) || isClassTeacher(session, cls)
      );
    case 'teacher':
      return isClassTeacher(session, cls);
    default:
      return false;
  }
}

/**
 * Every class this caller may see, as raw documents. The scoped fetch behind
 * both listClasses() and the header class picker.
 *
 * A super-admin scans the collection. A teacher never does: their own classes
 * come from an indexed equality query, and their co-taught ones from the
 * adminClassIds array on their user doc — a lookup hint only, since every
 * candidate is still put through canSeeClass() above.
 */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function visibleClassDocs(session: Session): Promise<Class[]> {
  const db = getAdminDb();

  if (session.role === 'super-admin') {
    const snap = await db.collection('classes').get();
    return snap.docs.map((d) => ({ ...(d.data() as Class), id: d.id }));
  }

  // An org admin's classes are found by orgId rather than by ownership, and
  // they may also own or co-teach classes outside it, so both sets are
  // gathered and canSeeClass() below decides. Chunked at 30, Firestore's `in`
  // limit, which no one will reach but which costs nothing to respect.
  const orgClassSnaps = await Promise.all(
    chunk(session.orgIds, 30).map((ids) =>
      db.collection('classes').where('orgId', 'in', ids).get()
    )
  );

  const [ownedSnap, userSnap] = await Promise.all([
    db.collection('classes').where('teacherId', '==', session.uid).get(),
    db.collection('users').doc(session.uid).get(),
  ]);

  const byId = new Map<string, Class>();
  for (const snap of orgClassSnaps) {
    for (const d of snap.docs) byId.set(d.id, { ...(d.data() as Class), id: d.id });
  }
  for (const d of ownedSnap.docs) byId.set(d.id, { ...(d.data() as Class), id: d.id });

  const coTaughtIds = ((userSnap.data() as User | undefined)?.adminClassIds || []).filter(
    (id) => id && !byId.has(id)
  );
  if (coTaughtIds.length > 0) {
    const refs = [...new Set(coTaughtIds)].map((id) => db.collection('classes').doc(id));
    for (const snap of await db.getAll(...refs)) {
      if (snap.exists) byId.set(snap.id, { ...(snap.data() as Class), id: snap.id });
    }
  }

  return [...byId.values()].filter((cls) => canSeeClass(session, cls));
}

/**
 * One class, if this caller may see it — the guard every class-scoped page and
 * route handler starts with. Returns null rather than throwing so callers can
 * answer with notFound(): a teacher probing another teacher's class id must
 * not be able to tell "forbidden" apart from "does not exist".
 */
export const getVisibleClass = cache(async function getVisibleClass(
  session: Session,
  classId: string
): Promise<Class | null> {
  const snap = await getAdminDb().collection('classes').doc(classId).get();
  if (!snap.exists) return null;

  const cls = { ...(snap.data() as Class), id: snap.id };
  return canSeeClass(session, cls) ? cls : null;
});
// Cached per request: the class layout, its page and the data layer all ask
// for the same class while rendering one response. getSession() is cached
// too, so the session argument is the same object each time.

/** How the caller is attached to a class, for labels. Null for a super-admin looking in. */
export type ClassRelation = 'owner' | 'co-teacher' | 'org-admin' | null;

export function classRelation(session: Session, cls: Pick<Class, 'teacherId' | 'admins' | 'orgId'>): ClassRelation {
  if (cls.teacherId === session.uid) return 'owner';
  if ((cls.admins || []).some((a) => a.userId === session.uid && a.inviteStatus === 'accepted')) return 'co-teacher';
  if (cls.orgId && session.orgIds.includes(cls.orgId)) return 'org-admin';
  return null;
}

/**
 * Whether to offer the student import for this class. Mirrors who the
 * importStudents Cloud Function in ilmTrack allows (owner, accepted
 * co-teacher, the class's org admins). This only hides the button: the
 * function decides. A super-admin who is none of those gets no button,
 * because the function would refuse them too.
 */
export function mayImportInto(session: Session, cls: Pick<Class, 'teacherId' | 'admins' | 'orgId'>): boolean {
  return classRelation(session, cls) !== null;
}

/** A class as it appears in the header picker. */
export interface ClassOption {
  id: string;
  name: string;
}

export async function listVisibleClasses(session: Session): Promise<ClassOption[]> {
  const classes = await visibleClassDocs(session);
  return classes
    .map((c) => ({ id: c.id, name: c.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface ClassRow {
  id: string;
  name: string;
  description?: string;
  teacherId: string;
  ownerName: string;
  ownerEmail: string;
  studentCount: number;
  coTeacherCount: number;
  orgName: string | null;
  relation: ClassRelation;
}

function displayName(user: User | undefined, fallback: string): string {
  if (!user) return fallback;
  const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
  return name || user.email || fallback;
}

async function loadUsers(uids: string[]): Promise<Map<string, User>> {
  const db = getAdminDb();
  const unique = [...new Set(uids.filter(Boolean))];
  if (unique.length === 0) return new Map();

  const refs = unique.map((uid) => db.collection('users').doc(uid));
  const snaps = await db.getAll(...refs);

  const users = new Map<string, User>();
  for (const snap of snaps) {
    if (snap.exists) users.set(snap.id, { ...(snap.data() as User), uid: snap.id });
  }
  return users;
}

export async function listClasses(session: Session): Promise<ClassRow[]> {
  // Already scoped, so the owner lookup below never fetches a user this
  // caller has no business seeing.
  const classes = await visibleClassDocs(session);
  const orgIds = [...new Set(classes.map((c) => c.orgId).filter((id): id is string => Boolean(id)))];
  const db = getAdminDb();
  const [owners, orgSnaps] = await Promise.all([
    loadUsers(classes.map((c) => c.teacherId)),
    orgIds.length ? db.getAll(...orgIds.map((id) => db.collection('organizations').doc(id))) : Promise.resolve([]),
  ]);
  const orgNames = new Map(
    orgSnaps.filter((s) => s.exists).map((s) => [s.id, (s.data() as Organization).name])
  );

  const rows = classes.map((c) => ({
    id: c.id,
    name: c.name,
    description: c.description,
    teacherId: c.teacherId,
    ownerName: displayName(owners.get(c.teacherId), 'Unknown owner'),
    ownerEmail: owners.get(c.teacherId)?.email ?? '—',
    studentCount: c.studentCount ?? 0,
    coTeacherCount: (c.admins || []).length,
    orgName: c.orgId ? (orgNames.get(c.orgId) ?? null) : null,
    relation: classRelation(session, c),
  }));

  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

export interface CoTeacherRow {
  email: string;
  userId?: string;
  name: string;
  inviteStatus: string;
  /** True when the entry says "accepted" but carries no uid — a broken link. */
  inconsistent: boolean;
  /** userId set, but no users/{uid} document behind it. */
  orphanedUid: boolean;
}

export interface StudentRow {
  id: string;
  name: string;
  parents: Array<{ name: string; email: string; inviteStatus: string }>;
}

/** The Students tab: everyone in the class, with their parents. */
export async function getClassStudents(session: Session, classId: string): Promise<StudentRow[] | null> {
  const cls = await getVisibleClass(session, classId);
  if (!cls) return null;

  // Selects only what the tab shows. Note this reads students.classId, while
  // the app's roster now reads `enrollments`; see docs/differences-from-app.md.
  const snap = await getAdminDb()
    .collection('students')
    .where('classId', '==', classId)
    .select('firstName', 'lastName', 'parents')
    .get();

  return snap.docs
    .map((d) => {
      const s = d.data() as Pick<Student, 'firstName' | 'lastName' | 'parents'>;
      return {
        id: d.id,
        name: `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || '(no name)',
        parents: (s.parents || []).map((p) => ({
          name: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || '(no name)',
          email: p.email,
          inviteStatus: p.inviteStatus,
        })),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface ClassTeachers {
  owner: { uid: string; name: string; email: string };
  coTeachers: CoTeacherRow[];
}

/** The Teachers tab: the owner and every co-teacher, with any broken links flagged. */
export async function getClassTeachers(session: Session, classId: string): Promise<ClassTeachers | null> {
  const cls = await getVisibleClass(session, classId);
  if (!cls) return null;

  const admins = cls.admins || [];
  const users = await loadUsers([
    cls.teacherId,
    ...admins.map((a) => a.userId).filter((u): u is string => Boolean(u)),
  ]);
  const owner = users.get(cls.teacherId);

  return {
    owner: {
      uid: cls.teacherId,
      name: displayName(owner, 'Unknown owner'),
      email: owner?.email ?? '—',
    },
    coTeachers: admins.map((a) => ({
      email: a.email,
      userId: a.userId,
      name: displayName(a.userId ? users.get(a.userId) : undefined, '—'),
      inviteStatus: a.inviteStatus,
      inconsistent: a.inviteStatus === 'accepted' && !a.userId,
      // Names a uid that has no users document. Almost always an account that
      // was deleted and signed up again: the new account gets a new uid while
      // this entry keeps naming the dead one, so the teacher silently sees
      // nothing. Unlink and re-link to repair. See todo.md #7 in ../ilmTrack.
      orphanedUid: Boolean(a.userId) && !users.has(a.userId!),
    })),
  };
}

/** The header every class tab shares. */
export interface ClassHeader {
  id: string;
  name: string;
  description?: string;
  orgName: string | null;
  ownerName: string;
  studentCount: number;
  mayImport: boolean;
}

export async function getClassHeader(session: Session, classId: string): Promise<ClassHeader | null> {
  const cls = await getVisibleClass(session, classId);
  if (!cls) return null;

  const db = getAdminDb();
  const [ownerSnap, orgSnap] = await Promise.all([
    db.collection('users').doc(cls.teacherId).get(),
    cls.orgId ? db.collection('organizations').doc(cls.orgId).get() : Promise.resolve(null),
  ]);

  return {
    id: cls.id,
    name: cls.name,
    description: cls.description,
    orgName: orgSnap?.exists ? (orgSnap.data() as Organization).name : null,
    ownerName: displayName(ownerSnap.data() as User | undefined, 'Unknown owner'),
    studentCount: cls.studentCount ?? 0,
    mayImport: mayImportInto(session, cls),
  };
}
