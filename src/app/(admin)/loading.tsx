import { Bone, LoadingLabel } from '@/components/skeleton';

/**
 * Shown the moment you sign in or move between pages, until the page's data
 * arrives. It works because the (admin) layout itself awaits nothing.
 */
export default function Loading() {
  return (
    <>
      <LoadingLabel />
      <Bone className="h-8 w-56" />
      <Bone className="mt-3 mb-7 h-4 w-96 max-w-full" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-4 rounded-2xl border border-subtle bg-surface p-5">
            <Bone className="h-5 w-40" />
            <Bone className="h-4 w-28" />
            <div className="flex gap-6">
              <Bone className="h-10 w-14" />
              <Bone className="h-10 w-14" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
