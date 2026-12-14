/**
 * The system health page's data helpers (src/lib/data/health.ts) and who may
 * see the page. No emulator needed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { can } from '@/lib/auth/roles';
import { currentQuota, fetchHealth, healthUrl, readSystemState } from '@/lib/data/health';

// Firestore that can't be read, for readSystemState. Nothing else here touches it.
vi.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('unavailable');
  },
}));

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  vi.unstubAllGlobals();
});

describe('who sees system health', () => {
  it('is super-admins only', () => {
    expect(can('super-admin', 'system:read')).toBe(true);
    expect(can('org-admin', 'system:read')).toBe(false);
    expect(can('teacher', 'system:read')).toBe(false);
  });
});

describe('healthUrl', () => {
  it('follows the Firebase project, or the emulator', () => {
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'my-proj';
    process.env.FIREBASE_USE_EMULATOR = 'false';
    expect(healthUrl()).toBe('https://us-central1-my-proj.cloudfunctions.net/health');
    process.env.FIREBASE_USE_EMULATOR = 'true';
    process.env.FIREBASE_EMULATOR_HOST = '127.0.0.1';
    expect(healthUrl()).toBe('http://127.0.0.1:5201/my-proj/us-central1/health');
  });
});

describe('currentQuota', () => {
  const now = Date.parse('2026-12-14T15:00:00Z');

  it('shows counts read today and this month (UTC)', () => {
    const read = Date.parse('2026-12-14T09:00:00Z');
    expect(currentQuota({ dailyUsed: 12, monthlyUsed: 300, quotaReadAt: read }, now)).toEqual({ today: 12, thisMonth: 300 });
  });

  it('drops a daily count from an earlier day, and a monthly one from an earlier month', () => {
    expect(currentQuota({ dailyUsed: 12, monthlyUsed: 300, quotaReadAt: Date.parse('2026-12-13T23:00:00Z') }, now)).toEqual({
      today: undefined,
      thisMonth: 300,
    });
    expect(currentQuota({ dailyUsed: 12, monthlyUsed: 300, quotaReadAt: Date.parse('2026-11-30T23:00:00Z') }, now)).toEqual({
      today: undefined,
      thisMonth: undefined,
    });
    expect(currentQuota({}, now)).toEqual({});
  });
});

describe('fetchHealth', () => {
  const report = { status: 'fail', checks: { database: 'ok', email: 'fail', push: 'ok', jobs: 'ok' }, checkedAt: 'x' };

  it('reads the report from a 503 as well as a 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(report), { status: 503 })));
    expect(await fetchHealth()).toEqual({ ok: true, report, httpStatus: 503 });
  });

  it('says so when there is no report, or no answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not found', { status: 404 })));
    expect(await fetchHealth()).toEqual({ ok: false, reason: 'No health report (HTTP 404)' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect(await fetchHealth()).toEqual({ ok: false, reason: 'Could not reach the health check' });
  });
});

describe('readSystemState', () => {
  it('returns null, not an error page, when Firestore cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await readSystemState()).toBeNull();
    error.mockRestore();
  });
});
