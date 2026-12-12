import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Icon } from "@/components/Icon";
import CategoryModal from "@/components/CategoryModal";
import Modal from "@/components/Modal";
import DailyGoal from "@/components/DailyGoal";
import Confetti from "@/components/Confetti";
import DifficultyPicker from "@/components/DifficultyPicker";
import ErrorState from "@/components/ErrorState";
import { CategoryGridSkeleton, Skeleton } from "@/components/Skeleton";
import { useApp } from "@/context/AppContext";
import { useCatalog } from "@/context/CatalogContext";
import { useToast } from "@/context/ToastContext";
import { useOpenCategories } from "@/hooks/useNavigation";
import { QUICK_PLAY_COUNT, completeSession, getLeaderboard, isLive, startSession, submitAnswer } from "@/api";
import { cue } from "@/utils/feedback";
import { ACHIEVEMENTS, deriveStats, unlockedIds } from "@/utils/achievements";
import { todayKey } from "@/utils/format";
import { FEATURED_COUNT, categoryFromSlug, quizPath, sortFavorites } from "@/utils/categories";
import ContinueCard from "@/components/ContinueCard";

const LETTERS = ["A", "B", "C", "D"];

const makeRules = (time) => [
  { icon: "clock", title: `${time} seconds per question`, text: "Run out of time and it counts as a miss." },
  { icon: "check", title: "100 points per right answer", text: "Wrong answers score zero." },
  { icon: "bolt", title: "Up to +100 speed bonus", text: "The faster you answer, the more you earn." },
  { icon: "star", title: "Finish to hit your goal", text: "Counts toward your daily goal." },
];

// The URL decides what runs:
//   /quiz           -> the lobby
//   /quiz/quick     -> a Quick Play round
//   /quiz/science   -> a Science quiz   (any category slug)
export default function QuizPage() {
  const { slug } = useParams();
  const { categories, loaded, loading, error, reload } = useCatalog();

  let autoStart = null;
  if (slug === "quick") autoStart = { kind: "quick" };
  else if (slug) {
    // the slug can only be checked once the category list is here
    if (!loaded) {
      if (loading) return <QuizLoading />;
      return (
        <div className="content quiz-view">
          <ErrorState title="Couldn't load this quiz" error={error} onRetry={reload} />
        </div>
      );
    }
    const match = categoryFromSlug(categories, slug);
    if (!match) return <Navigate to="/quiz" replace />; // unknown quiz -> back to the lobby
    autoStart = { kind: "category", category: match.name };
  }
  // keyed by the URL: every new quiz URL starts from a clean slate
  return <QuizFlow key={slug ?? "lobby"} autoStart={autoStart} />;
}

function QuizLoading({ label = "Loading your questions…" }) {
  return (
    <div className="content quiz-view" aria-busy="true">
      <div className="play">
        <p className="eyebrow" role="status">{label}</p>
        <div className="question-card" aria-hidden="true">
          <Skeleton width={90} height={26} radius={999} />
          <Skeleton width="85%" height={28} className="skeleton-gap" />
          <Skeleton width="100%" height={56} radius={16} className="skeleton-gap" />
          <Skeleton width="100%" height={56} radius={16} className="skeleton-gap" />
          <Skeleton width="100%" height={56} radius={16} className="skeleton-gap" />
        </div>
      </div>
    </div>
  );
}

