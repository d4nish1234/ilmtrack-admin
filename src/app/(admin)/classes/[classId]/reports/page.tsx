import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { REPORT_KINDS, REPORT_LABELS, isReportKind, loadClassReport, type ReportKind } from '@/lib/data/reports';
import { MAX_RANGE_DAYS, formatRangeLabel, parseRange } from '@/lib/reports/range';
import { reportHref, type ReportParams } from '@/lib/reports/query';
import DateRangeForm from './date-range-form';
import ReportTable from './report-table';

export const dynamic = 'force-dynamic';

type RawParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** The Reports tab: the same attendance, homework and per-student totals as the app. */
export default async function ClassReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ classId: string }>;
  searchParams: Promise<RawParams>;
}) {
  const session = await requirePermission('reports:read');
  const { classId } = await params;
  const raw = await searchParams;

  const range = parseRange({ from: first(raw.from), to: first(raw.to) });
  const kind: ReportKind = isReportKind(first(raw.kind)) ? (first(raw.kind) as ReportKind) : 'summary';

  /**
   * Spell `from`, `to` and `kind` out in the URL once, so they can't shift
   * silently as "today" moves. parseRange() is idempotent on its own output,
   * so this redirect cannot loop.
   */
  if (first(raw.from) !== range.fromISO || first(raw.to) !== range.toISO || first(raw.kind) !== kind) {
    redirect(
      reportHref(classId, {}, {
        from: range.fromISO,
        to: range.toISO,
        kind,
        // Survives this one redirect so the page can say the range was capped;
        // withParams() drops it from every link after.
        trimmed: range.clamped ? '1' : undefined,
      })
    );
  }

  const current: ReportParams = { from: range.fromISO, to: range.toISO, kind };
  const report = await loadClassReport(session, classId, kind, range);
  if (!report) notFound();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Report" className="flex rounded-[10px] bg-surface-muted p-1">
          {REPORT_KINDS_IN_ORDER.map((option) => (
            <Link
              key={option}
              href={reportHref(classId, current, { kind: option })}
              aria-current={option === kind ? 'page' : undefined}
              className={
                option === kind
                  ? 'rounded-lg bg-surface px-3.5 py-2 text-sm font-semibold shadow-sm'
                  : 'rounded-lg px-3.5 py-2 text-sm text-muted hover:text-body'
              }
            >
              {REPORT_LABELS[option]}
            </Link>
          ))}
        </nav>

        {/* A plain link, so the browser's own download handling applies. */}
        <a
          href={`/api/reports/${classId}/${kind}?from=${range.fromISO}&to=${range.toISO}`}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-strong bg-surface px-4 text-sm font-semibold hover:bg-surface-muted"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
          </svg>
          Download CSV
        </a>
      </div>

      <DateRangeForm classId={classId} params={current} fromISO={range.fromISO} toISO={range.toISO} />

      {first(raw.trimmed) === '1' && (
        <p className="rounded-lg bg-warn-bg p-3 text-sm text-warn-fg">
          That range was longer than {MAX_RANGE_DAYS} days, so it was cut to the most recent {MAX_RANGE_DAYS}.
        </p>
      )}

      <p className="text-sm text-muted">
        {formatRangeLabel(range)} · {report.rows.length} {report.rows.length === 1 ? 'row' : 'rows'}
      </p>

      <ReportTable columns={report.columns} rows={report.rows} totalsRow={report.totalsRow} />
    </div>
  );
}

/** Summary first: it is the one people open the tab for. */
const REPORT_KINDS_IN_ORDER: ReportKind[] = ['summary', ...REPORT_KINDS.filter((k) => k !== 'summary')];
