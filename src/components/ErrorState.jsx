import { Icon } from "@/components/Icon";

// Shown when something failed to load. `compact` is for small cards, the default fills a page section.
export default function ErrorState({
  title = "Something went wrong",
  error,
  onRetry,
  retryLabel = "Try again",
  compact = false,
  children,
}) {
  const offline = error?.code === "offline";
  return (
    <div className={`error-state${compact ? " compact" : ""}`} role="alert">
      <span className="error-icon" aria-hidden="true">
        <Icon name={offline ? "bell" : "close"} size={compact ? 18 : 24} />
      </span>
      <strong>{offline ? "You're offline" : title}</strong>
      <span>{error?.message || "Please check your connection and try again."}</span>
      <div className="error-actions">
        {onRetry && (
          <button className="secondary-btn" onClick={onRetry}>
            <Icon name="refresh" size={16} /> {retryLabel}
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
