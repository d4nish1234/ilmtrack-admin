import { NextResponse } from 'next/server';
import { ApiAuthError, requireApiPermission } from '@/lib/auth/session';
import { listVisibleClasses } from '@/lib/data/classes';

/**
 * GET /api/classes: the classes this caller can see, as { id, name }.
 *
 * For the student transfer picker, which loads it only when opened. Scoped by
 * canSeeClass() like every other class list.
 */
export async function GET() {
  try {
    const session = await requireApiPermission('students:transfer');
    return NextResponse.json({ classes: await listVisibleClasses(session) });
  } catch (error) {
    if (error instanceof ApiAuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('list classes failed:', error);
    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 });
  }
}
