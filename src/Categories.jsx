import { useState } from "react";
import { Icon } from "./Icon";
import CategoryModal from "./CategoryModal";
import DailyGoal from "./DailyGoal";
import { bank } from "./questions";
import { categories } from "./categoryData";

export default function Categories({ query = "", onClearQuery, category, setCategory, onStart, onBack, done, goal, questionTime = 20 }) {
  const term = query.trim().toLowerCase();
  const shown = term ? categories.filter((c) => c.name.toLowerCase().includes(term)) : categories;
  // the modal is local to this page, so a category picked elsewhere never auto-opens it here
  const [openName, setOpenName] = useState(null);
  // only shows for a category that was clicked and is still visible in the results
  const selected = shown.find((c) => c.name === openName) ?? null;
  const count = selected ? bank[selected.name].length : 0;

  function openModal(name) {
    setCategory(name);
    setOpenName(name);
  }

  function closeModal() {
    setOpenName(null);
    setCategory(null);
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
              {term ? `${shown.length} OF ${categories.length} TOPICS` : `${categories.length} TOPICS`}
            </p>
            <h2>Choose a category</h2>
          </div>
        </div>

        {shown.length === 0 && (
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
              <small>{bank[item.name].length} questions</small>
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
