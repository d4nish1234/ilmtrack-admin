/**
 * Reading a class list from CSV, for the student import.
 *
 * This only turns the file into rows. Every rule (required fields, valid
 * emails, duplicates) is checked by the importStudents Cloud Function in
 * ilmTrack, whose dry run gives the preview, so the two can't disagree.
 *
 * Pure module: used by the import page in the browser and by unit tests.
 */

/**
 * Invite emails the import should send in one day without a stronger warning.
 * The Resend free plan sends 100 a day; past that, invite emails fail quietly
 * (sendParentInviteEmail logs and moves on). Raise this when the plan does.
 */
export const INVITE_EMAILS_PER_DAY = 100;

/** Same as IMPORT_LIMITS.maxRows in ../ilmTrack/functions/src/importStudentsCore.ts. */
export const MAX_IMPORT_ROWS = 200;

export const TEMPLATE_COLUMNS = [
  'student_first_name',
  'student_last_name',
  'parent1_first_name',
  'parent1_last_name',
  'parent1_email',
  'parent2_first_name',
  'parent2_last_name',
  'parent2_email',
] as const;

const REQUIRED_COLUMNS = TEMPLATE_COLUMNS.slice(0, 5);

/** The template file: the headers and one example row. */
export function templateCsv(): string {
  return [
    TEMPLATE_COLUMNS.join(','),
    'Fatima,Ali,Zainab,Ali,zainab.ali@example.com,Omar,Ali,omar.ali@example.com',
  ].join('\r\n') + '\r\n';
}

/**
 * Split CSV text into rows of cells. Handles quoted cells, "" inside quotes,
 * commas and line breaks inside quotes, CRLF or LF, and the byte-order mark
 * Excel adds.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export interface CsvStudent {
  firstName: string;
  lastName: string;
  parents: { firstName: string; lastName: string; email: string }[];
}

export type ReadResult =
  | {
      ok: true;
      students: CsvStudent[];
      /** The spreadsheet line each student came from (header is line 1). */
      lines: number[];
    }
  | { ok: false; message: string };

const normalizeHeader = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Turn a CSV file into the students to send, or say what is wrong with the file. */
export function readStudentsCsv(text: string): ReadResult {
  // The browser reads the file as UTF-8 and turns bytes it can't read into
  // U+FFFD. That happens when Excel saves plain "CSV" rather than "CSV UTF-8":
  // an accented name would be saved as "F�tima" without this check.
  if (text.includes('\uFFFD')) {
    return {
      ok: false,
      message: 'Some letters in this file can’t be read. In Excel, save it as “CSV UTF-8” (File › Save As), then upload it again.',
    };
  }
  const table = parseCsv(text);
  if (table.length === 0) return { ok: false, message: 'The file is empty.' };

  const headers = table[0].map(normalizeHeader);
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    return {
      ok: false,
      message: `The file is missing ${missing.length === 1 ? 'the column' : 'these columns'}: ${missing.join(', ')}. Start from the template so the headings match.`,
    };
  }

  const at = (cells: string[], column: string) => {
    const i = headers.indexOf(column);
    return i >= 0 ? (cells[i] ?? '').trim() : '';
  };

  const students: CsvStudent[] = [];
  const lines: number[] = [];
  table.slice(1).forEach((cells, i) => {
    if (cells.every((c) => c.trim() === '')) return; // blank line
    students.push({
      firstName: at(cells, 'student_first_name'),
      lastName: at(cells, 'student_last_name'),
      parents: [1, 2].map((n) => ({
        firstName: at(cells, `parent${n}_first_name`),
        lastName: at(cells, `parent${n}_last_name`),
        email: at(cells, `parent${n}_email`),
      })),
    });
    lines.push(i + 2);
  });

  if (students.length === 0) return { ok: false, message: 'The file has headings but no students.' };
  if (students.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      message: `The file has ${students.length} students. Please split it into files of ${MAX_IMPORT_ROWS} or fewer.`,
    };
  }
  return { ok: true, students, lines };
}
