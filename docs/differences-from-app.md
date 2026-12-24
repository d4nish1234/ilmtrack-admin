# Where the console differs from the app

The console does what the ilmTrack app does, the way the app does it, so the
two don't drift apart (see "Do it the way the app does" in `AGENTS.md`). This
is the list of places where it deliberately doesn't, and the known drift still
to fix. Add to it whenever the console does something differently; remove an
entry once the two match again.

Each entry says what differs, why, and what would bring them back together.

## On purpose

### Org admins can import students
- **App:** only the class owner and accepted co-teachers can add students.
- **Console:** the class's org admins can import too (the `importStudents`
  function allows them).
- **Why:** onboarding a school is the org admin's job, and they shouldn't have
  to be added to every class first.
- **To match:** let org admins add students in the app as well, or drop them
  from `mayAddTo()` in `../ilmTrack/functions/src/enrollment.ts`.

### Import doesn't stop to ask about a similar name
- **App:** a new student whose name is close to one of that parent's children
  is saved only after the teacher answers "Is this the same child?".
- **Console:** a child the school already has under exactly the same name joins
  the class; one with a close name is added as a new student, and the preview
  points it out so the file can be corrected first.
- **Why:** a bulk file has no place to ask that question per row.
- **To match:** let the preview answer it per row.

### Admin SDK actions written before the "use ilmTrack's functions" rule
Link and unlink a co-teacher, transfer a student, and manage organizations
(`src/lib/actions/`) re-implement app logic with the Admin SDK instead of
calling an ilmTrack function. Each one's own differences are in the README
("What linking a teacher does", "Transferring a student").
- **To match:** move each onto an ilmTrack Cloud Function. Future work.

## Known drift, to fix

### Report day boundaries
- **App:** whole days in the device's timezone.
- **Console:** whole days in the server's timezone (`TZ`, see README,
  Deploying, step 3). Set `TZ` to the school's zone and they agree.
