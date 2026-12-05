import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import DailyGoal from "@/components/DailyGoal";
import CategoryModal from "@/components/CategoryModal";
import ErrorState from "@/components/ErrorState";
import { CategoryGridSkeleton, RowsSkeleton } from "@/components/Skeleton";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/context/CatalogContext";
import { getLeaderboard } from "@/api";
import { useAsync } from "@/hooks/useAsync";
import { useOpenCategories } from "@/hooks/useNavigation";
import { FEATURED_COUNT, quizPath, sortFavorites } from "@/utils/categories";
import ContinueCard from "@/components/ContinueCard";
import { fmt, todayLabel } from "@/utils/format";

const modes = [
  { id: "quick", title: "Quick Play", text: "10 questions · 5 min", icon: "bolt", color: "yellow", tag: "Popular" },
  { id: "solo", title: "Solo Challenge", text: "Pick any topic", icon: "star", color: "pink", tag: "" },
  { id: "friends", title: "Play with Friends", text: "Create or join a room", icon: "users", color: "blue", tag: "New" },
];

export default function Home() {
  const { firstName, initials, points, quizzesDone, dailyGoal, prefs, favorites } = useApp();
  const { categories, loading: catsLoading, error: catsError, reload: reloadCats } = useCatalog();
  const navigate = useNavigate();
  const openCategories = useOpenCategories();
  // the start-quiz modal; null = closed. (It closes by itself when the page changes: Home unmounts.)
  const [openName, setOpenName] = useState(null);
  const selected = categories.find((c) => c.name === openName) ?? null;

  const board = useAsync(
    () => getLeaderboard({ period: "week", scope: "everyone", points, quizzesDone, initials }),
    [points, quizzesDone, initials],
  );
  const weekly = board.data;
  const leaders = weekly ? weekly.rows.slice(0, 3) : [];

  return (
    <div className="content">
      <section className="welcome">
        <div>
          <p className="eyebrow">{todayLabel()}</p>
          <h1>Ready to play, {firstName}?</h1>
          <p className="subtitle">Choose a game mode and put your knowledge to the test.</p>
        </div>
        <DailyGoal done={quizzesDone} goal={dailyGoal} />
      </section>

      <section>
        <div className="section-heading">
          <div>
            <p className="eyebrow">LET'S PLAY</p>
            <h2>Choose your mode</h2>
          </div>
        </div>
        <div className="mode-grid">
          {modes.map((mode) => (
            <button
              key={mode.id}
              className={`mode-card ${mode.color}${mode.soon ? " is-soon" : ""}`}
              disabled={mode.soon}
              onClick={() => (mode.id === "quick" ? navigate(quizPath({ kind: "quick" })) : mode.id === "friends" ? navigate("/friends") : openCategories())}
            >
              <span className="mode-icon">
                <Icon name={mode.icon} size={25} filled={mode.icon === "star"} />
              </span>
              {mode.tag && <span className="tag">{mode.tag}</span>}
              <span className="mode-copy">
                <strong>{mode.title}</strong>
                <small>{mode.text}</small>
              </span>
              <span className="mode-arrow">
                <Icon name="arrow" size={18} />
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="lower-grid">
        <ContinueCard />
        <section className="topic-section">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">EXPLORE</p>
              <h2>Pick a category</h2>
            </div>
            <button className="text-button" onClick={openCategories}>
              See all <Icon name="arrow" size={16} />
            </button>
          </div>

          {catsLoading && <CategoryGridSkeleton count={FEATURED_COUNT} />}
          {catsError && <ErrorState title="Couldn't load categories" error={catsError} onRetry={reloadCats} />}
          <div className="category-grid">
            {sortFavorites(categories, favorites).slice(0, FEATURED_COUNT).map((item) => (
              <button
                key={item.name}
                onClick={() => setOpenName(item.name)}
                aria-pressed={openName === item.name}
                className={`category-card ${item.color} ${openName === item.name ? "selected" : ""}`}
              >
                <span>{item.emoji}</span>
                <strong>{item.name}{favorites.includes(item.name) && <span className="fav-star" aria-label="favorite"> ★</span>}</strong>
                <small>{item.count} questions</small>
              </button>
            ))}
          </div>

          {selected && (
            <CategoryModal
              category={selected}
              count={selected.count}
              questionTime={prefs.questionTime}
              onClose={() => setOpenName(null)}
              onStart={() => navigate(quizPath({ kind: "category", category: selected.name }))}
            />
          )}
        </section>

        <aside className="leaderboard-card" aria-busy={board.loading && !weekly}>
          <div className="leader-head">
            <div>
              <p className="eyebrow">THIS WEEK</p>
              <h2>Top players</h2>
            </div>
            <span className="trophy-box">
              <Icon name="trophy" size={23} />
            </span>
          </div>

          {!weekly && board.loading && <RowsSkeleton rows={4} />}
          {!weekly && board.error && <ErrorState compact title="Couldn't load the board" error={board.error} onRetry={board.reload} />}

          {weekly && (
            <>
              <div className="leader-list">
                {leaders.map((leader) => (
                  <div className="leader-row" key={leader.id}>
                    <span className={`rank rank-${leader.rank}`}>{leader.rank}</span>
                    <span
                      className={leader.isMe ? "avatar avatar-j" : "avatar"}
                      style={leader.isMe ? undefined : { backgroundColor: leader.color }}
                    >
                      {leader.initials}
                    </span>
                    <span className="leader-name">
                      <strong>{leader.isMe ? "You" : leader.name}</strong>
                      <small>{fmt(leader.score)} pts</small>
                    </span>
                    {leader.rank === 1 && <Icon name="star" size={17} filled />}
                  </div>
                ))}
              </div>
              <div className="your-rank">
                <span className="rank">{weekly.me.rank}</span>
                <span className="avatar avatar-j">{initials}</span>
                <span className="leader-name">
                  <strong>You</strong>
                  <small>{fmt(points)} pts</small>
                </span>
                {weekly.me.move > 0 && <span className="rank-up">↑ {weekly.me.move}</span>}
                {weekly.me.move < 0 && <span className="rank-down">↓ {-weekly.me.move}</span>}
              </div>
              <button className="leader-button" onClick={() => navigate("/leaderboard")}>
                Full leaderboard <Icon name="arrow" size={16} />
              </button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
