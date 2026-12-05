export default function EmptyState({ emoji = "🫥", title, text, children }) {
  return (
    <div className="no-results" role="status">
      <span className="empty-emoji" aria-hidden="true">{emoji}</span>
      <strong>{title}</strong>
      {text && <span>{text}</span>}
      {children}
    </div>
  );
}
