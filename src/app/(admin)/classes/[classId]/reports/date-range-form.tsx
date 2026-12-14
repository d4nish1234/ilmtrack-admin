'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { reportHref, type ReportParams } from '@/lib/reports/query';
import { parseISODate, toISODate } from '@/lib/reports/range';

/**
 * The report date range: three quick choices, or any two dates.
 *
 * Defaults to this month, as the app does (set by parseRange(), not here).
 * Every choice writes only `from` and `to`, copying the
 * rest of `params` through, so changing dates never changes the report.
 *
 * The custom inputs are held locally so typing a date doesn't navigate on
 * every keystroke; Apply writes the URL.
 */
export default function DateRangeForm({
  classId,
  params,
  fromISO,
  toISO,
}: {
  classId: string;
  params: ReportParams;
  fromISO: string;
  toISO: string;
}) {
  const router = useRouter();
  const today = new Date();
  const presets = [
    { label: 'This month', from: new Date(today.getFullYear(), today.getMonth(), 1) },
    { label: 'Past month', from: monthsBack(today, 1) },
    { label: 'Past 3 months', from: monthsBack(today, 3) },
  ].map((p) => ({ ...p, fromISO: toISODate(p.from), toISO: toISODate(today) }));

  const matched = presets.find((p) => p.fromISO === fromISO && p.toISO === toISO);
  const [custom, setCustom] = useState(!matched);
  const [from, setFrom] = useState(fromISO);
  const [to, setTo] = useState(toISO);

  const go = (nextFrom: string, nextTo: string) => router.push(reportHref(classId, params, { from: nextFrom, to: nextTo }));

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Date range" className="flex flex-wrap gap-2">
        {presets.map((p) => {
          const current = !custom && matched === p;
          return (
            <button
              key={p.label}
              type="button"
              aria-pressed={current}
              onClick={() => {
                setCustom(false);
                go(p.fromISO, p.toISO);
              }}
              className={
                current
                  ? 'h-10 rounded-[10px] border border-accent-solid bg-accent-soft px-3 text-sm font-semibold text-accent'
                  : 'h-10 rounded-[10px] border border-strong bg-surface px-3 text-sm hover:bg-surface-muted'
              }
            >
              {p.label}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={custom}
          onClick={() => setCustom(true)}
          className={
            custom
              ? 'h-10 rounded-[10px] border border-accent-solid bg-accent-soft px-3 text-sm font-semibold text-accent'
              : 'h-10 rounded-[10px] border border-strong bg-surface px-3 text-sm hover:bg-surface-muted'
          }
        >
          Custom…
        </button>
      </div>

      {custom && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(from, to);
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <DateField label="From" value={from} max={to} onChange={setFrom} />
          <DateField label="To" value={to} min={from} onChange={setTo} />
          <button
            type="submit"
            disabled={(from === fromISO && to === toISO) || !parseISODate(from) || !parseISODate(to)}
            className="h-10 rounded-[10px] bg-accent-solid px-4 text-sm font-semibold text-accent-solid-fg disabled:opacity-40"
          >
            Apply
          </button>
        </form>
      )}
    </div>
  );
}

/** A month back from `date`, pinned to month end (Mar 31 → Feb 28), as date-fns does. */
function monthsBack(date: Date, months: number): Date {
  const result = new Date(date.getFullYear(), date.getMonth() - months, date.getDate());
  if (result.getDate() !== date.getDate()) result.setDate(0);
  return result;
}

function DateField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-muted">
      {label}
      <input
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 rounded-[10px] border border-strong bg-surface px-3 text-sm text-body"
      />
    </label>
  );
}
