// Live room matches. The server owns the clock, so everyone sees the same question at the same time.
// A question closes when every player has answered or its time runs out, then the answer is shown briefly.
import { AppError } from "./errors.js";

export const MIN_PLAYERS = 2;
const PRESENT_MS = 15_000; // a player must have polled the room this recently to be included
const COUNTDOWN_MS = 3000;
const REVEAL_MS = 4000;
const GRACE_MS = 1500; // lets a "time's up" or last-second answer arrive

export const seen = (room, userId) => ((room.seen ??= new Map()).set(userId, Date.now()));

function advance(match, now = Date.now()) {
  if (match.phase === "countdown" && now >= match.until) Object.assign(match, { phase: "question", until: now + match.timeLimit * 1000 });
  if (match.phase === "question") {
    const id = match.questions[match.index].id;
    const all = match.players.every((p) => p.left || p.answers[id]);
    if (all || now >= match.until + GRACE_MS) Object.assign(match, { phase: "reveal", until: now + REVEAL_MS });
  } else if (match.phase === "reveal" && now >= match.until) {
    if (match.index === match.questions.length - 1) match.phase = "finished";
    else Object.assign(match, { phase: "question", index: match.index + 1, until: now + match.timeLimit * 1000 });
  }
}

export function assertCanStart(room, userId) {
  if (room.hostId !== userId) throw new AppError("Only the room creator can start the quiz.", { code: "forbidden", status: 403 });
  if (room.match) advance(room.match);
  if (room.match && room.match.phase !== "finished") throw new AppError("The quiz is already running.", { code: "match_running", status: 409 });
  const now = Date.now();
  const players = room.members.filter((m) => m.id === userId || now - (room.seen?.get(m.id) ?? 0) < PRESENT_MS);
  if (players.length < MIN_PLAYERS) throw new AppError("You need at least one other player in the room to start.", { code: "not_enough_players", status: 409 });
  return players;
}

export function createMatch({ id, title, difficulty, timeLimit, questions, players }) {
  return {
    id, title, difficulty, timeLimit, questions, index: 0, phase: "countdown", until: Date.now() + COUNTDOWN_MS,
    players: players.map((p) => ({ ...p, answers: {}, left: false })),
  };
}

export function recordAnswer(match, sessionId, questionId, grade) {
  const player = match?.players.find((p) => p.sessionId === sessionId);
  if (player) player.answers[questionId] = grade;
}

/** what one player is allowed to see: only the current question, and scores only at the end */
export function viewMatch(match, userId) {
  if (!match) return null;
  advance(match);
  const me = match.players.find((p) => p.id === userId);
  if (!me) return null;
  const { answer, why, ...question } = match.questions[match.index]; // eslint-disable-line no-unused-vars
  const done = match.phase === "finished";
  return {
    id: match.id, title: match.title, difficulty: match.difficulty, timeLimit: match.timeLimit,
    phase: match.phase, index: match.index, total: match.questions.length,
    msLeft: Math.max(0, match.until - Date.now()),
    question: match.phase === "countdown" || done ? null : question,
    sessionId: me.sessionId,
    players: match.players.map((p) => ({
      id: p.id, name: p.name, isMe: p.id === userId, left: p.left,
      answered: Boolean(p.answers[question.id]),
      ...(done ? { correct: Object.values(p.answers).filter((g) => g.correct).length, points: Object.values(p.answers).reduce((n, g) => n + g.earned, 0) } : {}),
    })),
  };
}
