'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { httpsCallable } from 'firebase/functions';
import { clientAuth, clientFunctions } from '@/lib/firebase-client';
import {
  INVITE_EMAILS_PER_DAY,
  readStudentsCsv,
  templateCsv,
  type CsvStudent,
} from '@/lib/import/csv';

/**
 * The student import, in the browser.
 *
 * 1. Download the template, fill it in, upload it.
 * 2. The file is read here and sent to importStudents with dryRun, which
 *    checks every row on the server. Nothing is saved yet.
 * 3. After a confirmation that says how many parents will be emailed, the
 *    same rows are sent again for real.
 *
 * The function is called as the signed-in teacher (clientAuth), so it decides
 * who may add students, as it does for the app. See AGENTS.md.
 */

/** Mirrors ImportResult in ../ilmTrack/functions/src/importStudents.ts. */
type RowResult =
  | { row: number; status: 'ready' | 'created'; firstName: string; lastName: string; parentCount: number; joins?: boolean; similarTo?: string }
  | { row: number; status: 'duplicate'; studentId?: string; sameAsRow?: number }
  | { row: number; status: 'invalid'; message: string };

interface ImportResult {
  dryRun: boolean;
  rows: RowResult[];
  added: number;
  skipped: number;
  invalid: number;
  invites: number;
  /** Real run only. `disabled`: no email could be sent at all. */
  emails?: { sent: number; failed: number; disabled: boolean };
}

type Step =
  | { name: 'start'; error?: string }
  | { name: 'checking'; fileName: string }
  | { name: 'review'; fileName: string; students: CsvStudent[]; lines: number[]; result: ImportResult }
  | { name: 'importing'; fileName: string; students: CsvStudent[]; lines: number[]; result: ImportResult }
  | { name: 'done'; result: ImportResult };

/** Skipped rows, split by why: already in the class, or repeated in the file. */
function skippedBy(rows: RowResult[]) {
  const dupes = rows.filter((r): r is Extract<RowResult, { status: 'duplicate' }> => r.status === 'duplicate');
  return { inClass: dupes.filter((r) => !r.sameAsRow).length, repeated: dupes.filter((r) => r.sameAsRow).length };
}

function skippedText(rows: RowResult[], future: boolean): string[] {
  const { inClass, repeated } = skippedBy(rows);
  const verb = (n: number) => (future ? ', will be skipped' : n === 1 ? ' was skipped' : ' were skipped');
  return [
    inClass > 0 ? `${inClass} already in this class${verb(inClass)}` : '',
    repeated > 0 ? `${repeated} repeated in the file${verb(repeated)}` : '',
  ].filter(Boolean);
}

const callImport = httpsCallable<{ classId: string; students: CsvStudent[]; dryRun: boolean }, ImportResult>(
  clientFunctions,
  'importStudents',
  { timeout: 300_000 }
);

/** The function is called as whoever is signed in to Firebase in this browser: make sure that's this session's user. */
async function signedInAs(uid: string): Promise<boolean> {
  await clientAuth.authStateReady();
  return clientAuth.currentUser?.uid === uid;
}

function explain(err: unknown, during: 'check' | 'import'): string {
  const code = (err as { code?: string }).code ?? '';
  if (code === 'functions/permission-denied') return 'You can’t add students to this class.';
  if (code === 'functions/unauthenticated') return 'Your sign-in has expired. Sign out and sign in again.';
  if (code === 'functions/invalid-argument') return (err as Error).message;
  if (code === 'functions/failed-precondition') return (err as Error).message; // another import is running
  return during === 'check'
    ? 'Could not check the file. Check your connection and try again. Nothing was saved.'
    : 'The import stopped part way. Some students may have been added. Upload the same file again: anyone already added is skipped.';
}

