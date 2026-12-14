/** Grey placeholder blocks shown while a page loads. */
export function Bone({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-surface-muted ${className}`} />;
}

/** Announced to screen readers once, so a skeleton isn't silent. */
export function LoadingLabel() {
  return (
    <span role="status" className="sr-only">
      Loading…
    </span>
  );
}

/** Placeholder rows for a table that is loading. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-subtle bg-surface">
      <div className="h-11 bg-surface-muted" />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-6 border-t border-subtle px-5 py-4">
          <Bone className="h-4 w-40" />
          <Bone className="h-4 w-56" />
          <Bone className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
