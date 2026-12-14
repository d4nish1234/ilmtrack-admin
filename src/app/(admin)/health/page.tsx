import { requirePermission } from '@/lib/auth/session';
import { currentQuota, fetchHealth, healthUrl, readSystemState, type SystemState } from '@/lib/data/health';
import { EMAIL_LIMITS, type CheckLevel, type HealthReport } from '@/types/health';

export const dynamic = 'force-dynamic';

const DOCS = 'https://github.com/d4nish1234/ilmTrack/blob/main/docs/monitoring.md';

/**
 * System health, for super-admins: the levels ilmTrack's `health` function
 * reports (it alone decides ok / warn / fail) and the numbers behind them.
 * What each fail means and what to do: ilmTrack's docs/monitoring.md.
 */
export default async function HealthPage() {
  await requirePermission('system:read');
  const [health, state] = await Promise.all([fetchHealth(), readSystemState()]);
  const checks = health.ok ? health.report.checks : null;

  return (
    <>
      <h1 className="text-[28px] font-semibold">System health</h1>
      <p className="mt-1 text-sm text-muted">
        What ilmTrack&rsquo;s health check reports, and the numbers behind it.{' '}
        <a href={DOCS} className="text-accent underline" target="_blank" rel="noreferrer">
          What each problem means and what to do
        </a>
      </p>

      {health.ok ? (
        <div className={`mt-6 rounded-lg p-3 text-sm ${banner[health.report.status]}`}>
          <strong>{headline[health.report.status]}</strong> · checked {when(Date.parse(health.report.checkedAt))}
        </div>
      ) : (
        <div className="mt-6 rounded-lg bg-danger-bg p-3 text-sm text-danger-fg">
          <strong>{health.reason}.</strong> If this lasts, the functions may be down: check the
          Firebase console&rsquo;s billing page first, then redeploy. <span className="text-xs">({healthUrl()})</span>
        </div>
      )}

      {state === null && (
        <div className="mt-4 rounded-lg bg-warn-bg p-3 text-sm text-warn-fg">
          Couldn&rsquo;t read the numbers from Firestore just now, so only the levels are shown.
          Try again in a minute.
        </div>
      )}

      <Details state={state} checks={checks} />
    </>
  );
}

function Details({ state, checks }: { state: SystemState | null; checks: HealthReport['checks'] | null }) {
  // Without the numbers, show only the levels: "Never" or "None" would be wrong.
  const rows = (r: React.ReactNode) => (state === null ? <Row label="Numbers" value="Unavailable" /> : r);
  const email = state?.email ?? {};
  const push = state?.push ?? {};
  const quota = currentQuota(email);
  return (
    <div className="mt-6 grid gap-4 md:grid-cols-2">
      <Card title="Email (Resend)" level={checks?.email}>
        {rows(
          <>
            <Row label="Sent today (UTC)" value={quota.today === undefined ? 'None recorded today' : `${quota.today} of ${EMAIL_LIMITS.daily}`} />
            <Row label="Sent this month" value={quota.thisMonth === undefined ? 'None recorded this month' : `${quota.thisMonth} of ${EMAIL_LIMITS.monthly}`} />
            <Row label="Last sent" value={when(email.lastSuccessAt)} />
            <Row label="Last failure" value={failure(email.lastFailureAt, email.lastErrorName)} />
            <Row label="Failures in a row" value={String(email.consecutiveFailures ?? 0)} />
          </>
        )}
      </Card>

      <Card title="Push notifications (Expo)" level={checks?.push}>
        {rows(
          <>
            <Row label="Last sent" value={when(push.lastSuccessAt)} />
            <Row
              label="Phones in that send"
              value={push.lastTickets === undefined ? '—' : `${push.lastTickets}, ${push.lastTicketErrors ?? 0} refused by Expo`}
            />
            <Row
              label="Delivered (Apple / Google)"
              value={
                push.receiptsCheckedAt === undefined
                  ? 'Not checked yet'
                  : `${(push.lastReceipts ?? 0) - (push.lastReceiptErrors ?? 0)} of ${push.lastReceipts ?? 0}` +
                    (push.lastReceiptError ? ` (${push.lastReceiptError})` : '')
              }
            />
            <Row label="Last failure" value={failure(push.lastFailureAt, push.lastErrorName)} />
            <Row label="Failures in a row" value={String(push.consecutiveFailures ?? 0)} />
          </>
        )}
      </Card>

      <Card title="Scheduled job: close finished shifts" level={checks?.jobs}>
        {rows(
          <>
            <Row label="Last run" value={when(state?.jobs.closeFinishedShiftsAt)} />
            <Row label="Expected" value="Every 5 minutes" />
          </>
        )}
      </Card>

      <Card title="Database" level={checks?.database}>
        <Row label="Firestore" value={checks?.database === 'ok' ? 'Readable' : '—'} />
      </Card>
    </div>
  );
}

const banner: Record<'ok' | 'warn' | 'fail', string> = {
  ok: 'bg-ok-bg text-ok-fg',
  warn: 'bg-warn-bg text-warn-fg',
  fail: 'bg-danger-bg text-danger-fg',
};

const headline: Record<'ok' | 'warn' | 'fail', string> = {
  ok: 'Everything is working',
  warn: 'Working, but something needs attention soon',
  fail: 'Something is broken and needs fixing',
};

const badge: Record<CheckLevel, string> = {
  ok: 'bg-ok-bg text-ok-fg',
  warn: 'bg-warn-bg text-warn-fg',
  fail: 'bg-danger-bg text-danger-fg',
  unknown: 'bg-surface-muted text-muted',
};

function Card({ title, level, children }: { title: string; level?: CheckLevel; children: React.ReactNode }) {
  const shown = level ?? 'unknown';
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-subtle bg-surface p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${badge[shown]}`}>{shown}</span>
      </div>
      <dl className="flex flex-col gap-1.5 text-sm">{children}</dl>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

function failure(at: number | undefined, name: string | undefined): string {
  return at === undefined ? 'None' : `${when(at)} (${name ?? 'unknown'})`;
}

/** "12 min ago (Dec 14, 3:02 p.m.)", in the server's timezone (TZ). */
function when(at: number | undefined): string {
  if (at === undefined) return 'Never';
  const mins = Math.round((Date.now() - at) / 60_000);
  const ago =
    mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  const stamp = new Date(at).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${ago} (${stamp})`;
}
