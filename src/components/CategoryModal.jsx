import { Icon } from "@/components/Icon";
import Modal from "@/components/Modal";
import DifficultyPicker from "@/components/DifficultyPicker";

// "Start quiz" dialog shown after a category is clicked.
export default function CategoryModal({ category, count, questionTime = 20, onClose, onStart }) {
  return (
    <Modal onClose={onClose} titleId="quiz-modal-title">
      <button className="modal-close" onClick={onClose} aria-label="Close" data-autofocus>
        <Icon name="close" size={18} />
      </button>
      <div className="start-icon modal-icon">{category.emoji}</div>
      <strong id="quiz-modal-title">{category.name} quiz</strong>
      <span className="start-meta">
        {count} questions · about {Math.max(1, Math.round((count * questionTime) / 60))} min
      </span>
      <DifficultyPicker />
      <button className="primary-btn" onClick={onStart}>
        Start quiz <Icon name="arrow" size={18} />
      </button>
    </Modal>
  );
}
