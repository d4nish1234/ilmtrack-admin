import Link from 'next/link';
import { ACTIVITY_WINDOWS, type ActivityWindow, type Gap } from '@/lib/activity/summarize';

/** Pieces shared by the activity overview and an organization's page. */

export type RawParams = Record<string, string | string[] | undefined>;

export const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** The 7 / 30 / 90 day switch. The window lives in the URL (`?days=`), like report ranges. */
export function WindowSwitch({ path, days }: { path: string; days: ActivityWindow }) {
  return (
    <div className="flex gap-1 text-sm" role="group" aria-label="Period">
      {ACTIVITY_WINDOWS.map((d) => (
        <Link
          key={d}
          href={`${path}?days=${d}`}
          aria-current={d === days ? 'true' : undefined}
          className={
            d === days
              ? 'rounded-lg bg-accent-soft px-3 py-1.5 font-semibold text-accent'
              : 'rounded-lg px-3 py-1.5 text-muted hover:bg-surface-muted hover:text-body'
          }
        >
          Last {d} days
        </Link>
      ))}
    </div>
  );
}

/** "62% (8 of 13)", or a dash when there is nothing to divide. */
export function ratio(part: number, whole: number): string {
  if (whole === 0) return '—';
  return `${Math.round((part / whole) * 100)}% (${part} of ${whole})`;
}

export function hours(minutes: number): string {
  const h = minutes / 60;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
}

/** "3 days ago", "Never". Approximate on purpose: Auth refresh times are hourly. */
export function ago(at: number | undefined, now: number): string {
  if (at === undefined) return 'Never';
  const hrs = (now - at) / 3_600_000;
  if (hrs < 1) return 'Within the hour';
  if (hrs < 24) return `${Math.round(hrs)} h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'Yesterday' : `${days} days ago`;
}

export function GapList({ gaps }: { gaps: Gap[] }) {
  if (gaps.length === 0) {
    return <p className="text-sm text-muted">Nothing stands out for this period.</p>;
  }
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {gaps.map((g, i) => (
        <li
          key={i}
          className={`rounded-lg px-3 py-2 ${g.level === 'warn' ? 'bg-warn-bg text-warn-fg' : 'bg-surface-muted text-body'}`}
        >
          {g.text}
        </li>
      ))}
    </ul>
  );
}

export function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 rounded-2xl border border-subtle bg-surface p-6">
      <h2 className="text-[17px] font-semibold">{title}</h2>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export const th = 'px-3 py-2 text-left font-medium text-muted';
export const td = 'px-3 py-2 align-top';
