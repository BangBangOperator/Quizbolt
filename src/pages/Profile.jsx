import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import EmptyState from "@/components/EmptyState";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { ACHIEVEMENTS, deriveStats, unlockedIds } from "@/utils/achievements";
import { fmt } from "@/utils/format";

// last 7 calendar days, oldest first, with how many rounds were played on each
function lastWeek(history) {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    days.push({ key, label: d.toLocaleDateString("en-US", { weekday: "short" }), count: history.filter((h) => h.day === key).length });
  }
  return days;
}

const when = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function Profile() {
  const { name, initials, level, streak, points, best, history, account, signOut } = useApp();
  const navigate = useNavigate();
  const toast = useToast();
  const stats = useMemo(() => deriveStats(history, best), [history, best]);
  const week = useMemo(() => lastWeek(history), [history]);
  const maxDay = Math.max(1, ...week.map((d) => d.count));
  const cats = Object.entries(stats.cats)
    .map(([cat, [c, t]]) => ({ cat, pct: Math.round((c / t) * 100), asked: t }))
    .sort((a, b) => b.pct - a.pct);
  const unlocked = unlockedIds(stats).length;
  const recent = [...history].reverse().slice(0, 8);

  return (
    <div className="content lb-page">
      <section className="welcome">
        <div className="profile-top">
          <span className="avatar avatar-j profile-avatar">{initials}</span>
          <div>
            <p className="eyebrow">YOUR PROFILE</p>
            <h1>{name}</h1>
            <p className="subtitle">
              Level {level} · 🔥 {streak} day streak · {fmt(points)} points
            </p>
          </div>
        </div>
        <div className="profile-actions">
          <Link className="secondary-btn small" to="/settings">
            Settings
          </Link>
          {account ? (
            <button
              className="secondary-btn small"
              onClick={() => {
                signOut();
                toast.success("Signed out");
              }}
            >
              Sign out
            </button>
          ) : (
            <Link className="primary-btn small" to="/login" state={{ from: "/profile" }}>
              Sign in
            </Link>
          )}
        </div>
      </section>

      {!account && (
        <p className="guest-note">
          You're playing as a guest. <Link to="/signup">Create an account</Link> to keep your name across devices once the backend is connected.
        </p>
      )}
      {account && <p className="guest-note">Signed in as <strong>{account.email}</strong></p>}

      {history.length === 0 ? (
        <EmptyState emoji="📊" title="No rounds yet" text="Finish a quiz and your stats, activity and history will show up here.">
          <button className="primary-btn" onClick={() => navigate("/quiz")}>
            Play a quiz <Icon name="arrow" size={18} />
          </button>
        </EmptyState>
      ) : (
        <>
          <div className="stat-tiles">
            <div><strong>{stats.rounds}</strong><small>Rounds played</small></div>
            <div><strong>{stats.accuracy}%</strong><small>Accuracy</small></div>
            <div><strong>{fmt(stats.bestRound)}</strong><small>Best round</small></div>
            <div><strong>🔥 {stats.bestStreak}</strong><small>Best streak</small></div>
          </div>

          <div className="set-grid">
            <section className="set-card">
              <p className="eyebrow">THIS WEEK</p>
              <h2>Activity</h2>
              <div className="week-chart" role="img" aria-label={`Rounds per day: ${week.map((d) => `${d.label} ${d.count}`).join(", ")}`}>
                {week.map((d) => (
                  <div className="week-col" key={d.key}>
                    <span className="week-count">{d.count || ""}</span>
                    <i style={{ height: `${(d.count / maxDay) * 100}%` }} className={d.count ? "has" : ""} />
                    <small>{d.label}</small>
                  </div>
                ))}
              </div>
            </section>

            <section className="set-card">
              <p className="eyebrow">STRENGTHS</p>
              <h2>Accuracy by category</h2>
              <div className="cat-bars">
                {cats.map((c) => (
                  <div className="cat-bar" key={c.cat}>
                    <span>{c.cat}</span>
                    <div className="bar-track" role="img" aria-label={`${c.pct}% correct of ${c.asked} questions`}>
                      <i style={{ width: `${c.pct}%` }} />
                    </div>
                    <strong>{c.pct}%</strong>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="set-card">
            <p className="eyebrow">HISTORY</p>
            <h2>Recent rounds</h2>
            <div className="review-list">
              {recent.map((h) => (
                <div className="review-row" key={h.t}>
                  <span className={`review-mark ${h.correct / h.total >= 0.5 ? "good" : "bad"}`}>{Math.round((h.correct / h.total) * 100)}</span>
                  <span className="review-copy">
                    <strong>{h.title}</strong>
                    <small>
                      {when(h.t)} · {h.correct}/{h.total} correct · {fmt(h.points)} pts{h.difficulty && h.difficulty !== "medium" ? ` · ${h.difficulty}` : ""}
                    </small>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      <Link to="/achievements" className="achv-teaser">
        <span aria-hidden="true">🏆</span>
        <span>
          <strong>
            {unlocked} of {ACHIEVEMENTS.length} achievements unlocked
          </strong>
          <small>See what's next</small>
        </span>
        <Icon name="arrow" size={18} />
      </Link>
    </div>
  );
}
