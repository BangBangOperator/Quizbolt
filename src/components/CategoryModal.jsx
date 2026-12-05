import { Icon } from "@/components/Icon";
import Modal from "@/components/Modal";
import DifficultyPicker from "@/components/DifficultyPicker";
import { useApp } from "@/context/AppContext";
import { QUICK_PLAY_COUNT } from "@/api";

// "Start quiz" dialog shown after a category is clicked.
export default function CategoryModal({ category, count: total, questionTime = 20, onClose, onStart }) {
  const { favorites, toggleFavorite } = useApp();
  const isFav = favorites.includes(category.name);
  const count = Math.min(total, QUICK_PLAY_COUNT); // a round is 10 random questions from the topic
  return (
    <Modal onClose={onClose} titleId="quiz-modal-title">
      <button className="modal-close" onClick={onClose} aria-label="Close" data-autofocus>
        <Icon name="close" size={18} />
      </button>
      <div className="start-icon modal-icon">{category.emoji}</div>
      <strong id="quiz-modal-title">{category.name} quiz</strong>
      <span className="start-meta">
        {count} random questions (from {total}) · about {Math.max(1, Math.round((count * questionTime) / 60))} min
      </span>
      <button className={`fav-toggle${isFav ? " on" : ""}`} onClick={() => toggleFavorite(category.name)} aria-pressed={isFav}>
        {isFav ? "★ Saved to favorites" : "☆ Save to favorites"}
      </button>
      <DifficultyPicker />
      <button className="primary-btn" onClick={onStart}>
        Start quiz <Icon name="arrow" size={18} />
      </button>
    </Modal>
  );
}
