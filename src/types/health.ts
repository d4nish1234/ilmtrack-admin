/**
 * Hand-copied from ../ilmTrack/functions/src/healthCore.ts (the public report
 * and the limits) and systemStatus.ts (the `system/*` documents). Keep them in
 * step. The console never decides ok / warn / fail itself: it shows the
 * levels the ilmTrack `health` function returns, and the numbers behind them.
 */

export type Level = 'ok' | 'warn' | 'fail';
export type CheckLevel = Level | 'unknown';

export interface HealthReport {
  status: Level;
  checks: { database: CheckLevel; email: CheckLevel; push: CheckLevel; jobs: CheckLevel };
  checkedAt: string;
}

/** Resend's free plan, and where the health check starts warning. */
export const EMAIL_LIMITS = { daily: 100, monthly: 3000, dailyWarn: 80, monthlyWarn: 2400 };

/** system/email, with times as epoch ms. */
export interface EmailState {
  lastSuccessAt?: number;
  lastFailureAt?: number;
  lastErrorName?: string;
  consecutiveFailures?: number;
  dailyUsed?: number;
  monthlyUsed?: number;
  quotaReadAt?: number;
}

/** system/push, with times as epoch ms. */
export interface PushState {
  lastSuccessAt?: number;
  lastFailureAt?: number;
  lastErrorName?: string;
  consecutiveFailures?: number;
  lastTickets?: number;
  lastTicketErrors?: number;
  /** Delivery receipts (Apple / Google, via Expo) for that send, checked ~15 min later. */
  receiptsCheckedAt?: number;
  lastReceipts?: number;
  lastReceiptErrors?: number;
  lastReceiptError?: string;
}

/** system/jobs, with times as epoch ms. */
export interface JobsState {
  closeFinishedShiftsAt?: number;
}
