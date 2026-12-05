// The ONLY module the UI imports data from. Every function is async and returns plain JSON.
// To connect the real backend, swap each function's body for a fetch() call, e.g.
//   export const getCategories = () => http.get("/categories");
// Components, loading/error states and toasts are already wired to these promises.
import { request } from "./client";
import * as server from "./mock/server";

export { ApiError } from "./client";
export { QUICK_PLAY_COUNT, DIFFICULTIES } from "./mock/server";

/** [{ name, slug, emoji, color, count }] */
export const getCategories = () => request(() => server.listCategories());

/**
 * Start a round. config: { kind: "quick" } | { kind: "category", category } | { kind: "retry", ids },
 *   plus { difficulty: "easy"|"medium"|"hard", questionTime }
 * -> { id, title, difficulty, timeLimit, questions: [{ id, q, category, options }] }   (never includes answers)
 */
export const startSession = (config) => request(() => server.createSession(config));

/** Grade one answer. picked = option index, or -1 when time ran out. -> { correct, correctIndex, explanation, streak, streakBonus, earned } */
export const submitAnswer = (payload) => request(() => server.gradeAnswer(payload), { latency: 120 });

/** Close the round. -> { title, difficulty, bestStreak, total, correct, points, avgTime, review: [...] }  (safe to call twice) */
export const completeSession = (sessionId) => request(() => server.finishSession({ sessionId }));

/** -> { rows, me, next, behind, period, scope } */
export const getLeaderboard = (params) => request(() => server.leaderboard(params));

/** params: { rank, move, streak } -> [{ id, emoji, type, color, title, text, time, href }] */
export const getNotifications = (params) => request(() => server.listNotifications(params));

/** Question search (text only, never answers). -> [{ id, q, category }] */
export const searchQuestions = (term) => request(() => server.searchQuestions({ term }), { latency: 120 });

/** Mock: removes the account. -> { deleted: true } */
export const deleteAccount = (email) => request(() => server.deleteAccount({ email }), { latency: 400 });

/* ------------------------------------------------------------------ auth */
/** -> { user: { name, email } }. Throws ApiError (validation | email_taken) */
export const signUp = (payload) => request(() => server.signUp(payload), { latency: 500 });
/** -> { user: { name, email } }. Throws ApiError (invalid_credentials) */
export const logIn = (payload) => request(() => server.logIn(payload), { latency: 500 });
/** -> { sent: true } (identical whether or not the account exists) */
export const requestPasswordReset = (payload) => request(() => server.requestReset(payload), { latency: 500 });

/* ------------------------------------------------------- friends & rooms */
/** -> [{ id, name, initials, color, level, online }] */
export const getFriends = () => request(() => server.listFriends());
/** room: { code, config: { kind, category?, difficulty }, host, members: [{ id, name, initials, color }] } */
export const createRoom = (config, host) => request(() => server.createRoom(config, host));
export const getRoom = (code) => request(() => server.getRoom({ code }), { latency: 80 });
export const joinRoom = (code, me) => request(() => server.joinRoom({ code }, me));
export const inviteFriend = (code, friendId) => request(() => server.inviteFriend({ code, friendId }), { latency: 150 });
export const leaveRoom = (code) => request(() => server.leaveRoom({ code }), { latency: 80 });