function QuizFlow({ autoStart }) {
  const { categories } = useCatalog();
  const { quizzesDone: done, dailyGoal: goal, prefs, firstName, completeQuiz, points, best, initials, history, unlocked } = useApp();
  const toast = useToast();
  const questionTime = prefs.questionTime;
  const onSeeAll = useOpenCategories();
  const navigate = useNavigate();
  const location = useLocation();
  // set when the quiz was opened from All categories: Quit / Back return there
  const origin = location.state?.origin ?? null;

  const [phase, setPhase] = useState(autoStart ? { view: "loading", config: autoStart } : { view: "lobby" });
  const [loadError, setLoadError] = useState(null);
  const requestId = useRef(0);
  const pointsApplied = useRef(false);
  // a room can fix the difficulty for everyone: /quiz/science?d=hard
  const forced = new URLSearchParams(location.search).get("d");
  const forcedLevel = ["easy", "medium", "hard"].includes(forced) ? forced : null;
  const prefsRef = useRef(prefs); // read when a round starts, without re-creating `load`
  prefsRef.current = prefs;

  // asks the server for a fresh set of questions; only the latest request is allowed to win
  const load = useCallback(async (config) => {
    const id = ++requestId.current;
    setLoadError(null);
    setPhase({ view: "loading", config });
    pointsApplied.current = false;
    try {
      const session = await startSession({ ...config, difficulty: forcedLevel ?? prefsRef.current.difficulty, questionTime: prefsRef.current.questionTime });
      if (id === requestId.current) setPhase({ view: "play", config, session });
    } catch (err) {
      if (id === requestId.current) setLoadError(err);
    }
  }, [forcedLevel]);

  useEffect(() => {
    if (autoStart) load(autoStart);
    const counter = requestId;
    return () => {
      counter.current++; // leaving the page cancels a request still in flight
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [phase.view]);

  // starting a quiz moves to its own URL
  function start(config) {
    navigate(quizPath(config));
  }

  // leaving a finished or abandoned quiz replaces its URL, so the browser's Back button
  // never lands on a quiz that is already over
  function leave() {
    if (origin) navigate("/categories", { replace: true, state: { from: origin.from } });
    else navigate("/quiz", { replace: true });
  }

  // The server grades the round. Throws on failure so <Play> can offer a retry.
  async function finish() {
    const res = await completeSession(phase.session.id);
    let extra = {};
    if (!pointsApplied.current) {
      pointsApplied.current = true; // a retry after a lost response must not pay out twice
      // what changed because of this round: a new personal best, and the move up (or down) the board
      if (isLive) {
        // the server already worked all of this out when it saved the round
        extra = {
          newBest: Boolean(res.newBest),
          newStreakBest: Boolean(res.newStreakBest),
          totalPoints: res.totalPoints ?? points + res.points,
          rankBefore: res.rankBefore ?? null,
          rankAfter: res.rankAfter ?? null,
        };
        if (res.capped) toast.info("You've reached today's point limit, so this round earned fewer points. Come back tomorrow!", { duration: 6000 });
      } else {
        const board = (p) => getLeaderboard({ period: "week", scope: "everyone", points: p, quizzesDone: done, initials }).then((b) => b.me.rank);
        const ranks = await Promise.all([board(points), board(points + res.points)]).catch(() => null);
        extra = {
          newBest: res.points > best.points && best.points > 0,
          newStreakBest: res.bestStreak > best.streak && res.bestStreak >= 3,
          totalPoints: points + res.points,
          rankBefore: ranks?.[0] ?? null,
          rankAfter: ranks?.[1] ?? null,
        };
      }
      const cats = {};
      for (const r of res.review) {
        cats[r.category] ??= [0, 0];
        cats[r.category][0] += r.correct ? 1 : 0;
        cats[r.category][1] += 1;
      }
      const entry = { t: Date.now(), day: todayKey(), title: res.title, kind: phase.config.kind, config: autoStart ? { kind: autoStart.kind, ...(autoStart.category ? { category: autoStart.category } : {}) } : null, difficulty: res.difficulty, correct: res.correct, total: res.total, points: res.points, bestStreak: res.bestStreak, avgTime: res.avgTime, cats };
      let newlyUnlocked;
      if (isLive) {
        newlyUnlocked = res.newlyUnlocked ?? []; // the server decides achievements when it saves the round
      } else {
        const before = new Set(unlockedIds(deriveStats(history, best)));
        const after = unlockedIds(deriveStats([...history, entry], { points: Math.max(best.points, res.points), streak: Math.max(best.streak, res.bestStreak) }));
        newlyUnlocked = after.filter((id) => !before.has(id) && !unlocked[id]);
      }
      extra.newlyUnlocked = newlyUnlocked;
      completeQuiz({ points: res.points, bestStreak: res.bestStreak, entry, newlyUnlocked });
      cue("finish", prefs);
    }
    setPhase((p) => ({ ...p, view: "results", ...res, ...extra }));
  }

  if (phase.view === "loading") {
    if (loadError) {
      return (
        <div className="content quiz-view">
          <ErrorState title="Couldn't load the questions" error={loadError} onRetry={() => load(phase.config)}>
            <button className="secondary-btn" onClick={leave}>
              Back
            </button>
          </ErrorState>
        </div>
      );
    }
    return <QuizLoading />;
  }

  if (phase.view === "play") {
    return (
      <Play
        key={phase.session.id}
        session={phase.session}
        categories={categories}
        questionTime={phase.session.timeLimit ?? questionTime}
        prefs={prefs}
        onFinish={finish}
        onQuit={leave}
      />
    );
  }

  if (phase.view === "results") {
    return (
      <Results
        result={phase}
        done={done}
        goal={goal}
        firstName={firstName}
        onReplay={() => load(autoStart ?? phase.config)}
        onRetryMissed={(ids) => load({ kind: "retry", ids })}
        retryRound={phase.config.kind === "retry"}
        onExit={leave}
        exitLabel={origin ? "Back to categories" : "Back to quizzes"}
      />
    );
  }

  return <Lobby questionTime={questionTime} categories={categories} done={done} goal={goal} onStart={start} onSeeAll={onSeeAll} />;
}

/* ---------------------------------------------------------------- Lobby */

function Lobby({ categories, done, goal, questionTime, onStart, onSeeAll }) {
  const { favorites } = useApp();
  // the modal is local to the lobby, so a category picked on another page never auto-opens it here
  const [openName, setOpenName] = useState(null);
  const selected = categories.find((c) => c.name === openName) ?? null; // null = modal closed
  const count = selected ? selected.count : 0;

  function openModal(name) {
    setOpenName(name);
  }

  function closeModal() {
    setOpenName(null);
  }

  return (
    <div className="content quiz-view">
      <section className="welcome">
        <div>
          <p className="eyebrow">TEST YOUR KNOWLEDGE</p>
          <h1>Pick your next quiz</h1>
          <p className="subtitle">Jump into a quick round or choose a topic you love.</p>
        </div>
        <DailyGoal done={done} goal={goal} />
      </section>

      <section>
        <div className="section-heading">
          <div>
            <p className="eyebrow">QUICK START</p>
            <h2>Jump straight in</h2>
          </div>
        </div>
        <div className="mode-grid single">
          <button className="mode-card yellow" onClick={() => onStart({ kind: "quick" })}>
            <span className="mode-icon">
              <Icon name="bolt" size={25} />
            </span>
            <span className="tag">Popular</span>
            <span className="mode-copy">
              <strong>Quick Play</strong>
              <small>{QUICK_PLAY_COUNT} mixed questions · {Math.max(1, Math.round((QUICK_PLAY_COUNT * questionTime) / 60))} min</small>
            </span>
            <span className="mode-arrow">
              <Icon name="arrow" size={18} />
            </span>
          </button>
        </div>
        <div className="lobby-difficulty">
          <span className="eyebrow">DIFFICULTY</span>
          <DifficultyPicker />
        </div>
      </section>

      <div className="lower-grid">
        <ContinueCard />
        <section className="topic-section">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">EXPLORE</p>
              <h2>Choose a topic</h2>
            </div>
            <button className="text-button" onClick={onSeeAll}>
              See all <Icon name="arrow" size={16} />
            </button>
          </div>
          {categories.length === 0 && <CategoryGridSkeleton count={FEATURED_COUNT} />}
          <div className="category-grid">
            {sortFavorites(categories, favorites).slice(0, FEATURED_COUNT).map((item) => (
              <button
                key={item.name}
                onClick={() => openModal(item.name)}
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
              count={count}
              questionTime={questionTime}
              onClose={closeModal}
              onStart={() => onStart({ kind: "category", category: selected.name })}
            />
          )}
        </section>

        <aside className="leaderboard-card">
          <div className="leader-head">
            <div>
              <p className="eyebrow">HOW IT WORKS</p>
              <h2>Every second counts</h2>
            </div>
            <span className="trophy-box">
              <Icon name="bolt" size={23} />
            </span>
          </div>
          <div className="rule-list">
            {makeRules(questionTime).map((rule) => (
              <div className="rule-row" key={rule.title}>
                <span className="rule-icon">
                  <Icon name={rule.icon} size={19} filled={rule.icon === "star"} />
                </span>
                <span>
                  <strong>{rule.title}</strong>
                  <small>{rule.text}</small>
                </span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- Play */

const secondsLeft = (deadline) => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

function Play({ session, categories, questionTime, prefs, onFinish, onQuit }) {
  const { questions } = session;
  const toast = useToast();
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(null); // null = still open, -1 = ran out of time
  const [grade, setGrade] = useState(null); // the server's verdict: { correct, correctIndex, earned }
  const [submitError, setSubmitError] = useState(null); // { pick, left } when grading failed and can be retried
  const [timeLeft, setTimeLeft] = useState(questionTime);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [quitting, setQuitting] = useState(false); // quit confirmation open (also pauses the clock)
  const [paused, setPaused] = useState(false); // pause dialog open (hides the question and stops the clock)
  const [streak, setStreak] = useState(0); // right answers in a row, as reported by the server
  const halted = quitting || paused;
  const stageRef = useRef(null);
  const nextRef = useRef(null);
  // Synchronous guards. React state only updates on the next render, so two events that
  // land before it (a click + a key press, the timer + a click) could both pass a
  // `picked !== null` check and submit the same question twice. Refs update instantly.
  const answeredRef = useRef(false); // has the current question been answered?
  const finishingRef = useRef(false); // is the round already being handed to the server?
  // The clock is a deadline (a timestamp), not a chain of 1-second timeouts: it can't drift,
  // keeps true time in a background tab, and is what a server can verify.
  const deadlineRef = useRef(Date.now() + questionTime * 1000);
  const pausedAtRef = useRef(null);

  const q = questions[index];
  const meta = categories.find((c) => c.name === q.category) ?? { color: "blue", emoji: "❓" };
  const answered = picked !== null;
  const graded = grade !== null;
  const isLast = index === questions.length - 1;

  async function sendAnswer(pick, left) {
    setSubmitError(null);
    try {
      const result = await submitAnswer({ sessionId: session.id, questionId: q.id, picked: pick, timeLeft: left, questionTime });
      setGrade(result);
      setStreak(result.streak);
      setAnsweredCount((n) => n + 1);
      cue(result.correct ? (result.streak >= 3 ? "streak" : "correct") : "wrong", prefs);
    } catch (err) {
      setSubmitError({ pick, left });
      toast.error(err.code === "session_expired" ? err.message : "Couldn't submit your answer. Check your connection and try again.");
    }
  }

  function choose(i) {
    if (answeredRef.current) return;
    answeredRef.current = true;
    setPicked(i);
    sendAnswer(i, secondsLeft(deadlineRef.current));
  }

  async function next() {
    if (!graded || finishingRef.current) return;
    if (isLast) {
      finishingRef.current = true;
      setFinishing(true);
      try {
        await onFinish();
      } catch {
        finishingRef.current = false;
        setFinishing(false);
        toast.error("Couldn't load your results. Please try again.");
      }
      return;
    }
    answeredRef.current = false;
    deadlineRef.current = Date.now() + questionTime * 1000;
    setIndex(index + 1);
    setPicked(null);
    setGrade(null);
    setSubmitError(null);
    setTimeLeft(questionTime);
  }

  // quitting a round that already has answers asks first; an untouched round just closes
  function requestPause() {
    if (!answered) setPaused(true);
  }

  function requestQuit() {
    if (index > 0 || answered) setQuitting(true);
    else onQuit();
  }

  // closing or reloading the tab mid-round would lose the answers, so the browser asks first
  useEffect(() => {
    if (answeredCount === 0) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [answeredCount]);

  // the quit dialog pauses the clock: push the deadline back by however long it stayed open
  useEffect(() => {
    if (halted) pausedAtRef.current ??= Date.now();
    else if (pausedAtRef.current) {
      deadlineRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
  }, [halted]);

  // countdown: re-read the deadline a few times a second while the question is open
  useEffect(() => {
    if (answered || halted) return;
    const tick = () => {
      const left = secondsLeft(deadlineRef.current);
      setTimeLeft(left);
      if (left <= 0) choose(-1);
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `choose` is re-created every render; the tick only needs these three
  }, [answered, halted, index]);

  // keyboard: 1-4 or A-D pick an answer
  useEffect(() => {
    const onKey = (e) => {
      if (halted) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
      const key = e.key.toLowerCase();
      const i = "1234".includes(key) && key.length === 1 ? "1234".indexOf(key) : "abcd".indexOf(key);
      if (key === "p") return requestPause();
      if (key.length === 1 && i >= 0 && i < q.options.length) choose(i);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // focus: the question when it appears, the Next button once graded
  useEffect(() => {
    stageRef.current?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    if (!graded) return;
    nextRef.current?.focus({ preventScroll: true });
    // on phones the button can sit under the bottom nav: bring it into view
    nextRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [graded]);

  const progress = ((index + (graded ? 1 : 0)) / questions.length) * 100;

  return (
    <div className="content quiz-view">
      <div className="play">
        <div className="play-top">
          <button className="text-button muted" onClick={requestQuit}>
            <Icon name="close" size={16} /> Quit
          </button>
          <p className="eyebrow">
            QUESTION {index + 1} OF {questions.length}
          </p>
          <div className="play-top-right">
          {streak >= 2 && (
            <span className="streak-chip" aria-label={`${streak} correct in a row`}>
              🔥 {streak}
            </span>
          )}
          <button className="icon-chip" onClick={requestPause} disabled={answered} aria-label="Pause" aria-keyshortcuts="P" title="Pause (P)">
            <Icon name="clock" size={16} /> Pause
          </button>
          <div
            className={`timer-chip${!answered && timeLeft <= 5 ? " low" : ""}`}
            role="timer"
            aria-live="off"
            aria-label={`${timeLeft} seconds left`}
          >
            <Icon name="clock" size={16} />
            {timeLeft}s
          </div>
          </div>
        </div>

        <div
          className="quiz-progress"
          role="progressbar"
          aria-label="Quiz progress"
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-valuenow={index + (graded ? 1 : 0)}
        >
          <i style={{ width: `${progress}%` }} />
        </div>

        <section key={index} className={`question-card${paused ? " concealed" : ""}`} ref={stageRef} tabIndex={-1} aria-labelledby="question-text">
          <span className={`cat-pill ${meta.color}`}>
            <span aria-hidden="true">{meta.emoji}</span> {q.category}
          </span>
          <h2 id="question-text" className="question-text">
            {q.q}
          </h2>

          <p className="key-hint" aria-hidden="true">Tip: press 1–{q.options.length} or A–{String.fromCharCode(64 + q.options.length)} to answer · P to pause</p>
          <div className="options" role="group" aria-label="Answers">
            {q.options.map((option, i) => {
              let state = "";
              if (graded) state = i === grade.correctIndex ? "correct" : i === picked ? "wrong" : "dim";
              return (
                <button
                  key={i}
                  className={`option ${state}`}
                  onClick={() => choose(i)}
                  disabled={answered}
                  aria-keyshortcuts={`${i + 1} ${LETTERS[i]}`}
                >
                  <span className="letter">{LETTERS[i]}</span>
                  <span className="option-text">{option}</span>
                  {state === "correct" && <Icon name="check" size={20} />}
                  {state === "wrong" && <Icon name="close" size={20} />}
                </button>
              );
            })}
          </div>

          <div className="feedback" aria-live="polite">
            {answered && !graded && !submitError && <p className="feedback-text checking">Checking your answer…</p>}
            {submitError && (
              <>
                <p className="feedback-text bad">
                  <Icon name="close" size={18} /> We couldn't save that answer.
                </p>
                <button className="primary-btn" onClick={() => sendAnswer(submitError.pick, submitError.left)}>
                  Try again <Icon name="refresh" size={18} />
                </button>
              </>
            )}
            {graded && (
              <>
                <p className={`feedback-text ${grade.correct ? "good" : "bad"}`}>
                  {grade.correct ? (
                    <>
                      <Icon name="check" size={18} /> Correct! +{grade.earned} pts
                      {grade.streakBonus > 0 && <span className="bonus-tag">🔥 {grade.streak} in a row · +{grade.streakBonus}</span>}
                    </>
                  ) : (
                    <>
                      <Icon name="close" size={18} />
                      <span>
                        {picked === -1 ? "Time's up." : "Not quite."} The answer is <strong>{q.options[grade.correctIndex]}</strong>.
                      </span>
                    </>
                  )}
                </p>
                {grade.explanation && (
                  <p className="explain">
                    <strong>Why?</strong> {grade.explanation}
                  </p>
                )}
                <button ref={nextRef} className="primary-btn" onClick={next} disabled={finishing}>
                  {finishing ? "Loading results…" : isLast ? "See results" : "Next question"} <Icon name="arrow" size={18} />
                </button>
              </>
            )}
          </div>
        </section>
      </div>

      {paused && (
        <Modal onClose={() => setPaused(false)} titleId="pause-title" className="confirm-modal">
          <strong id="pause-title">Paused</strong>
          <span className="start-meta">The clock is stopped and the question is hidden.</span>
          <div className="modal-actions">
            <button className="primary-btn" onClick={() => setPaused(false)} data-autofocus>
              Resume
            </button>
            <button
              className="secondary-btn danger"
              onClick={() => {
                setPaused(false);
                requestQuit();
              }}
            >
              Quit quiz
            </button>
          </div>
        </Modal>
      )}

      {quitting && (
        <Modal onClose={() => setQuitting(false)} titleId="quit-title" role="alertdialog" className="confirm-modal">
          <strong id="quit-title">Quit this quiz?</strong>
          <span className="start-meta">Your answers so far won't be saved. The clock is paused while you decide.</span>
          <div className="modal-actions">
            <button className="primary-btn" onClick={() => setQuitting(false)} data-autofocus>
              Keep playing
            </button>
            <button className="secondary-btn danger" onClick={onQuit}>
              Quit quiz
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- Results */

function Results({ result, done, goal, firstName, onReplay, onRetryMissed, retryRound, onExit, exitLabel }) {
  const { title, review, correct, points, avgTime, total, difficulty, bestStreak, newBest, newStreakBest, totalPoints, rankBefore, rankAfter, newlyUnlocked = [] } = result;
  const toast = useToast();
  const [filter, setFilter] = useState("all"); // "all" | "missed"
  const pct = Math.round((correct / total) * 100);
  const missed = review.filter((r) => !r.correct);
  const shown = filter === "missed" ? missed : review;
  const rankDelta = rankBefore != null && rankAfter != null ? rankBefore - rankAfter : 0; // positive = moved up
  const celebrate = pct >= 80 || newBest;

  // native share sheet on phones, clipboard everywhere else
  async function share() {
    const text = `I scored ${correct}/${total} (${pct}%) on ${title} in Quizbolt and earned ${points.toLocaleString("en-US")} points! Can you beat it?`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Quizbolt", text, url: window.location.origin });
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return; // the person closed the share sheet
    }
    try {
      await navigator.clipboard.writeText(`${text} ${window.location.origin}`);
      toast.success("Result copied to clipboard");
    } catch {
      toast.error("Couldn't copy your result.");
    }
  }
  const headline =
    pct >= 90
      ? `Outstanding, ${firstName}!`
      : pct >= 70
        ? `Great round, ${firstName}!`
        : pct >= 40
          ? `Nice effort, ${firstName}!`
          : `Keep practicing, ${firstName}!`;

  return (
    <div className="content quiz-view">
      {celebrate && <Confetti />}
      <div className="results">
        <div className="results-card">
          <p className="eyebrow">ROUND COMPLETE{difficulty && difficulty !== "medium" ? ` · ${difficulty.toUpperCase()}` : ""}</p>
          <div className="result-ring" style={{ "--goal": `${pct}%` }}>
            <div className="ring-label">
              <strong>{correct}</strong>
              <small>/{total}</small>
            </div>
          </div>
          <h1>{headline}</h1>
          {(newBest || newStreakBest) && (
            <div className="badge-row">
              {newBest && <span className="result-badge">🏅 New personal best</span>}
              {newStreakBest && <span className="result-badge">🔥 Best streak: {bestStreak}</span>}
            </div>
          )}
          {newlyUnlocked.length > 0 && (
            <div className="badge-row" role="status">
              {newlyUnlocked.map((id) => {
                const a = ACHIEVEMENTS.find((x) => x.id === id);
                return (
                  <span className="result-badge" key={id}>
                    {a.emoji} Unlocked: {a.title}
                  </span>
                );
              })}
            </div>
          )}
          <p className="subtitle">
            You earned <strong>{points.toLocaleString("en-US")} points</strong> in {title}.
          </p>

          <div className="result-stats">
            <div>
              <strong>
                {correct}/{total}
              </strong>
              <small>Correct</small>
            </div>
            <div>
              <strong>{pct}%</strong>
              <small>Accuracy</small>
            </div>
            <div>
              <strong>{avgTime}s</strong>
              <small>Avg. time</small>
            </div>
          </div>

          {totalPoints != null && (
            <div className="result-progress">
              <span>
                <small>Total points</small>
                <strong>{totalPoints.toLocaleString("en-US")}</strong>
              </span>
              {rankAfter != null && (
                <span>
                  <small>Weekly rank</small>
                  <strong>
                    #{rankAfter}{" "}
                    {rankDelta !== 0 && (
                      <em className={rankDelta > 0 ? "up" : "down"}>
                        {rankDelta > 0 ? "↑" : "↓"} {Math.abs(rankDelta)}
                      </em>
                    )}
                  </strong>
                </span>
              )}
              {bestStreak >= 2 && (
                <span>
                  <small>Best streak</small>
                  <strong>🔥 {bestStreak}</strong>
                </span>
              )}
            </div>
          )}

          <p className="goal-note">{done >= goal ? "🎉 Daily goal reached" : `Daily goal: ${done} of ${goal} quizzes done`}</p>

          <div className="result-actions">
            {missed.length > 0 && !retryRound && (
              <button className="primary-btn" onClick={() => onRetryMissed(missed.map((r) => r.id))}>
                Retry {missed.length} missed <Icon name="refresh" size={18} />
              </button>
            )}
            <button className={missed.length > 0 && !retryRound ? "secondary-btn" : "primary-btn"} onClick={onReplay}>
              {retryRound ? "Play the full quiz" : "Play again"}
            </button>
            <button className="secondary-btn" onClick={share}>
              Share result
            </button>
            <button className="secondary-btn" onClick={onExit}>
              {exitLabel}
            </button>
          </div>
        </div>

        <section className="review">
          <div className="section-heading compact">
            <div>
              <p className="eyebrow">REVIEW</p>
              <h2>Your answers</h2>
            </div>
            {missed.length > 0 && (
              <div className="seg" role="group" aria-label="Filter answers">
                <button type="button" className={filter === "all" ? "active" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
                  All
                </button>
                <button type="button" className={filter === "missed" ? "active" : ""} aria-pressed={filter === "missed"} onClick={() => setFilter("missed")}>
                  Missed ({missed.length})
                </button>
              </div>
            )}
          </div>
          <div className="review-list">
            {shown.map((entry) => (
              <div className="review-row" key={entry.id}>
                <span className={`review-mark ${entry.correct ? "good" : "bad"}`}>
                  <Icon name={entry.correct ? "check" : "close"} size={16} />
                </span>
                <span className="review-copy">
                  <strong>{entry.q}</strong>
                  <small>
                    {entry.correct
                      ? entry.options[entry.correctIndex]
                      : `${entry.picked === -1 ? "No answer" : `You said ${entry.options[entry.picked]}`} · Correct: ${entry.options[entry.correctIndex]}`}
                  </small>
                  {entry.explanation && <small className="review-why">💡 {entry.explanation}</small>}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
