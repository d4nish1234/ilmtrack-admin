import { requirePermission } from '@/lib/auth/session';
import { listClasses } from '@/lib/data/classes';
import ClassGrid from './class-grid';

export const dynamic = 'force-dynamic';

/**
 * Everyone's landing page: the classes this caller can see, as cards.
 * Teachers see their own; a school admin their school's; a super-admin all,
 * with the owner on each card. Scoped by canSeeClass() in data/classes.ts.
 */
export default async function ClassesPage() {
  const session = await requirePermission('classes:read');
  const classes = await listClasses(session);
  const everyone = session.role === 'super-admin';

  return (
    <>
      <div className="mb-7">
        <h1 className="text-[28px] font-semibold">{everyone ? 'All classes' : 'Your classes'}</h1>
        <p className="mt-1.5 text-[15px] text-muted">
          {everyone
            ? `${classes.length} ${classes.length === 1 ? 'class' : 'classes'} across every teacher.`
            : 'Classes you teach or look after. Create new classes in the ilmTrack app.'}
        </p>
      </div>
      <ClassGrid classes={classes} showOwner={everyone} />
    </>
  );
}
