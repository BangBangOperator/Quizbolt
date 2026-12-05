// A fake backend that lives in the browser. It owns everything a real server must own:
// the correct answers, the scoring, and the grading of finished rounds.
// The client only ever sees questions WITHOUT answers.
import { bank } from "./bank";
import { buildBoard, PLAYER_STREAK, START_QUIZZES } from "./leaderboard";
import { ApiError } from "../client";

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

const keyed = (category, list) => list.map((item, i) => ({ ...item, category, key: `${slugOf(category)}-${i}`, why: item.why ?? "" }));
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
  } else chosen = shuffle(keyed(config.category, bank[config.category])).slice(0, QUICK_PLAY_COUNT); // a topic round is 10 random questions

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
      category: q.category,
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

export function listNotifications({ rank, move, streak } = {}) {
  const rankTitle = move > 0 ? `You moved up ${move} ${move === 1 ? "rank" : "ranks"}` : move < 0 ? `You slipped ${-move} ${move === -1 ? "rank" : "ranks"}` : "Your weekly rank";
  return [
    { id: "rank", emoji: "🏆", type: "notifRank", color: "yellow", title: rankTitle, text: rank ? `You're #${rank} on this week's leaderboard.` : "See where you stand this week.", time: "This week", href: "/leaderboard" },
    { id: "streak", emoji: "🔥", type: "notifStreak", color: "peach", title: streak > 0 ? `${streak} day streak!` : "Start a streak today", text: "Play one quiz today to keep it going.", time: "Today", href: "/quiz" },
    { id: "invite", emoji: "👋", type: "notifInvites", color: "pink", title: "Noah Kim invited you", text: "Join his room and play together.", time: "Yesterday", href: "/friends/QUIZ1" },
  ];
}

export { START_QUIZZES };

/* ------------------------------------------------------------------ auth */
// MOCK ONLY: accounts live in this browser's localStorage and passwords are stored in plain text.
// A real backend hashes passwords, sets a secure session cookie and sends real emails.
const ACCOUNTS_KEY = "quiz-mock-accounts";
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function readAccounts() {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY)) ?? {};
  } catch {
    return {};
  }
}
function writeAccounts(accounts) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    /* storage blocked: the account only lives until reload */
  }
}

export function signUp({ name, email, password }) {
  const key = String(email ?? "").trim().toLowerCase();
  if (!String(name ?? "").trim()) throw new ApiError("Please enter your name.", { code: "validation", status: 422 });
  if (!emailOk(key)) throw new ApiError("Enter a valid email address.", { code: "validation", status: 422 });
  if (String(password ?? "").length < 8) throw new ApiError("Use at least 8 characters for your password.", { code: "validation", status: 422 });
  const accounts = readAccounts();
  if (accounts[key]) throw new ApiError("An account with this email already exists. Try signing in.", { code: "email_taken", status: 409 });
  accounts[key] = { name: name.trim().replace(/\s+/g, " "), email: key, password };
  writeAccounts(accounts);
  return { user: { name: accounts[key].name, email: key } };
}

export function logIn({ email, password }) {
  const key = String(email ?? "").trim().toLowerCase();
  const account = readAccounts()[key];
  // same message for "no such account" and "wrong password", so emails can't be probed
  if (!account || account.password !== password) throw new ApiError("Email or password is incorrect.", { code: "invalid_credentials", status: 401 });
  return { user: { name: account.name, email: key } };
}

export function requestReset({ email }) {
  if (!emailOk(String(email ?? "").trim())) throw new ApiError("Enter a valid email address.", { code: "validation", status: 422 });
  return { sent: true }; // always "sent": the answer never reveals whether an account exists
}

/* --------------------------------------------------------------- friends */
const friendList = [
  { id: "noah", name: "Noah Kim", initials: "NK", level: 16, online: true },
  { id: "luca", name: "Luca Ray", initials: "LR", level: 15, online: true },
  { id: "zoe", name: "Zoe Martin", initials: "ZM", level: 13, online: false },
  { id: "priya", name: "Priya Nair", initials: "PN", level: 11, online: true },
  { id: "sam", name: "Sam Rivera", initials: "SR", level: 11, online: false },
];
const pastelFor = ["#ffc7d9", "#bcebe0", "#bdddf8", "#ffe7d4", "#fff1bd"];

