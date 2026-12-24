# ilmTrack Admin

The web side of [ilmTrack](../ilmTrack), for the jobs that are easier on a big
screen. Everyone signs in with their ordinary ilmTrack account and lands on
their classes. Each class has three tabs, Students, Reports and Teachers, plus
an [import](#importing-students) for adding a whole class list from a CSV.

- **Teachers** see the classes they own or co-teach: the roster and whether
  each parent has joined, the same attendance, homework and per-student
  [reports](#reports) the app shows (downloadable as CSV), and the import.
- **School admins** (org admins) see every class in their school, and can
  import students into any of them.
- **Platform admins** see every class and every person, and can link a
  registered teacher to any class as a co-teacher, unlink one, or move a
  student between classes. The app gates "add co-teacher" on class ownership,
  so there was no other way to help a teacher who needed access to someone
  else's class.

Adding students one at a time, homework, attendance and everything else stays
in the app.

## How it fits with the mobile app

- **Same Firebase project.** You sign in with your existing ilmTrack account.
- **ilmTrack is the source of truth.** Every feature users rely on is built
  in the app and its Cloud Functions. This console reuses what ilmTrack does
  rather than building its own behaviour, and does it the way the app does.
  Where it deliberately differs, the difference is listed in
  [`docs/differences-from-app.md`](docs/differences-from-app.md). See
  `AGENTS.md` for the rule.
- **Server-side access.** All data access happens through the Firebase Admin
  SDK, which bypasses security rules, so authorization is this app's own job,
  enforced by `requirePermission()` on every page and route.
- **Linking mirrors the app's own flow** (`addAdmin` in
  [`src/services/class.service.ts`](../ilmTrack/src/services/class.service.ts)),
  so the app and its Cloud Functions see exactly the state they expect.

## Setup

1. **Install**

   ```bash
   npm install
   ```

2. **Service account key.** Firebase Console → Project Settings → Service
   accounts → *Generate new private key*. Save the JSON into
   [`service-account/`](service-account/) — everything in that folder is
   gitignored, so it cannot be committed by accident. See
   [`service-account/README.md`](service-account/README.md).

   Not needed if you only run against the emulator.

3. **Environment.** Copy `.env.example` to `.env.local` and fill it in. The
   `NEXT_PUBLIC_FIREBASE_*` values are the same ones in `../ilmTrack/.env`,
   with the `EXPO_PUBLIC_` prefix swapped for `NEXT_PUBLIC_`.

   Set `ADMIN_EMAILS` to your own email (comma-separated for more than one).

4. **Grant yourself the admin role.**

   ```bash
   npm run grant
   ```

   This reads `ADMIN_EMAILS` and sets a `{ role: 'super-admin' }` custom claim
   on each account. Re-run it whenever you change that list.

5. **Create the report indexes.** Two composite indexes, needed once per
   Firebase project. Reports return `FAILED_PRECONDITION` until they exist.

   ```bash
   gcloud firestore indexes composite create \
     --project="$NEXT_PUBLIC_FIREBASE_PROJECT_ID" \
     --collection-group=attendance \
     --field-config=field-path=classId,order=ascending \
     --field-config=field-path=date,order=ascending

   gcloud firestore indexes composite create \
     --project="$NEXT_PUBLIC_FIREBASE_PROJECT_ID" \
     --collection-group=homework \
     --field-config=field-path=classId,order=ascending \
     --field-config=field-path=createdAt,order=ascending
   ```

   Building is online — the mobile app keeps working throughout. Wait for
   `state: READY`:

   ```bash
   gcloud firestore indexes composite list --project="$NEXT_PUBLIC_FIREBASE_PROJECT_ID"
   ```

   Use `gcloud`, not `firebase deploy --only firestore:indexes`: that command
   is declarative against `../ilmTrack/firestore.indexes.json`, and will offer
   to delete any index missing from it. Not needed for the emulator, which
   does not enforce composite indexes.

6. **Run**

   ```bash
   npm run dev     # http://localhost:3000
   ```

## Access control

`resolveRole()` in [`src/lib/auth/session.ts`](src/lib/auth/session.ts) is the
one gate. The sign-in route calls it to decide whether to mint a cookie, and
every later request calls it again through `getSession()`, so the two can never
drift apart. There are two ways in:

| Role | Requires | Effect |
| --- | --- | --- |
| `super-admin` | Email in `ADMIN_EMAILS` **and** a `role` custom claim from `npm run grant` | Both checked on every request: removing an email locks that person out immediately, and the claim takes effect at next sign-in |
| `org-admin` | A **verified** email **and** listed in an `organizations/{id}.memberUserIds` | Every class in their organization(s), plus their own |
| `teacher` | A **verified** email **and** `users/{uid}.role == 'teacher'` in Firestore | No per-teacher setup. Access appears and disappears with their ilmTrack account |

The teacher gate reads the token's `email_verified` claim rather than the user
document's `emailVerified` field: the app only stamps that field on the first
verified *login*, so a teacher who verified but has not reopened the app since
would be wrongly turned away.

Permissions live in one table, [`src/lib/auth/roles.ts`](src/lib/auth/roles.ts):

```ts
const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  'super-admin': ['classes:read', 'classes:linkTeacher', 'classes:unlinkTeacher', 'orgs:read',
                  'orgs:manage', 'users:read', 'teachers:read', 'reports:read',
                  'students:transfer', 'students:import'],
  'org-admin':   ['classes:read', 'teachers:read', 'reports:read', 'students:transfer',
                  'students:import', 'orgs:read'],
  'teacher':     ['classes:read', 'reports:read', 'students:import'],
};
```

Every page calls `requirePermission(...)` and every route handler calls
`requireApiPermission(...)`, and UI affordances render behind the same `can()`
check — so a button and its endpoint can never disagree. The shell layout is
the one exception: it calls `requireSession()`, because any valid role may
render a header, and the pages inside it still guard themselves.

*Which* classes a role may see is a separate question, answered only by
`canSeeClass()` in [`src/lib/data/classes.ts`](src/lib/data/classes.ts). A
teacher sees a class if they own it, or if they are a co-teacher whose invite
is `accepted`. That reads the class document rather than
`users/{uid}.adminClassIds`, so a drifted array cannot grant access it
shouldn't.

**To add a role later** (say an organization owner who sees only their own
org's classes):

1. Add it to `ROLES` and give it a permission list in `roles.ts`.
2. Add its branch to `canSeeClass()` — the single place class visibility is
   decided, used by the class list, the detail page and every report.
3. Give those users whatever `resolveRole()` looks for.

## Reports

`/classes/:classId/reports?kind=…&from=YYYY-MM-DD&to=YYYY-MM-DD` (the class's
Reports tab) renders one of three reports — Class summary, Attendance or
Homework — and offers
the same rows as a CSV download from
`GET /api/reports/:classId/:kind`.

The arithmetic in [`src/lib/reports/rows.ts`](src/lib/reports/rows.ts) is a
hand-port of [`reportUtils.ts`](../ilmTrack/src/utils/reportUtils.ts), kept
identical on purpose: a teacher comparing this console against the app's own
report should see the same numbers. (It is hand-copied for the same reason
`src/types/` is — the two apps use different Firebase SDKs, so their
`Timestamp` classes are different types.) Note that attendance is filtered on
`date` and homework on `createdAt`; that asymmetry comes from the app.

**All state lives in the URL.** The class is in the path; the report switcher
writes only `kind` and the date controls write only `from` and `to`, each
copying the rest through. So switching report cannot disturb the dates, and
changing dates cannot disturb the report — structurally, not by convention.
The page canonicalizes the URL on first visit so the dates are always spelled
out rather than implied. The old `/reports?classId=…` address redirects here.

The range defaults to **this month so far**, the same default as the app's
Reports screen, and is capped at `MAX_RANGE_DAYS`.

### Report indexes

Both report queries filter a date range, and a Firestore query may combine any
number of equality filters without a composite index but a *range* filter
always needs one. Hence the two created in
[setup](#setup):

```
attendance:  classId ASC, date ASC
homework:    classId ASC, createdAt ASC
```

They exist only for this console, and the mobile app will never use them: its
security rules require every list query to carry an identity filter
statically, so its equivalents are `classId + invitedTeacherIds + date`, which
already have indexes in `../ilmTrack/firestore.indexes.json`. Nothing in the
app needs to change for reports to work here.

They live outside that file, which is a deliberate trade — this console's
indexes are not the app repo's business. Note that file is already not a full
picture of the project: several indexes the app itself relies on (including
`homework: studentId, teacherId, createdAt`) exist only in the project, so a
`firebase deploy --only firestore:indexes` would offer to delete those too.

## Importing students

`/classes/:classId/import`, behind the **Import students** button on a class.
For onboarding a school: the school's admin creates the classes in the app,
then uploads each class's list here. One CSV per class, up to 200 students.

1. **Download the template** (`student_first_name`, `student_last_name`,
   `parent1_first_name`, `parent1_last_name`, `parent1_email`, and the same
   three for an optional second parent). The same rules as the app's add
   student form: names required, one or two parents, each with an email.
2. **Upload it.** The browser reads the file
   ([`src/lib/import/csv.ts`](src/lib/import/csv.ts)) and calls ilmTrack's
   `importStudents` Cloud Function with `dryRun: true`. The function checks
   every row and says what would happen: ready, already in the class
   (skipped), or what needs fixing. Nothing is saved.
3. **Confirm.** A dialog says how many invite emails will go out, and warns
   when that's more than `INVITE_EMAILS_PER_DAY` (100, the Resend free plan).
   The function then writes each student exactly as ilmTrack's
   `addStudent` does: the student, an invite per parent and an
   enrolment. A child the school already has, under the same name and a shared
   parent, joins the class instead, with no new invite. It sends the parents the app's invite email itself, through
   Resend's batch endpoint (100 per request), because hundreds of separate
   sends at once would trip Resend's limit of 10 requests a second. The done
   screen says how many emails went out, and warns if some didn't.

**The console only reads the file.** The function, called from the browser as
the signed-in teacher, decides who may import (the class owner, accepted
co-teachers and the class's org admins) and does every write. The console's
`mayImportInto()` just mirrors that to decide whether to show the button.

**Safe to run again.** A row with the same name *and* a shared parent email as
a student already in the class is skipped, so re-uploading a file after an
interrupted import, or after fixing the rows that needed it, adds only what
is missing. A shared parent email on its own means siblings and is imported.
Only one import runs in a class at a time; a second is refused until the first
finishes.

**Save as CSV UTF-8.** A file Excel saves as plain "CSV" mangles accented
letters, so the console refuses it and says how to save it instead.

**The app points here.** The app's Add Student sheet has an "Adding many
students at once?" link to a sheet that walks a teacher through this page
(`../ilmTrack/app/(teacher)/classes/[classId]/students/add-many.tsx`). It
names this site's address (`WEBSITE_URL` in `../ilmTrack/src/config/links.ts`), the **Import students** button and the
template, so change it too if any of those change.

The function lives in `../ilmTrack/functions/src/importStudents.ts` and must be
deployed there (`firebase deploy --only functions:importStudents`) before the
import works against production.

## What linking a teacher does

`POST /api/classes/:classId/co-teachers` →
[`src/lib/actions/link-teacher.ts`](src/lib/actions/link-teacher.ts):

1. Validates: the target is a `teacher`, is not the owner, and is not already
   a co-teacher.
2. Appends `{ email, userId, inviteStatus: 'accepted', … }` to
   `classes/{id}.admins`.
3. Adds the class to `users/{teacher}.adminClassIds`.
4. Backfills `invitedTeacherIds` on every `students`, `homework` and
   `attendance` doc in the class — this is what the security rules read, so
   without it the teacher sees an empty class.
5. Creates an `adminInvites` doc, which fires the existing
   `sendTeacherInviteEmail` Cloud Function. The teacher gets an email naming
   the class.
6. Appends to `adminAuditLog` so support actions are traceable.

Two deliberate differences from the mobile app's `addAdmin`:

- **The backfill filters on `classId` alone.** The app also filters
  `teacherId == owner`, purely to satisfy client-side security rules, which
  silently misses docs a co-teacher created. The `onTeacherInviteAccepted`
  Cloud Function filters on `classId` only, and we match the function. There
  is a regression test for this.
- **Writes are chunked at 450 ops.** A busy class can exceed Firestore's
  500-per-batch limit, which the app's single batch would hit.

The `adminInvites` doc is created already `accepted`, which fires the email
(an `onDocumentCreated` trigger) but *not* `onTeacherInviteAccepted` (an
`onDocumentUpdated` trigger) — which is why we do the backfill ourselves.

Only registered teachers can be linked here. To invite someone who has no
ilmTrack account yet, use the mobile app's pending-invite flow.

## Transferring a student

`POST /api/students/:studentId/transfer` →
[`src/lib/actions/transfer-student.ts`](src/lib/actions/transfer-student.ts).
Super-admin only, and both classes must pass `canSeeClass()`.

The homework and attendance the student has in the class they leave moves with
them: every record is re-pointed at the new class, so the receiving teacher
sees the full file. Any other class they're in keeps them, with its own
records. **The class they leave loses them from past reports** — a report for last
term will no longer match what it showed before the transfer. That is the
school's decision; snapshot the old class's CSV first if you need the old
figures to survive.

There is no equivalent in the mobile app to mirror.
Its Add Student puts a child in a second class while leaving them in the first.
A transfer keeps `studentId` stable, so parent links and `invites` need no
fixing — `onInviteAccepted` backfills by `studentId` alone.

**Safe to run twice.** Every write sets an absolute value rather than mutating
relative to what is there, and the history moves *before* the student doc
does — so an interrupted run is completed simply by running it again. (The
reverse order would strand half the history behind an "already in that class"
check.) `studentCount` is the one thing repetition cannot make safe, so the
student move and both counts happen in a single transaction, with the counts
derived from a real count rather than incremented — which also repairs any
existing drift.

Nothing is stamped on the documents themselves: the whole transfer, including
when it happened, lives in `adminAuditLog`, keeping the documents
byte-identical to what the app's Cloud Functions expect.

### The duplicate guard

Until ilmTrack 1.17 the app copied a child into a second class, so the same
child can exist as two student documents. Transferring one would leave the other behind, so the endpoint
checks first and answers `409` with structured `blockers` and `warnings`:

| | Condition | Behaviour |
| --- | --- | --- |
| **Blocker** | Same name **and** a shared parent email already in the target class | Refused. `acknowledge` cannot override it |
| **Warning** | The same child appears to have a record in another class | Needs `acknowledge: true` |
| **Warning** | Same name in the target class but no parent in common | Needs `acknowledge: true` |

Note what is *not* a signal: a shared parent email on its own means
**siblings**, which is ordinary — most families have more than one child
enrolled. Only a shared parent *together with* the same name suggests one
child recorded twice. Acknowledged warnings are recorded in the audit entry.

## System health

**Health** in the header (super-admins only, `system:read`) shows whether
ilmTrack's email, push notifications, shift job and database are working, and
the numbers behind it: emails sent today and this month against Resend's free
limits, the last failure and its error, the last job run.

The page decides nothing itself. The levels (ok / warn / fail) come from
ilmTrack's public `health` Cloud Function; the numbers come from the
`system/*` documents ilmTrack's functions record, read with the Admin SDK.
The function's URL follows `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (or the
emulator), so there is nothing to configure. What each problem means and how
the email alerts are set up: `../ilmTrack/docs/monitoring.md`.

## Activity

**Activity** in the header (super-admins only, `activity:read`) shows how much
each organization uses ilmTrack over the last 7, 30 or 90 days (`?days=`), and
lists things worth asking about: a class with no attendance, homework mostly
left unevaluated, shifts never started, staff who went quiet, parents who
never joined. Classes with no organization are grouped as "Independent
classes". Each organization has its own page with its classes, staff, parent
counts and timekeeping.

Nothing is tracked for it. Teacher work is counted from the records it leaves
(`attendance`, `homework`, `students`, `enrollments`, `schedules`,
`timeEntries`), and "last active" is Firebase Auth's last sign-in or token
refresh, so it is accurate to about an hour. Records name the class, not who
made them, so work is counted per class, never per teacher. Every query is a
whole collection or a single-field range, so no composite index is needed.
The counting is pure and tested (`src/lib/activity/summarize.ts`,
`tests/activity.test.ts`); the reads are in `src/lib/data/activity.ts`.

It is kept from school admins on purpose: per-person last-active times in
their hands become staff monitoring. What people open, abandon or get stuck
on in the app isn't recorded anywhere yet; that is planned ilmTrack work
(`../ilmTrack/todo.md`, "Usage events").

## Maintenance scripts

Both are re-runnable and take `--check` (report only, non-zero exit if work remains).

| | |
| --- | --- |
| `npm run backfill:admin-ids` | Populates `classes/{id}.adminUserIds`, which `../ilmTrack/firestore.rules` reads to authorize co-teachers. Must be green before that ruleset deploys. |
| `npm run repair:access` | Re-adds class members missing from `invitedTeacherIds` on students/homework/attendance. Additive only — it never revokes. |
| `npm run merge:students` | Merges two records of one child (`--keep`, `--drop`): classes, homework, attendance, invites and parents. A preview unless `--apply`; saves both to `backups/` first, and `--undo <file>` puts them back. Only for pairs a teacher has confirmed. |

`repair:access` exists because the mobile app's `addAdmin` backfills only
records whose `teacherId` is the class owner, while homework and attendance
store the *creator* — so anything a co-teacher authored is skipped and later
co-teachers can't see it. 243 records were repaired on 2026-09-26. Until the
app-side fix ships (`../ilmTrack/todo.md` #6), run `--check` after adding a
co-teacher.

## Tests

Access control, class scoping and the report data layer are covered against
the Firestore emulator; date-range parsing, CSV escaping and the summary
arithmetic are pure and need no emulator. Nothing here touches production.

```bash
# terminal 1
cd ../ilmTrack && firebase emulators:start --only firestore

# terminal 2
npm test
```

```bash
npm run typecheck
npm run lint
```

## Running locally

Local Firebase is owned by `../ilmTrack`, since that repo owns the project:
its rules, Cloud Functions and demo data. See "Running locally" in
`../ilmTrack/CLAUDE.md`. This console just connects to it.

```bash
# in ../ilmTrack
npm run emulators     # terminal 1: Auth, Firestore, Functions (UI on :4200)
npm run seed:demo     # load the demo school (first run, or to reset)

# here
npm run dev:local     # the console, pointed at those emulators
```

`dev:local` sets the emulator flags, the project id (`demo-ilmtrack`) and
`ADMIN_EMAILS` on the command line, so `.env.local` stays pointed at
production for `npm run dev`, and a production build never sees them.

Sign in as `admin@example.com` (super-admin), `maryam.siddiqui@example.com`
or `orgadmin@example.com` (org admins of the two seeded schools), or any seeded
teacher, such as `teacher@example.com`. Every password is `demo1234`. The full
cast prints when you seed.

The console's tests use their own project (`ilmtrack-admin-test`), so they can
run against this same emulator without touching the demo data.

## Deploying

Built to run locally, but it deploys as an ordinary Next.js app. Notes below
are for Netlify; other hosts differ only in where you put the variables.

**1. The service account cannot be a file.** `service-account/` is gitignored,
so it is not in the deploy. Set the key's *contents* as
`FIREBASE_SERVICE_ACCOUNT_JSON` instead and leave `FIREBASE_SERVICE_ACCOUNT_PATH`
unset — [`loadServiceAccount()`](src/lib/firebase-admin.ts) prefers the
variable and falls back to the path locally. Raw JSON or base64 both work; use
base64 if the dashboard mangles the newlines inside `private_key`:

```bash
base64 -i ./service-account/your-key.json | pbcopy
```

**2. Which variables are secret.**

| Variable | Secret | Why |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | **Yes** | The only real credential. Full admin access, bypasses every security rule |
| `NEXT_PUBLIC_FIREBASE_*` (six) | No | Next.js inlines these into the browser bundle — public by design. A Firebase *web* API key is a project identifier, not a secret |
| `ADMIN_EMAILS` | Optional | Server-only but not a credential. Marking it secret costs you the ability to read it back when editing |
| `FIREBASE_USE_EMULATOR`, `*_EMULATOR_HOST` | — | Leave unset in production |

Netlify scans build output for environment variable values and fails the build
on a match, which the `NEXT_PUBLIC_*` values legitimately trigger.
[`netlify.toml`](netlify.toml) exempts exactly those six via
`SECRETS_SCAN_OMIT_KEYS` — don't disable scanning wholesale, or the service
account stops being guarded too.

**3. Set `TZ`.** Report ranges are whole days in the *server's* timezone
([`range.ts`](src/lib/reports/range.ts)). A hosted server usually runs in UTC,
where the day boundary lands mid-evening locally and reports drift a day out
of step with the mobile app, which uses device-local time. Set `TZ` to the
school's zone. It must go in the Netlify UI, not `netlify.toml`: variables
declared in that file are build-time only and never reach the functions.

**4. `npm run grant` still only runs locally.** Adding an email to
`ADMIN_EMAILS` in the hosting UI is not enough — the role is a Firebase Auth
custom claim set by that script. Run it against production, then have the
person sign out and back in. Teachers need none of this; they are recognized
from their ilmTrack account.

**5. Create the report indexes** for the project you deploy against, if you
have not already — see [setup](#setup) step 5.

### Before you expose it

This app can read every user's data by design, and hosting moves it from
localhost to the public internet. `resolveRole()` is the only thing standing
in front of it. Worth considering:

- Password protection or IP restrictions at the host, as a second layer.
- The service account key now lives in a third-party system. If you ever
  suspect exposure, rotate it in the Firebase console — the old key keeps
  working until you do.
- Large CSV exports are served by a serverless function, which caps response
  bodies (around 6 MB on Netlify). A year-long export for a large class can
  approach that, and fails as an opaque function error rather than a clear one.

Already handled: the session cookie sets `secure` under `NODE_ENV=production`,
every page is `force-dynamic`, and the CSV route sends
`Cache-Control: private, no-store` — so no student data is cached at the CDN.
