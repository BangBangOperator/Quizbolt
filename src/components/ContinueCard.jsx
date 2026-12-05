import { useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import { useApp } from "@/context/AppContext";
import { quizPath } from "@/utils/categories";

// "Jump back in": replays the topic of the last finished round.
export default function ContinueCard() {
  const { history } = useApp();
  const navigate = useNavigate();
  const last = history[history.length - 1];
  if (!last?.config) return null;
  const topic = last.config.kind === "quick" ? "Quick Play" : last.config.category;
  return (
    <button className="continue-card" onClick={() => navigate(quizPath(last.config))}>
      <span className="continue-emoji" aria-hidden="true">↻</span>
      <span className="continue-copy">
        <small>JUMP BACK IN</small>
        <strong>Play {topic} again</strong>
        <small>
          Last round: {last.correct}/{last.total} correct
        </small>
      </span>
      <Icon name="arrow" size={18} />
    </button>
  );
}
