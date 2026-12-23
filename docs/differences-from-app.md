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
  from `mayImport()` in `../ilmTrack/functions/src/importStudents.ts`.

### Import doesn't offer "this child is already in another class"
- **App:** add-student starts from the parent's email and offers to link a
  child already in one of your other classes (`linkExistingStudentToClass`).
- **Console:** each row becomes a new student in this class. Only a match in
  *this* class (same name and a shared parent) is skipped.
- **Why:** a bulk file has no place to ask that question per row. Linking
  copies the student anyway, so the outcome is the same data the app makes
  when you pick "add new".
- **To match:** once the student-identity work makes one id per child, the
  function can enrol an existing child instead of creating a new one.

### Admin SDK actions written before the "use ilmTrack's functions" rule
Link and unlink a co-teacher, transfer a student, and manage organizations
(`src/lib/actions/`) re-implement app logic with the Admin SDK instead of
calling an ilmTrack function. Each one's own differences are in the README
("What linking a teacher does", "Transferring a student").
- **To match:** move each onto an ilmTrack Cloud Function. Future work.

## Known drift, to fix

### Rosters read `students.classId`; the app reads `enrollments`
- **App:** a class's students are its active `enrollments`
  (`getStudentsInClass` in `src/services/enrollment.service.ts`).
- **Console:** the Students tab, reports, and the import's duplicate check read
  `students` where `classId` equals the class.
- **Effect:** a student in two classes is missing here from the one that isn't
  their `classId`. One student today (checked 2026-12-22); more once adding a
  student enrols an existing child instead of copying them.
- **To match:** read rosters from `enrollments`, or from `students.classIds`
  (every class, set by ilmTrack's `syncStudentClasses`) once older students
  have it, before that change ships.

### Transferring a student moves the records of every class they're in
- **App:** homework and attendance belong to a class; removing a student from
  one class leaves the other's records alone.
- **Console:** `transfer-student.ts` re-points all of the student's history,
  whichever class it came from.
- **Effect:** transferring someone who is in two classes takes the second
  class's records along. Don't transfer such a student until this is fixed.
- **To match:** move only records whose `classId` is the class they're leaving.

### Report day boundaries
- **App:** whole days in the device's timezone.
- **Console:** whole days in the server's timezone (`TZ`, see README,
  Deploying, step 3). Set `TZ` to the school's zone and they agree.
