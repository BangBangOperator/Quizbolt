// A fake backend that lives in the browser. It owns everything a real server must own:
// the correct answers, the scoring, and the grading of finished rounds.
// The client only ever sees questions WITHOUT answers.
import { bank } from "./questions";
import { buildBoard, PLAYER_STREAK, START_QUIZZES } from "./leaderboard";
import { ApiError } from "../client";
import { explanations } from "./explanations";

const slugOf = (name) => name.toLowerCase().replace(/\s+/g, "-");

export const QUICK_PLAY_COUNT = 10;

const categoryMeta = [
  { name: "Science", emoji: "🧪", color: "mint" },
  { name: "History", emoji: "🏛️", color: "peach" },
  { name: "Geography", emoji: "🌍", color: "blue" },
  { name: "Arts", emoji: "🎨", color: "pink" },
  { name: "Technology", emoji: "💻", color: "lilac" },
  { name: "Sports", emoji: "⚽", color: "mint" },
  { name: "Music", emoji: "🎵", color: "pink" },
  { name: "Movies", emoji: "🎬", color: "yellow" },
  { name: "Nature", emoji: "🌿", color: "teal" },
  { name: "Food", emoji: "🍜", color: "peach" },
  { name: "Literature", emoji: "📚", color: "blue" },
  { name: "Math", emoji: "🔢", color: "coral" },
];

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const uid = () => Math.random().toString(36).slice(2);

/* ------------------------------------------------------------ categories */

export function listCategories() {
  return categoryMeta.map((c) => ({ ...c, slug: slugOf(c.name), count: bank[c.name].length }));
}

/* -------------------------------------------------------------- sessions */

const sessions = new Map(); // id -> { title, questions: [{ id, q, category, options, answer }], answers: {}, result }

// Difficulty is decided here, not in the browser: it changes the clock, how many answers
// are on screen, and how much a right answer is worth.
export const DIFFICULTIES = {
  easy: { time: 1.5, options: 3, mul: 0.75 },
  medium: { time: 1, options: 4, mul: 1 },
  hard: { time: 0.6, options: 4, mul: 1.5 },
};

export const STREAK_STEP = 20; // bonus per extra right answer in a row
export const STREAK_CAP = 5; // the bonus stops growing after this many steps

const keyed = (category, list) => list.map((item, i) => ({ ...item, category, key: `${slugOf(category)}-${i}`, why: explanations[category]?.[i] ?? "" }));
const allQuestions = () => Object.entries(bank).flatMap(([category, list]) => keyed(category, list));

// config: { kind: "quick" } | { kind: "category", category } | { kind: "retry", ids: [...], title? }
//   plus optional { difficulty: "easy" | "medium" | "hard", questionTime: seconds }
export function createSession(config) {
  if (config.kind === "category" && !bank[config.category]) {
    throw new ApiError("That category doesn't exist.", { code: "not_found", status: 404 });
  }
  const level = DIFFICULTIES[config.difficulty] ? config.difficulty : "medium";
  const rules = DIFFICULTIES[level];
  const baseTime = [15, 20, 30].includes(config.questionTime) ? config.questionTime : 20;
  const timeLimit = Math.max(8, Math.round(baseTime * rules.time));

  let chosen;
  if (config.kind === "quick") chosen = shuffle(allQuestions()).slice(0, QUICK_PLAY_COUNT);
  else if (config.kind === "retry") {
    const wanted = new Set(config.ids ?? []);
    chosen = shuffle(allQuestions().filter((item) => wanted.has(item.key)));
    if (chosen.length === 0) throw new ApiError("Nothing to retry.", { code: "not_found", status: 404 });
  } else chosen = shuffle(keyed(config.category, bank[config.category]));

  const questions = chosen.map((item) => {
    // the first option in the bank is the right one; shuffle so position never leaks
    const all = shuffle(item.options.map((text, i) => ({ text, correct: i === 0 })));
    // easy mode removes one wrong answer
    let options = all;
    if (rules.options < all.length) {
      const drop = all.findIndex((o) => !o.correct);
      options = all.filter((_, i) => i !== drop);
    }
    return {
      id: item.key,
      q: item.q,
      category: item.category,
      options: options.map((o) => o.text),
      answer: options.findIndex((o) => o.correct),
      why: item.why,
    };
  });

  const id = uid();
  const title = config.kind === "quick" ? "Quick Play" : config.kind === "retry" ? "Missed questions" : `${config.category} quiz`;
  sessions.set(id, { title, difficulty: level, mul: rules.mul, timeLimit, questions, answers: {}, streak: 0, bestStreak: 0, result: null });

  // what the client receives: no `answer` and no `why` until the question is graded
  return {
    id,
    title,
    difficulty: level,
    timeLimit,
    questions: questions.map(({ answer, why, ...publicQuestion }) => publicQuestion), // eslint-disable-line no-unused-vars
  };
}

