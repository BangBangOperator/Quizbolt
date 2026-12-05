// Grey shimmering placeholders shown while data loads. Purely visual, hidden from screen readers
// (the page announces loading through aria-busy / a status message instead).
export function Skeleton({ width, height = 16, radius = 8, className = "" }) {
  return <span className={`skeleton ${className}`} style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

export function CategoryGridSkeleton({ count = 4, className = "category-grid" }) {
  return (
    <div className={className} aria-busy="true" aria-label="Loading categories" role="status">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton skeleton-card" aria-hidden="true" />
      ))}
    </div>
  );
}

export function RowsSkeleton({ rows = 3 }) {
  return (
    <div className="skeleton-rows" aria-busy="true" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i} aria-hidden="true">
          <Skeleton width={34} height={34} radius={999} />
          <span className="skeleton-lines">
            <Skeleton width="60%" height={13} />
            <Skeleton width="35%" height={11} />
          </span>
        </div>
      ))}
    </div>
  );
}
