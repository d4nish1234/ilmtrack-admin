'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ClassRelation, ClassRow } from '@/lib/data/classes';

const RELATION_LABELS: Record<NonNullable<ClassRelation>, string> = {
  owner: 'Owner',
  'co-teacher': 'Co-teacher',
  'org-admin': 'School admin',
};

export default function ClassGrid({ classes, showOwner }: { classes: ClassRow[]; showOwner: boolean }) {
  const [filter, setFilter] = useState('');

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter((c) =>
      [c.name, c.ownerName, c.ownerEmail, c.orgName ?? ''].some((f) => f.toLowerCase().includes(q))
    );
  }, [classes, filter]);

  if (classes.length === 0) {
    return (
      <p className="rounded-2xl border border-subtle bg-surface px-6 py-10 text-center text-[15px] text-muted">
        You are not on any classes yet. A class shows up here once you create it in the ilmTrack app, or
        once its owner adds you as a co-teacher and you accept.
      </p>
    );
  }

  return (
    <>
      {classes.length > 6 && (
        <label className="mb-5 flex h-11 w-full max-w-sm items-center gap-2 rounded-[10px] border border-strong bg-surface px-3">
          <SearchIcon />
          <span className="sr-only">Find a class</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={showOwner ? 'Find a class, teacher or school' : 'Find a class'}
            className="flex-1 bg-transparent text-sm outline-none"
          />
        </label>
      )}

      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
        {visible.map((c) => (
          <Link
            key={c.id}
            href={`/classes/${c.id}`}
            className="flex flex-col gap-4 rounded-2xl border border-subtle bg-surface p-5 transition-colors hover:border-strong"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-[17px] font-semibold">{c.name}</div>
                <div className="mt-1 truncate text-[13px] text-muted">
                  {showOwner ? `${c.ownerName}${c.orgName ? ` · ${c.orgName}` : ''}` : (c.orgName ?? 'No school')}
                </div>
              </div>
              {c.relation && (
                <span className="rounded-md bg-surface-muted px-2 py-1 text-xs font-medium whitespace-nowrap text-muted">
                  {RELATION_LABELS[c.relation]}
                </span>
              )}
            </div>
            <div className="flex gap-6 text-[13px] text-muted">
              <div>
                <span className="block text-[22px] font-semibold text-body">{c.studentCount}</span>
                {c.studentCount === 1 ? 'student' : 'students'}
              </div>
              <div>
                <span className="block text-[22px] font-semibold text-body">{c.coTeacherCount + 1}</span>
                {c.coTeacherCount === 0 ? 'teacher' : 'teachers'}
              </div>
            </div>
          </Link>
        ))}
      </div>

      {visible.length === 0 && <p className="mt-6 text-sm text-muted">No classes match that search.</p>}
    </>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-faint">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}
