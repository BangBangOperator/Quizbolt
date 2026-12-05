import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { RowsSkeleton } from "@/components/Skeleton";
import ErrorState from "@/components/ErrorState";
import { getNotifications } from "@/api";
import { useAsync } from "@/hooks/useAsync";
import { useApp } from "@/context/AppContext";

// Bell button + dropdown panel.
export default function Notifications() {
  const { prefs } = useApp();
  const { data, error, loading, reload } = useAsync(getNotifications, []);
  const [open, setOpen] = useState(false);
  const [showDot, setShowDot] = useState(true);
  const [readIds, setReadIds] = useState(() => new Set());
  const wrapRef = useRef(null);
  const readTimer = useRef(null);

  const visible = (data ?? []).filter((n) => prefs[n.type]).map((n) => ({ ...n, unread: n.unread && !readIds.has(n.id) }));
  const newCount = visible.filter((n) => n.unread).length;

  function openPanel() {
    clearTimeout(readTimer.current);
    setOpen(true);
    setShowDot(false);
  }

  function closePanel() {
    setOpen(false);
    // mark everything as read once the panel has finished closing
    readTimer.current = setTimeout(() => setReadIds((ids) => new Set([...ids, ...(data ?? []).map((n) => n.id)])), 300);
  }

  useEffect(() => () => clearTimeout(readTimer.current), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) closePanel();
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") closePanel();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, data]);

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        className="round-btn notification"
        aria-label="Notifications"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => (open ? closePanel() : openPanel())}
      >
        <Icon name="bell" size={19} />
        <i className={showDot && newCount > 0 ? "" : "gone"} />
      </button>
      <div className={open ? "notif-panel open" : "notif-panel"} role="region" aria-label="Notifications" aria-hidden={!open}>
        <div className="notif-head">
          <strong>Notifications</strong>
          {newCount > 0 && <span className="notif-new">{newCount} new</span>}
        </div>
        <ul className="notif-list">
          {loading && !data && (
            <li>
              <RowsSkeleton rows={3} />
            </li>
          )}
          {error && !data && (
            <li>
              <ErrorState compact title="Couldn't load notifications" error={error} onRetry={reload} />
            </li>
          )}
          {data && visible.length === 0 && <li className="notif-empty">You're all caught up. Nothing new here.</li>}
          {visible.map((n, i) => (
            <li key={n.id} className={n.unread ? "notif-item unread" : "notif-item"} style={{ "--i": i }}>
              <span className={`notif-icon ${n.color}`}>{n.emoji}</span>
              <div className="notif-copy">
                <strong>{n.title}</strong>
                <p>{n.text}</p>
                <small>{n.time}</small>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
