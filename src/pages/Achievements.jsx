import { useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { ACHIEVEMENTS, deriveStats } from "@/utils/achievements";

export default function Achievements() {
  const { history, best, unlocked } = useApp();
  const stats = useMemo(() => deriveStats(history, best), [history, best]);
  const items = ACHIEVEMENTS.map((a) => {
    const value = Math.min(a.value(stats), a.goal);
    return { ...a, value, done: value >= a.goal, at: unlocked[a.id] };
  });
  const count = items.filter((a) => a.done).length;

  return (
    <div className="content lb-page">
      <section className="welcome">
        <div>
          <p className="eyebrow">COLLECTION</p>
          <h1>Achievements</h1>
          <p className="subtitle">
            {count} of {items.length} unlocked. Play more to earn the rest.
          </p>
        </div>
      </section>
      <div className="achv-grid">
        {items.map((a) => (
          <article key={a.id} className={`achv-card${a.done ? " done" : ""}`}>
            <span className="achv-emoji" aria-hidden="true">{a.emoji}</span>
            <strong>{a.title}</strong>
            <small>{a.text}</small>
            {a.done ? (
              <span className="achv-status">Unlocked{a.at ? ` · ${new Date(a.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</span>
            ) : (
              <>
                <div className="bar-track" role="progressbar" aria-valuemin={0} aria-valuemax={a.goal} aria-valuenow={a.value} aria-label={`${a.title} progress`}>
                  <i style={{ width: `${(a.value / a.goal) * 100}%` }} />
                </div>
                <span className="achv-status">{a.value.toLocaleString("en-US")} / {a.goal.toLocaleString("en-US")}</span>
              </>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
