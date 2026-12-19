<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:project-notes -->

# ilmTrack Admin — project notes

Support console for the ilmTrack mobile app (`../ilmTrack`, Expo/React Native).
Read `README.md` first; read `../ilmTrack/CLAUDE.md` for the Firestore data model.

- **ilmTrack is the source of truth for every feature; this console is a
  terminal onto it.** Everything users do (adding students, inviting
  teachers, homework, attendance, timekeeping) is built in `../ilmTrack`:
  its app, services and Cloud Functions. This console is for the
  super-admin to look around and do things here and there, and it should do
  them by reusing what ilmTrack already does, ideally its Cloud Functions.
  - **Do not build new behaviour here.** No new Cloud Functions, triggers or
    business rules for the console. If a feature needs new logic, it belongs
    in ilmTrack first, and the console calls it.
  - **Do not change ilmTrack's behaviour from here.** Its rules, functions,
    app code and data model change only as ilmTrack work, decided on its own
    terms.
  - **Editing ilmTrack is fine** for dev tooling that changes none of that:
    the local emulator setup, demo seed data, docs, and gitignored local env
    files. That tooling lives in ilmTrack because it owns the Firebase
    project (see "Running locally" in `../ilmTrack/CLAUDE.md`).
  - **Existing exceptions.** Some console actions predate this rule and
    re-implement app logic with the Admin SDK instead of calling ilmTrack:
    `src/lib/actions/` (link/unlink teacher, transfer student, manage org).
    Don't extend that pattern. Moving them onto ilmTrack functions is future
    work, not something to do in passing.
- **Do it the way the app does.** When the console offers something the app
  also does (adding students, reports, inviting teachers), it must behave the
  same: the same rules, the same defaults, the same wording where it can, so
  a teacher gets the same result in either place and the two don't drift.
  Before building or changing a feature, read how `../ilmTrack` does it and
  match it. If the console has to differ, write the difference down in
  `docs/differences-from-app.md` (what, why, and what would bring them back
  together) in the same change. A difference that isn't listed there is a bug.
  The same goes for the other direction: when an ilmTrack change alters
  something the console mirrors, update the console or add the entry.
- **Call ilmTrack's functions from the browser, as the user.** When the
  console uses an ilmTrack Cloud Function, call it with `clientFunctions`
  (`src/lib/firebase-client.ts`) so it runs as the signed-in person, just as
  when the app calls it. The function decides what they may do; the console
  only mirrors that to show or hide a button. `importStudents` is the model.
- **All data access is server-side** via `firebase-admin` (`src/lib/firebase-admin.ts`),
  which bypasses security rules. The browser never queries Firestore —
  `src/lib/firebase-client.ts` exports auth and Cloud Functions only, and
  deliberately no Firestore.
- **Authorization is this app's job.** Every page calls `requirePermission()`
  and every route handler calls `requireApiPermission()`
  (`src/lib/auth/session.ts`). Permissions live in one table in
  `src/lib/auth/roles.ts`. Do not add a page or endpoint without a guard.
  The `(admin)` shell layout is the sole exception — it calls
  `requireSession()`, because any role may render a header.
- **Two kinds of user**, both resolved by `resolveRole()` in
  `src/lib/auth/session.ts`: super-admins (`ADMIN_EMAILS` + a granted custom
  claim) and teachers (verified email + `users/{uid}.role == 'teacher'`).
  Sign-in and every later request go through that one function; keep it that
  way so a cookie can never be minted for an account `getSession()` would
  then reject.
- **Class visibility** is decided in one place: `canSeeClass()` in
  `src/lib/data/classes.ts`, reached by `getVisibleClass()` and
  `visibleClassDocs()`. Scope new roles there, not in pages. It reads the
  class document, never `users/{uid}.adminClassIds` — that array is a lookup
  hint and is known to drift.
- **Types in `src/types/` are hand-copied** from `../ilmTrack/src/types/`
  because the two apps use different Firebase SDKs (different `Timestamp`
  classes). Keep them in sync by hand. `src/lib/reports/rows.ts` is a
  hand-port of `../ilmTrack/src/utils/reportUtils.ts` for the same reason —
  keep the arithmetic identical so both surfaces report the same totals.
- **Report state lives in the URL**, and each control writes exactly one
  parameter and copies the rest (`src/lib/reports/query.ts`). The class is in
  the path (`/classes/:id/reports`). That is what keeps the report switcher
  from disturbing the date range and vice versa; do not move either into
  component state.
- **The `(admin)` layout must not await anything.** Per the Next.js docs, a
  layout that reads cookies or data blocks navigation and stops `loading.tsx`
  from showing; that was the long blank wait after signing in. Anything that
  needs the session goes in a component under its own `<Suspense>` (see
  `SessionNav` in `src/app/(admin)/layout.tsx`).
- **Report date ranges are filtered by Firestore**, which needs the two
  composite indexes named in `src/lib/data/reports.ts` and in the README's
  setup steps. Adding a range filter to a query needs a composite index;
  equality filters alone do not. Those indexes serve only this console — the
  app's rules force an identity filter into every list query, so it can never
  issue these.
- **Mutations must be safe to re-run.** Both write actions in
  `src/lib/actions/` are designed so an interrupted run is fixed by running it
  again: writes set absolute values, never relative ones, and
  `transfer-student.ts` moves history *before* the student doc for that
  reason. Counters are the exception — they go in a transaction and are
  derived from a real count.
- **Shared parent email means siblings, not duplicates.** Most families have
  several children enrolled. Only the same name *and* a shared parent
  indicates one child recorded twice; see the guard in `transfer-student.ts`.
- **Tests need the Firestore emulator**: `cd ../ilmTrack && firebase
  emulators:start --only firestore`, then `npm test`. They never touch production.
- **Scripts run through `tsx` as CommonJS** (no `"type": "module"`), so no
  top-level `await` in `scripts/` — wrap in `main()`.

<!-- END:project-notes -->
