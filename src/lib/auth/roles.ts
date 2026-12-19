/**
 * The single source of truth for who may do what.
 *
 * A role is resolved once per request by resolveRole() in ./session.ts, which
 * knows the two ways an account can earn one:
 *
 *   super-admin — email in ADMIN_EMAILS *and* a `{ role: 'super-admin' }`
 *                 custom claim set by `npm run grant`.
 *   org-admin   — a verified account listed in organizations/{id}.members.
 *                 Granted in Firestore rather than a claim so revocation is
 *                 immediate; see the note on Organization in src/types.
 *   teacher     — a verified ilmTrack account whose users/{uid} doc says
 *                 role: 'teacher'. No per-person setup; any teacher can
 *                 sign in, and sees only their own classes.
 *
 * To add a role later, add it to ROLES, give it a permission list here, and
 * add its branch to canSeeClass() in src/lib/data/classes.ts. No page or
 * route handler needs to change shape.
 */

export const ROLES = ['super-admin', 'org-admin', 'teacher'] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | 'classes:read'
  | 'classes:linkTeacher'
  | 'classes:unlinkTeacher'
  | 'orgs:read'
  | 'orgs:manage'
  | 'users:read'
  | 'teachers:read'
  | 'reports:read'
  | 'students:transfer'
  | 'students:import'
  | 'system:read'
  | 'activity:read';

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  'super-admin': [
    'classes:read',
    'classes:linkTeacher',
    'classes:unlinkTeacher',
    'orgs:read',
    'orgs:manage',
    'users:read',
    'teachers:read',
    'reports:read',
    'students:transfer',
    'students:import',
    // The system health page: Resend quota, failures, job runs. Operator-only.
    'system:read',
    // How active each organization is, down to named teachers' last use of
    // the app. Kept to super-admins: in a school admin's hands it becomes
    // staff monitoring nobody agreed to. A per-org totals view for school
    // admins may come later, after the privacy policy says so.
    'activity:read',
  ],
  // Scoped to one organization: sees and reports on every class in it, and may
  // move a student between two of them — never outside it. Which classes those
  // are is answered by canSeeClass() in data/classes.ts; this table says only
  // *what* a role may do, never *to which* class.
  //
  // 'orgs:read' without 'orgs:manage' is deliberate — an org admin sees who
  // administers their organization but cannot change it, so the role cannot
  // widen its own reach.
  'org-admin': [
    'classes:read',
    'teachers:read',
    'reports:read',
    'students:transfer',
    'students:import',
    'orgs:read',
  ],

  // Their own classes: the class pages, reports and the student import, the
  // same things they can do in the app. Which classes is answered by
  // canSeeClass() in data/classes.ts, so 'classes:read' never shows them
  // another teacher's class.
  //
  // 'students:import' only offers the page. The importStudents Cloud Function
  // in ilmTrack decides who may actually add students to a class.
  teacher: ['classes:read', 'reports:read', 'students:import'],
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Where a role lands after sign-in, and where "/" sends it. Every role starts on its classes. */
export function landingPath(_role: Role): string {
  return '/classes';
}
