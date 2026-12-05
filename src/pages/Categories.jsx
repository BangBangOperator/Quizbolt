import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import CategoryModal from "@/components/CategoryModal";
import DailyGoal from "@/components/DailyGoal";
import ErrorState from "@/components/ErrorState";
import { CategoryGridSkeleton } from "@/components/Skeleton";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/context/CatalogContext";
import { useCameFrom, useCategorySearch } from "@/hooks/useNavigation";
import { quizPath } from "@/utils/categories";

export default function Categories() {
  const { quizzesDone: done, dailyGoal: goal, prefs } = useApp();
  const questionTime = prefs.questionTime;
  const { categories, loading, error, reload } = useCatalog();
  const { query, setQuery } = useCategorySearch();
  const onClearQuery = () => setQuery("");
  const navigate = useNavigate();
  const cameFrom = useCameFrom();
  const onBack = () => navigate(cameFrom);
  const onStart = (name) => navigate(quizPath({ kind: "category", category: name }), { state: { origin: { from: cameFrom } } });
  const term = query.trim().toLowerCase();
  const shown = term ? categories.filter((c) => c.name.toLowerCase().includes(term)) : categories;
  // the modal is local to this page, so a category picked elsewhere never auto-opens it here
  const [openName, setOpenName] = useState(null);
  // only shows for a category that was clicked and is still visible in the results
  const selected = shown.find((c) => c.name === openName) ?? null;
  const count = selected ? selected.count : 0;

  function openModal(name) {
    setOpenName(name);
  }

  function closeModal() {
    setOpenName(null);
  }

  return (
    <div className="content quiz-view">
      <button className="text-button muted back-link" onClick={onBack}>
        <Icon name="arrow" size={16} /> Back
      </button>

      <section className="welcome">
        <div>
          <p className="eyebrow">EXPLORE</p>
          <h1>All categories</h1>
          <p className="subtitle">Pick any topic and test what you know.</p>
        </div>
        <DailyGoal done={done} goal={goal} />
      </section>

      <section>
        <div className="section-heading compact">
          <div>
            <p className="eyebrow">
              {loading ? "LOADING TOPICS" : term ? `${shown.length} OF ${categories.length} TOPICS` : `${categories.length} TOPICS`}
            </p>
            <h2>Choose a category</h2>
          </div>
        </div>

        {loading && <CategoryGridSkeleton count={8} className="all-grid" />}
        {error && <ErrorState title="Couldn't load categories" error={error} onRetry={reload} />}

        {!loading && !error && shown.length === 0 && (
          <div className="no-results" role="status">
            <strong>No topics match “{query.trim()}”</strong>
            <span>Try a different word, or browse everything.</span>
            <button className="secondary-btn" onClick={onClearQuery}>
              Clear search
            </button>
          </div>
        )}

        <div className="all-grid">
          {shown.map((item) => (
            <button
              key={item.name}
              onClick={() => openModal(item.name)}
              aria-pressed={openName === item.name}
              className={`category-card ${item.color} ${openName === item.name ? "selected" : ""}`}
            >
              <span>{item.emoji}</span>
              <strong>{item.name}</strong>
              <small>{item.count} questions</small>
            </button>
          ))}
        </div>

        {selected && (
          <CategoryModal
            category={selected}
            count={count}
            questionTime={questionTime}
            onClose={closeModal}
            onStart={() => onStart(selected.name)}
          />
        )}
      </section>
    </div>
  );
}
