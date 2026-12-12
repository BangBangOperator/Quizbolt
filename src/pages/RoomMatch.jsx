import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import Confetti from "@/components/Confetti";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";
import { completeSession, submitAnswer } from "@/api";
import { todayKey } from "@/utils/format";

const LETTERS = ["A", "B", "C", "D"];

// The server decides which question is showing; this screen follows it.
export default function RoomMatch({ match, config, onClose, onLeave }) {
  const { completeQuiz } = useApp();
  const toast = useToast();
  const { phase, index, total, question, players, sessionId } = match;
  const [answers, setAnswers] = useState({}); // questionId -> { picked, grade }
  const [timeLeft, setTimeLeft] = useState(match.timeLimit);
  const deadline = useRef(0);
  const sent = useRef(new Set());
  const announced = useRef(new Set());
  const saved = useRef(false);
  const mine = question ? answers[question.id] : null;

  async function choose(i) {
    if (!question || phase !== "question" || sent.current.has(question.id)) return;
    const id = question.id;
    sent.current.add(id);
    setAnswers((a) => ({ ...a, [id]: { picked: i } }));
    try {
      const grade = await submitAnswer({ sessionId, questionId: id, picked: i, timeLeft });
      setAnswers((a) => ({ ...a, [id]: { picked: i, grade } }));
    } catch {
      sent.current.delete(id); // let them press again
      setAnswers((a) => ({ ...a, [id]: undefined }));
      toast.error("Couldn't send your answer. Try again.");
    }
  }

  useEffect(() => {
    deadline.current = Date.now() + match.msLeft;
    const tick = () => setTimeLeft(Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [match]);

  useEffect(() => {
    if (phase === "question" && timeLeft === 0 && Date.now() >= deadline.current) choose(-1);
  });

  // pop-up when someone else answers (toasts disappear by themselves)
  useEffect(() => {
    if (!question) return;
    for (const p of players) {
      const key = `${index}:${p.id}`;
      if (p.isMe || !p.answered || announced.current.has(key)) continue;
      announced.current.add(key);
      toast.info(`${p.name} answered question ${index + 1}`, { duration: 2500 });
    }
  }, [players, index, question, toast]);

  // save the round to your account once the match is over
  useEffect(() => {
    if (phase !== "finished" || saved.current) return;
    saved.current = true;
    completeSession(sessionId)
      .then((res) => {
        const cats = {};
        for (const r of res.review) {
          cats[r.category] ??= [0, 0];
          cats[r.category][0] += r.correct ? 1 : 0;
          cats[r.category][1] += 1;
        }
        const entry = { t: Date.now(), day: todayKey(), title: res.title, kind: config.kind, config: { kind: config.kind, ...(config.category ? { category: config.category } : {}) }, difficulty: res.difficulty, correct: res.correct, total: res.total, points: res.points, bestStreak: res.bestStreak, avgTime: res.avgTime, cats };
        completeQuiz({ points: res.points, bestStreak: res.bestStreak, entry, newlyUnlocked: res.newlyUnlocked ?? [] });
      })
      .catch(() => toast.error("Couldn't save this round to your profile."));
  }, [phase, sessionId, config, completeQuiz, toast]);

  if (phase === "finished") {
    // most right answers wins; points (speed bonus) break a tie
    const ranked = [...players].sort((a, b) => Number(a.left) - Number(b.left) || b.correct - a.correct || b.points - a.points);
    const [first, second] = ranked;
    const draw = second && !second.left && first.correct === second.correct && first.points === second.points;
    return (
      <div className="content quiz-view">
        {!draw && first.isMe && <Confetti />}
        <div className="play">
          <section className="question-card">
            <p className="eyebrow">{match.title.toUpperCase()} · FINAL RESULT</p>
            <h2 className="question-text">{draw ? "It's a draw! 🤝" : first.isMe ? "You win! 🏆" : `${first.name} wins! 🏆`}</h2>
            <div className="review-list">
              {ranked.map((p) => (
                <div className="review-row" key={p.id}>
                  <span className="review-copy">
                    <strong>{p.isMe ? `${p.name} (you)` : p.name}</strong>
                    <small>{p.points} pts{p.left ? " · left the game" : ""}</small>
                  </span>
                  <strong>{p.correct}/{total}</strong>
                </div>
              ))}
            </div>
            <div className="room-actions">
              <button className="primary-btn" onClick={onClose}>Back to room</button>
              <button className="secondary-btn" onClick={onLeave}>Leave room</button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const reveal = phase === "reveal";
  return (
    <div className="content quiz-view">
      <div className="play">
        <div className="play-top">
          <button className="text-button muted" onClick={onLeave}>
            <Icon name="close" size={16} /> Leave
          </button>
          <p className="eyebrow">{question ? `QUESTION ${index + 1} OF ${total}` : "GET READY"}</p>
          <div className="timer-chip" role="timer">
            <Icon name="clock" size={16} /> {timeLeft}s
          </div>
        </div>
        <section className="question-card">
          {!question ? (
            <h2 className="question-text" role="status">Starting in {timeLeft}…</h2>
          ) : (
            <>
              <h2 className="question-text">{question.q}</h2>
              <div className="options" role="group" aria-label="Answers">
                {question.options.map((option, i) => {
                  let state = "";
                  if (reveal && mine?.grade) state = i === mine.grade.correctIndex ? "correct" : i === mine.picked ? "wrong" : "dim";
                  else if (mine && i !== mine.picked) state = "dim";
                  return (
                    <button key={i} className={`option ${state}`} onClick={() => choose(i)} disabled={Boolean(mine) || reveal}>
                      <span className="letter">{LETTERS[i]}</span>
                      <span className="option-text">{option}</span>
                    </button>
                  );
                })}
              </div>
              <div className="feedback" aria-live="polite">
                <p className="feedback-text checking">
                  {reveal ? (mine?.grade?.correct ? `Correct! +${mine.grade.earned} pts` : "No points this time.") : mine ? "Answer locked. Waiting for the others…" : "Pick your answer."}
                </p>
                <p className="key-hint">{players.map((p) => `${p.isMe ? "You" : p.name}: ${p.left ? "left" : p.answered ? "✓ answered" : "thinking…"}`).join(" · ")}</p>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
