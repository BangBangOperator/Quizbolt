// The ONLY module the UI imports data from. Every function is async and returns plain JSON.
// Quiz functions (categories, sessions, answers, search) call the real Express server when
// VITE_API_URL points at one (see http.js). Friends and rooms use it too.
import { request } from "./client";
import { API_URL, del, get, patch, post, postWithToken } from "./http";
import { clearSession, saveSession } from "./session";
import { todayKey } from "@/utils/format";
import * as server from "./mock/server";

// picks the real call when a server is configured, the mock otherwise
/** true when a real server is configured (see http.js) */
export const isLive = Boolean(API_URL);

const live = (real, mock) => (...args) => (API_URL ? real(...args) : mock(...args));

export { ApiError } from "./client";
export { QUICK_PLAY_COUNT, DIFFICULTIES } from "./mock/server";

/** [{ name, slug, emoji, color, count }] */
export const getCategories = live(() => get("/categories"), () => request(() => server.listCategories()));

/**
 * Start a round. config: { kind: "quick" } | { kind: "category", category } | { kind: "retry", ids },
 *   plus { difficulty: "easy"|"medium"|"hard", questionTime }
 * -> { id, title, difficulty, timeLimit, questions: [{ id, q, category, options }] }   (never includes answers)
 */
export const startSession = live((config) => post("/sessions", config), (config) => request(() => server.createSession(config)));

/** Grade one answer. picked = option index, or -1 when time ran out. -> { correct, correctIndex, explanation, streak, streakBonus, earned } */
export const submitAnswer = live(
  ({ sessionId, questionId, picked, timeLeft }) => post(`/sessions/${encodeURIComponent(sessionId)}/answers`, { questionId, picked, timeLeft }),
  (payload) => request(() => server.gradeAnswer(payload), { latency: 120 }),
);

/** Close the round. -> { title, difficulty, bestStreak, total, correct, points, avgTime, review: [...] }  (safe to call twice) */
export const completeSession = live(
  (sessionId) => post(`/sessions/${encodeURIComponent(sessionId)}/complete`, { day: todayKey() }), // the server saves the round to the account
  (sessionId) => request(() => server.finishSession({ sessionId })),
);

/** -> { rows, me, next, behind, period, scope } */
export const getLeaderboard = live(
  ({ period = "week", scope = "everyone" } = {}) => get(`/leaderboard?period=${encodeURIComponent(period)}&scope=${encodeURIComponent(scope)}`), // points, quizzesDone and initials are NOT sent: the server knows them
  (params) => request(() => server.leaderboard(params)),
);

/** params: { rank, move, streak } -> [{ id, emoji, type, color, title, text, time, href }] */
export const getNotifications = live(
  ({ streak = 0 } = {}) => get(`/notifications?streak=${encodeURIComponent(streak)}`), // rank and move come from the server's own board
  (params) => request(() => server.listNotifications(params)),
);

/** Question search (text only, never answers). -> [{ id, q, category }] */
export const searchQuestions = live(
  (term) => get(`/questions/search?term=${encodeURIComponent(term)}`),
  (term) => request(() => server.searchQuestions({ term }), { latency: 120 }),
);

/** Mock: removes the account. -> { deleted: true } */
export const deleteAccount = live(() => del("/me"), (email) => request(() => server.deleteAccount({ email }), { latency: 400 }));

/* ------------------------------------------------------------------ auth */
/** -> { user: { name, email } }. Throws ApiError (validation | email_taken) */
export const signUp = live(
  async (payload) => {
    const { user, session } = await post("/auth/signup", payload);
    saveSession(session);
    return { user };
  },
  (payload) => request(() => server.signUp(payload), { latency: 500 }),
);
/** -> { user: { name, email } }. Throws ApiError (invalid_credentials) */
export const logIn = live(
  async (payload) => {
    const { user, session } = await post("/auth/login", payload);
    saveSession(session);
    return { user };
  },
  (payload) => request(() => server.logIn(payload), { latency: 500 }),
);
/** -> { sent: true } (identical whether or not the account exists) */
export const requestPasswordReset = live((payload) => post("/auth/reset", payload), (payload) => request(() => server.requestReset(payload), { latency: 500 }));
/** Finish a password reset. token = the one in the reset link. -> { updated: true } */
export const setNewPassword = live(
  ({ token, password }) => postWithToken(token, "/auth/password", { password }),
  () => request(() => ({ updated: true }), { latency: 500 }),
);
/** forget the login on this device */
export const endSession = clearSession;

/* ------------------------------------------------------- account progress (server only) */
/** -> { user: { name, email }, profile: { points, best, quizzesToday, quizzesDay, unlocked, onboarded }, history: [...] } */
export const getMe = () => get("/me");
/** patch: { name?, onboarded?, unlocked? } */
export const updateMe = (changes) => patch("/me", changes);
/** clears points and history on the account */
export const resetMyProgress = () => post("/me/reset");

/* ------------------------------------------------------- friends & rooms */
const enc = encodeURIComponent;
/** -> [{ id, name, initials, color, level, online }] */
export const getFriends = live(() => get("/friends"), () => request(() => server.listFriends()));
/** room: { code, config: { kind, category?, difficulty }, host, members: [{ id, name, initials, color, isMe? }] }. The server takes your name from your profile. */
export const createRoom = live((config) => post("/rooms", config), (config, host) => request(() => server.createRoom(config, host)));
export const getRoom = live((code) => get(`/rooms/${enc(code)}`), (code) => request(() => server.getRoom({ code }), { latency: 80 }));
export const joinRoom = live((code) => post(`/rooms/${enc(code)}/join`), (code, me) => request(() => server.joinRoom({ code }, me)));
export const startMatch = live((code) => post(`/rooms/${enc(code)}/start`), () => request(() => { throw new Error("Playing together needs the server (set VITE_API_URL)."); }));
export const inviteFriend = live((code, friendId) => post(`/rooms/${enc(code)}/invite`, { friendId }), (code, friendId) => request(() => server.inviteFriend({ code, friendId }), { latency: 150 }));
export const leaveRoom = live((code) => post(`/rooms/${enc(code)}/leave`), (code) => request(() => server.leaveRoom({ code }), { latency: 80 }));
