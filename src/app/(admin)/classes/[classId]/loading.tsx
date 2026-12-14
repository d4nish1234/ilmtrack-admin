import { LoadingLabel, TableSkeleton } from '@/components/skeleton';

/** A class tab loading. The class header and tabs above stay in place. */
export default function Loading() {
  return (
    <>
      <LoadingLabel />
      <TableSkeleton />
    </>
  );
}
