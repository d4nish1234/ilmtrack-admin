import 'server-only';

import { getAdminDb } from '@/lib/firebase-admin';
import type { EmailState, HealthReport, JobsState, PushState } from '@/types/health';

/**
 * The system health page's data, from two places:
 *
 *   - the levels, from ilmTrack's public `health` function, so ok / warn /
 *     fail is decided only there (functions/src/healthCore.ts);
 *   - the numbers behind them, from the `system/*` documents that ilmTrack's
 *     functions record (functions/src/systemStatus.ts), read with the Admin SDK.
 *
 * The URL follows the Firebase project, so moving ilmTrack to another project
 * needs no change here.
 *
 * Fetched from the server, not the browser as other ilmTrack functions are
 * (AGENTS.md): `health` is public and acts for nobody, so there is no user to
 * call it as, and it sends no CORS headers for a browser to read it.
 */
export function healthUrl(): string {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (process.env.FIREBASE_USE_EMULATOR === 'true') {
    const host = process.env.FIREBASE_EMULATOR_HOST || '127.0.0.1';
    return `http://${host}:5201/${projectId || 'demo-ilmtrack'}/us-central1/health`;
  }
  return `https://us-central1-${projectId}.cloudfunctions.net/health`;
}

export type HealthFetch =
  | { ok: true; report: HealthReport; httpStatus: number }
  | { ok: false; reason: string };

/** Asks the health function. It answers 503 on fail, with the report all the same. */
export async function fetchHealth(): Promise<HealthFetch> {
  try {
    const res = await fetch(healthUrl(), { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const body = (await res.json().catch(() => null)) as HealthReport | null;
    if (!body || typeof body.status !== 'string' || !body.checks) {
      return { ok: false, reason: `No health report (HTTP ${res.status})` };
    }
    return { ok: true, report: body, httpStatus: res.status };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ok: false, reason: timedOut ? 'No answer within 10 seconds' : 'Could not reach the health check' };
  }
}

const ms = (t: unknown): number | undefined =>
  t && typeof (t as { toMillis?: unknown }).toMillis === 'function'
    ? (t as { toMillis: () => number }).toMillis()
    : undefined;

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

export interface SystemState {
  email: EmailState;
  push: PushState;
  jobs: JobsState;
}

/**
 * The recorded numbers, or null when Firestore can't be read (the page says
 * so instead of failing). Plain values only, so they can go to the page as
 * they are.
 */
export async function readSystemState(): Promise<SystemState | null> {
  try {
    return await readSystemDocs();
  } catch (error) {
    console.error('Could not read system health documents:', error);
    return null;
  }
}

async function readSystemDocs(): Promise<SystemState> {
  const db = getAdminDb();
  const col = db.collection('system');
  const [e, p, j] = (await db.getAll(col.doc('email'), col.doc('push'), col.doc('jobs'))).map((d) => d.data() ?? {});
  return {
    email: {
      lastSuccessAt: ms(e.lastSuccessAt),
      lastFailureAt: ms(e.lastFailureAt),
      lastErrorName: str(e.lastErrorName),
      consecutiveFailures: num(e.consecutiveFailures),
      dailyUsed: num(e.dailyUsed),
      monthlyUsed: num(e.monthlyUsed),
      quotaReadAt: ms(e.quotaReadAt),
    },
    push: {
      lastSuccessAt: ms(p.lastSuccessAt),
      lastFailureAt: ms(p.lastFailureAt),
      lastErrorName: str(p.lastErrorName),
      consecutiveFailures: num(p.consecutiveFailures),
      lastTickets: num(p.lastTickets),
      lastTicketErrors: num(p.lastTicketErrors),
      receiptsCheckedAt: ms(p.receiptsCheckedAt),
      lastReceipts: num(p.lastReceipts),
      lastReceiptErrors: num(p.lastReceiptErrors),
      lastReceiptError: str(p.lastReceiptError),
    },
    jobs: { closeFinishedShiftsAt: ms(j.closeFinishedShifts?.lastRunAt) },
  };
}

/**
 * Resend's daily count resets at midnight UTC and the monthly one each month,
 * so a number read on an earlier day (or month) says nothing about now.
 */
export function currentQuota(email: EmailState, now = Date.now()): { today?: number; thisMonth?: number } {
  if (email.quotaReadAt === undefined) return {};
  const read = new Date(email.quotaReadAt).toISOString();
  const at = new Date(now).toISOString();
  return {
    today: read.slice(0, 10) === at.slice(0, 10) ? email.dailyUsed : undefined,
    thisMonth: read.slice(0, 7) === at.slice(0, 7) ? email.monthlyUsed : undefined,
  };
}