function getSession(id) {
  const session = sessions.get(id);
  if (!session) throw new ApiError("This quiz session has expired. Please start again.", { code: "session_expired", status: 410 });
  return session;
}

// `timeLeft` is reported by the client here. A real server should measure the time itself
// (when it sent the question vs. when the answer arrived) so scores can't be faked.
export function gradeAnswer({ sessionId, questionId, picked, timeLeft }) {
  const session = getSession(sessionId);
  const question = session.questions.find((q) => q.id === questionId);
  if (!question) throw new ApiError("Unknown question.", { code: "not_found", status: 404 });

  // idempotent: answering twice (retry after a dropped response) returns the first grade
  const existing = session.answers[questionId];
  if (existing) return existing.grade;

  const questionTime = session.timeLimit;
  const left = Math.min(Math.max(Number(timeLeft) || 0, 0), questionTime);
  const correct = picked === question.answer;

  // streak: consecutive right answers. The first one pays no bonus, each further one pays more.
  session.streak = correct ? session.streak + 1 : 0;
  session.bestStreak = Math.max(session.bestStreak, session.streak);
  const streakBonus = correct ? Math.min(session.streak - 1, STREAK_CAP) * STREAK_STEP : 0;
  const speedBonus = correct ? Math.round((left / questionTime) * 100) : 0;

  const grade = {
    correct,
    correctIndex: question.answer,
    explanation: question.why,
    streak: session.streak,
    streakBonus: Math.round(streakBonus * session.mul),
    earned: correct ? Math.round((100 + speedBonus + streakBonus) * session.mul) : 0,
  };
  session.answers[questionId] = { picked, spent: questionTime - left, grade };
  return grade;
}

export function finishSession({ sessionId }) {
  const session = getSession(sessionId);
  if (session.result) return session.result;

  const review = session.questions.map((q) => {
    const a = session.answers[q.id];
    return {
      id: q.id,
      q: q.q,
      options: q.options,
      picked: a ? a.picked : -1,
      correctIndex: q.answer,
      correct: a ? a.grade.correct : false,
      earned: a ? a.grade.earned : 0,
      explanation: q.why,
      spent: a ? a.spent : 0,
    };
  });
  const total = review.length;
  const correct = review.filter((r) => r.correct).length;
  const points = review.reduce((sum, r) => sum + r.earned, 0);
  const avgTime = Math.round(review.reduce((sum, r) => sum + r.spent, 0) / Math.max(total, 1));
  session.result = { title: session.title, difficulty: session.difficulty, bestStreak: session.bestStreak, total, correct, points, avgTime, review };
  return session.result;
}

/* ----------------------------------------------------------- leaderboard */

export function leaderboard({ period, scope, points, quizzesDone, initials }) {
  const board = buildBoard(period, points, scope, quizzesDone, initials);
  return { ...board, next: board.next, behind: board.behind };
}

/* --------------------------------------------------------- notifications */

export function listNotifications() {
  return [
    { id: 1, emoji: "🏆", type: "notifRank", color: "yellow", title: "You moved up 2 ranks", text: "You're now #8 on this week's leaderboard.", time: "2 min ago", unread: true },
    { id: 2, emoji: "🔥", type: "notifStreak", color: "peach", title: `${PLAYER_STREAK} day streak!`, text: "Play one quiz today to keep it going.", time: "1 hour ago", unread: true },
    { id: 4, emoji: "👋", type: "notifInvites", color: "pink", title: "Noah Kim invited you", text: "Join his room and play together.", time: "Yesterday", unread: false },
  ];
}

export { START_QUIZZES };
