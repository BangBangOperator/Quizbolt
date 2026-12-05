import { useEffect } from "react";
import { Icon } from "./Icon";

// Centered "start quiz" dialog shown over a blurred backdrop after a category is clicked.
// Esc, the X button and a click on the backdrop all call onClose; page scroll is locked meanwhile.
export default function CategoryModal({ category, count, questionTime = 20, onClose, onStart }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="quiz-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close" autoFocus>
          <Icon name="close" size={18} />
        </button>
        <div className="start-icon modal-icon">{category.emoji}</div>
        <strong id="quiz-modal-title">{category.name} quiz</strong>
        <span className="start-meta">
          {count} questions · about {Math.max(1, Math.round((count * questionTime) / 60))} min
        </span>
        <button className="primary-btn" onClick={onStart}>
          Start quiz <Icon name="arrow" size={18} />
        </button>
      </div>
    </div>
  );
}
