import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import { RowsSkeleton } from "@/components/Skeleton";
import ErrorState from "@/components/ErrorState";
import { getLeaderboard, getNotifications, isLive } from "@/api";
import { useAsync } from "@/hooks/useAsync";
import { usePersistentState } from "@/hooks/usePersistentState";
import { useApp } from "@/context/AppContext";

// Bell button + dropdown panel. Each item opens the page it is about, can be dismissed with ✕,
// and "Mark all as read" clears the unread state. Read and dismissed ids are remembered.
export default function Notifications() {
  const { prefs, points, quizzesDone, initials, streak } = useApp();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useAsync(async () => {
    if (isLive) return getNotifications({ streak }); // the server knows your rank
    // the rank notification shows the real position on this week's board
    const board = await getLeaderboard({ period: "week", scope: "everyone", points, quizzesDone, initials }).catch(() => null);
    return getNotifications({ rank: board?.me.rank, move: board?.me.move ?? 0, streak });
  }, [points, quizzesDone, streak]);
  const [open, setOpen] = useState(false);
  const [showDot, setShowDot] = useState(true);
  const [state, setState] = usePersistentState("quiz-notifs", { read: [], dismissed: [] }, {
    read: (raw) => {
      const v = JSON.parse(raw);
      return Array.isArray(v?.read) && Array.isArray(v?.dismissed) ? v : undefined;
    },
  });
  const wrapRef = useRef(null);

  const visible = (data ?? [])
    .filter((n) => prefs[n.type] && !state.dismissed.includes(n.id))
    .map((n) => ({ ...n, unread: !state.read.includes(n.id) }));
  const newCount = visible.filter((n) => n.unread).length;

  const markRead = (ids) => setState((s) => ({ ...s, read: [...new Set([...s.read, ...ids])] }));
  const dismiss = (id) => setState((s) => ({ read: [...new Set([...s.read, id])], dismissed: [...s.dismissed, id] }));

  function openItem(n) {
    markRead([n.id]);
    setOpen(false);
    if (n.href) navigate(n.href);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        className="round-btn notification"
        aria-label={newCount > 0 ? `Notifications, ${newCount} unread` : "Notifications"}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
          setShowDot(false);
        }}
      >
        <Icon name="bell" size={19} />
        <i className={showDot && newCount > 0 ? "" : "gone"} />
      </button>
      <div className={open ? "notif-panel open" : "notif-panel"} role="region" aria-label="Notifications" aria-hidden={!open} inert={!open}>
        <div className="notif-head">
          <strong>Notifications</strong>
          {newCount > 0 ? (
            <button className="notif-markall" onClick={() => markRead(visible.map((n) => n.id))}>
              Mark all as read
            </button>
          ) : (
            <span className="notif-new off">All read</span>
          )}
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
              <button className="notif-open" onClick={() => openItem(n)}>
                <span className={`notif-icon ${n.color}`}>{n.emoji}</span>
                <span className="notif-copy">
                  <strong>{n.title}</strong>
                  <p>{n.text}</p>
                  <small>{n.time}</small>
                </span>
              </button>
              <button className="notif-x" onClick={() => dismiss(n.id)} aria-label={`Dismiss: ${n.title}`}>
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
