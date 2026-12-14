import { redirect } from 'next/navigation';
import { requirePermission } from '@/lib/auth/session';
import { reportHref } from '@/lib/reports/query';

type RawParams = Record<string, string | string[] | undefined>;

/**
 * Old address. Reports now live on each class, at /classes/:id/reports.
 * Kept so bookmarks and links already shared still land somewhere useful.
 */
export default async function OldReportsPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  await requirePermission('reports:read');
  const { classId, ...rest } = await searchParams;
  const id = Array.isArray(classId) ? classId[0] : classId;
  if (!id) redirect('/classes');

  const params = Object.fromEntries(
    Object.entries(rest).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])
  );
  redirect(reportHref(id, {}, params));
}