export function listFriends() {
  return friendList.map((f, i) => ({ ...f, color: pastelFor[i % pastelFor.length] }));
}

/* ----------------------------------------------------------------- rooms */
// A room is a lobby: it holds the quiz settings and who has joined. (Live head-to-head scoring is
// the real backend's job: it would use websockets.) Invited friends "join" a couple of seconds later.
const rooms = new Map();
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I, so codes are easy to read aloud

rooms.set("QUIZ1", { code: "QUIZ1", config: { kind: "category", category: "Science", difficulty: "medium" }, host: "Noah Kim", members: [{ id: "noah", name: "Noah Kim", initials: "NK", color: "#bdddf8", joinedAt: 0 }], createdAt: 0 });

function publicRoom(room) {
  const now = Date.now();
  return { ...room, members: room.members.filter((m) => m.joinedAt <= now) };
}

export function createRoom({ kind, category, difficulty }, host) {
  if (kind === "category" && !bank[category]) throw new ApiError("That category doesn't exist.", { code: "not_found", status: 404 });
  let code;
  do code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
  while (rooms.has(code));
  const config = { kind: kind === "quick" ? "quick" : "category", ...(kind === "category" ? { category } : {}), difficulty: DIFFICULTIES[difficulty] ? difficulty : "medium" };
  const room = { code, config, host: host.name, members: [{ id: "me", name: host.name, initials: host.initials, color: null, joinedAt: 0 }], createdAt: Date.now() };
  rooms.set(code, room);
  return publicRoom(room);
}

export function getRoom({ code }) {
  const room = rooms.get(String(code ?? "").toUpperCase());
  if (!room) throw new ApiError("We couldn't find that room. Check the code and try again.", { code: "not_found", status: 404 });
  return publicRoom(room);
}

export function joinRoom({ code }, me) {
  const room = rooms.get(String(code ?? "").trim().toUpperCase());
  if (!room) throw new ApiError("We couldn't find that room. Check the code and try again.", { code: "not_found", status: 404 });
  if (!room.members.some((m) => m.id === "me")) room.members.push({ id: "me", name: me.name, initials: me.initials, color: null, joinedAt: 0 });
  return publicRoom(room);
}

export function inviteFriend({ code, friendId }) {
  const room = rooms.get(code);
  const friend = friendList.find((f) => f.id === friendId);
  if (!room || !friend) throw new ApiError("Room or friend not found.", { code: "not_found", status: 404 });
  if (!room.members.some((m) => m.id === friend.id)) {
    room.members.push({ id: friend.id, name: friend.name, initials: friend.initials, color: pastelFor[friendList.indexOf(friend) % pastelFor.length], joinedAt: Date.now() + 1500 + Math.random() * 2500 });
  }
  return { invited: true };
}

export function leaveRoom({ code }) {
  const room = rooms.get(code);
  if (room && room.host !== "Noah Kim") rooms.delete(code);
  else if (room) room.members = room.members.filter((m) => m.id !== "me");
  return { left: true };
}

/* ---------------------------------------------------------------- search */
// Finds questions by their text. Only the question and its topic are returned, never the answers.
export function searchQuestions({ term }) {
  const needle = String(term ?? "").trim().toLowerCase();
  if (needle.length < 2) return [];
  return Object.entries(bank)
    .flatMap(([category, list]) => list.map((item, i) => ({ id: `${slugOf(category)}-${i}`, q: item.q, category })))
    .filter((item) => item.q.toLowerCase().includes(needle))
    .slice(0, 8);
}

export function deleteAccount({ email }) {
  const accounts = readAccounts();
  delete accounts[String(email ?? "").toLowerCase()];
  writeAccounts(accounts);
  return { deleted: true };
}