export default function ImportFlow({ classId, className, uid }: { classId: string; className: string; uid: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: 'start' });
  const [dragging, setDragging] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  async function check(file: File) {
    if (!(await signedInAs(uid))) {
      setStep({ name: 'start', error: 'This browser is signed in to a different account than this page. Sign out and sign in again.' });
      return;
    }
    setStep({ name: 'checking', fileName: file.name });
    const read = readStudentsCsv(await file.text());
    if (!read.ok) {
      setStep({ name: 'start', error: read.message });
      return;
    }
    try {
      const { data } = await callImport({ classId, students: read.students, dryRun: true });
      setStep({ name: 'review', fileName: file.name, students: read.students, lines: read.lines, result: data });
    } catch (err) {
      setStep({ name: 'start', error: explain(err, 'check') });
    }
  }

  async function runImport() {
    if (step.name !== 'review') return;
    dialog.current?.close();
    setStep({ ...step, name: 'importing' });
    try {
      const { data } = await callImport({ classId, students: step.students, dryRun: false });
      setStep({ name: 'done', result: data });
      router.refresh(); // the header's student count
    } catch (err) {
      setStep({ name: 'start', error: explain(err, 'import') });
    }
  }

  if (step.name === 'done') {
    const { added, invalid, emails } = step.result;
    const skipped = skippedText(step.result.rows, false);
    const sent = emails?.sent ?? 0;
    const failed = emails?.failed ?? 0;
    return (
      <section className="flex flex-col items-center gap-3 rounded-2xl border border-subtle bg-surface px-7 py-10 text-center">
        <span className="flex h-13 w-13 items-center justify-center rounded-full bg-ok-bg text-ok-fg">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
        </span>
        <h2 role="status" className="text-[22px] font-semibold">
          {added} {added === 1 ? 'student' : 'students'} added to {className}
        </h2>
        <p className="max-w-md text-[15px] text-muted">
          {sent > 0 && `We sent ${sent} parent ${sent === 1 ? 'invite' : 'invites'}. `}
          {skipped.map((t) => `${t}. `)}
          {invalid > 0 && `${invalid} ${invalid === 1 ? 'row that needs' : 'rows that need'} fixing ${invalid === 1 ? 'was' : 'were'} left out. `}
          They show up in the app straight away.
        </p>
        {failed > 0 && (
          <p role="alert" className="max-w-md rounded-lg bg-danger-bg p-3 text-sm text-danger-fg">
            {emails?.disabled
              ? 'Invite emails are turned off here, so none were sent.'
              : `${failed} invite ${failed === 1 ? 'email' : 'emails'} could not be sent, perhaps the daily limit.`}{' '}
            The students are added. Their parents can still join by signing up in the app with the email you gave.
          </p>
        )}
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          <Link href={`/classes/${classId}`} className="inline-flex h-11 items-center rounded-[10px] bg-accent-solid px-4 text-sm font-semibold text-accent-solid-fg">
            See the class list
          </Link>
          <button type="button" onClick={() => setStep({ name: 'start' })} className="h-11 rounded-[10px] border border-strong bg-surface px-4 text-sm font-semibold hover:bg-surface-muted">
            Import another file
          </button>
        </div>
      </section>
    );
  }

  if (step.name === 'review' || step.name === 'importing') {
    const { result, students, lines, fileName } = step;
    const busy = step.name === 'importing';
    const tooMany = result.invites > INVITE_EMAILS_PER_DAY;
    return (
      <section className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[19px] font-semibold">Check the list</h2>
            <p className="mt-1 text-sm text-muted">
              {fileName} · {students.length} {students.length === 1 ? 'row' : 'rows'}. Nothing is saved yet.
            </p>
          </div>
          <button type="button" disabled={busy} onClick={() => setStep({ name: 'start' })} className="h-10 rounded-[10px] border border-strong bg-surface px-3.5 text-sm hover:bg-surface-muted disabled:opacity-50">
            Choose a different file
          </button>
        </div>

        <div className="flex flex-wrap gap-2 text-[13px] font-medium">
          <span className="rounded-full bg-ok-bg px-2.5 py-1 text-ok-fg">{result.added} ready to add</span>
          {skippedText(result.rows, true).map((t) => (
            <span key={t} className="rounded-full bg-surface-muted px-2.5 py-1 text-muted">{t}</span>
          ))}
          {result.invalid > 0 && <span className="rounded-full bg-danger-bg px-2.5 py-1 text-danger-fg">{result.invalid} {result.invalid === 1 ? 'needs' : 'need'} fixing</span>}
        </div>

        <div className="max-h-[480px] overflow-auto rounded-xl border border-subtle">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-left text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Line</th>
                <th className="px-4 py-2.5 font-semibold">Student</th>
                <th className="px-4 py-2.5 font-semibold">Parent emails</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {result.rows.map((r) => {
                const s = students[r.row - 1];
                return (
                  <tr key={r.row}>
                    <td className="px-4 py-2.5 text-muted tabular-nums">{lines[r.row - 1]}</td>
                    <td className="px-4 py-2.5 font-medium">{`${s.firstName} ${s.lastName}`.trim() || '—'}</td>
                    <td className="px-4 py-2.5 text-muted">{s.parents.map((p) => p.email).filter(Boolean).join(', ') || '—'}</td>
                    <td className="px-4 py-2.5">
                      <RowStatus result={r} lines={lines} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {result.invalid > 0 && (
          <p className="text-[13px] text-muted">
            Rows that need fixing are left out. Fix them in your file and upload it again later: students already added are skipped.
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={result.added === 0 || busy}
            onClick={() => dialog.current?.showModal()}
            className="h-11 rounded-[10px] bg-accent-solid px-5 text-sm font-semibold text-accent-solid-fg hover:opacity-90 disabled:opacity-40"
          >
            {busy ? 'Adding students…' : result.added === 0 ? 'Nothing to add' : `Import ${result.added} ${result.added === 1 ? 'student' : 'students'}`}
          </button>
        </div>

        <dialog ref={dialog} aria-labelledby="confirm-title" className="m-auto w-[min(480px,calc(100%-32px))] rounded-2xl border border-subtle bg-surface p-0 text-body backdrop:bg-black/40">
          <div className="flex flex-col gap-4 p-6">
            <h3 id="confirm-title" className="text-lg font-semibold">
              Add {result.added} {result.added === 1 ? 'student' : 'students'} and email parents?
            </h3>
            <p className="text-[15px] leading-relaxed">
              <strong className="font-semibold">{result.invites} invite {result.invites === 1 ? 'email' : 'emails'}</strong>{' '}
              will be sent, one to each parent of a new student. Parents with more than one child in this list will get an invite for each
              child.
            </p>
            {tooMany && (
              <p className="rounded-lg bg-danger-bg p-3 text-sm text-danger-fg">
                That&rsquo;s more than the {INVITE_EMAILS_PER_DAY} emails we can send in a day, so some parents won&rsquo;t get
                theirs. Consider importing part of the list today and the rest tomorrow.
              </p>
            )}
            <p className="text-sm text-muted">The students are added even if an email doesn&rsquo;t arrive. Parents can still join by signing up in the app with that email.</p>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => dialog.current?.close()} className="h-11 rounded-[10px] border border-strong bg-surface px-4 text-sm font-semibold hover:bg-surface-muted">
                Cancel
              </button>
              <button type="button" onClick={runImport} className="h-11 rounded-[10px] bg-accent-solid px-4 text-sm font-semibold text-accent-solid-fg hover:opacity-90">
                Add students and send emails
              </button>
            </div>
          </div>
        </dialog>
      </section>
    );
  }

  const checking = step.name === 'checking';
  return (
    <div className="flex flex-col gap-5">
      {step.name === 'start' && step.error && (
        <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger-fg">
          {step.error}
        </p>
      )}

      <section className="flex flex-col gap-4 rounded-2xl border border-subtle bg-surface p-7">
        <div>
          <h2 className="text-[19px] font-semibold">1. Fill in the template</h2>
          <p className="mt-1 text-sm text-muted">One row per student. Works in Excel, Google Sheets or Numbers. Save it as CSV.</p>
        </div>
        <ul className="list-disc pl-5 text-sm leading-7 text-muted">
          <li>Each student needs at least one parent with a first name, last name and email. That&rsquo;s where their invite goes.</li>
          <li>Brothers and sisters can share a parent email.</li>
          <li>Up to 200 students per file.</li>
        </ul>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(templateCsv())}`}
          download="ilmtrack-students-template.csv"
          className="inline-flex h-11 items-center gap-2 self-start rounded-[10px] border border-strong bg-surface px-4 text-sm font-semibold hover:bg-surface-muted"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
          </svg>
          Download template
        </a>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-subtle bg-surface p-7">
        <h2 className="text-[19px] font-semibold">2. Upload it</h2>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file && !checking) void check(file);
          }}
          className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-12 text-center ${
            dragging ? 'border-accent-solid bg-accent-soft' : 'border-strong bg-canvas'
          }`}
        >
          {checking ? (
            <>
              <span aria-hidden="true" className="h-9 w-9 animate-spin rounded-full border-4 border-accent-soft border-t-accent-solid" />
              <span role="status" className="text-base font-semibold">Checking {step.fileName}…</span>
            </>
          ) : (
            <>
              <span className="text-base font-semibold">Drop your CSV here, or click to choose it</span>
              <span className="text-sm text-muted">Nothing is saved until you check the list and press Import.</span>
            </>
          )}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={checking}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void check(file);
            }}
          />
        </label>
      </section>
    </div>
  );
}

function RowStatus({ result, lines }: { result: RowResult; lines: number[] }) {
  switch (result.status) {
    case 'ready':
    case 'created':
      if (result.joins) return <span className="font-medium text-ok-fg">Already at the school, joins this class</span>;
      return (
        <span className="font-medium text-ok-fg">
          Ready
          {result.similarTo && (
            <span className="block font-normal text-body">
              Same child as {result.similarTo}? If so, use that spelling in your file and upload it again. Otherwise
              they&rsquo;re added as a new student.
            </span>
          )}
        </span>
      );
    case 'duplicate':
      return (
        <span className="text-muted">
          {result.sameAsRow ? `Same as line ${lines[result.sameAsRow - 1]}, skipped` : 'Already in class, skipped'}
        </span>
      );
    case 'invalid':
      return <span className="font-medium text-danger-fg">{result.message}</span>;
  }
}
