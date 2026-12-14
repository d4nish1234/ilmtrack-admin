import { describe, expect, it } from 'vitest';
import { parseCsv, readStudentsCsv, templateCsv, TEMPLATE_COLUMNS } from '@/lib/import/csv';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and line breaks inside quotes', () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\r\nx,y,z,w')).toEqual([
      ['a', 'b, c', 'say "hi"', 'two\nlines'],
      ['x', 'y', 'z', 'w'],
    ]);
  });

  it("drops Excel's byte-order mark and a trailing newline", () => {
    expect(parseCsv('﻿a,b\n')).toEqual([['a', 'b']]);
  });
});

describe('readStudentsCsv', () => {
  it('reads the template back as one student with two parents', () => {
    const result = readStudentsCsv(templateCsv());
    expect(result).toEqual({
      ok: true,
      lines: [2],
      students: [
        {
          firstName: 'Fatima',
          lastName: 'Ali',
          parents: [
            { firstName: 'Zainab', lastName: 'Ali', email: 'zainab.ali@example.com' },
            { firstName: 'Omar', lastName: 'Ali', email: 'omar.ali@example.com' },
          ],
        },
      ],
    });
  });

  it('accepts headings in any order and case, and skips blank lines, keeping line numbers', () => {
    const csv = 'Parent1 Email,Student First Name,student_last_name,parent1_first_name,parent1_last_name\n,,,,\nz@x.co,Musa,R,Imran,R\n';
    const result = readStudentsCsv(csv);
    expect(result.ok && result.lines).toEqual([3]);
    expect(result.ok && result.students[0]).toMatchObject({ firstName: 'Musa', parents: [{ email: 'z@x.co' }, { email: '' }] });
  });

  it('refuses a file that was not saved as UTF-8, rather than mangling names', () => {
    const latin1 = new TextDecoder('utf-8').decode(new Uint8Array([0x46, 0xe2, 0x74, 0x69, 0x6d, 0x61])); // "Fâtima" in Windows-1252
    const result = readStudentsCsv(`${templateCsv().split('\n')[0]}\n${latin1},Ali,Z,A,z@x.co,,,\n`);
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.message).toMatch(/CSV UTF-8/);
  });

  it('names missing columns', () => {
    const result = readStudentsCsv('student_first_name,student_last_name\nA,B');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain('parent1_first_name, parent1_last_name, parent1_email');
  });

  it('refuses more than 200 students', () => {
    const rows = Array.from({ length: 201 }, (_, i) => `S${i},X,P,X,p@x.co`);
    const result = readStudentsCsv([TEMPLATE_COLUMNS.slice(0, 5).join(','), ...rows].join('\n'));
    expect(!result.ok && result.message).toContain('201');
  });
});
