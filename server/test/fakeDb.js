// Shared test helpers: an in-memory stand-in for the database (2 topics x 12 questions; the correct answer is
// always options[0]) and a way to make login tokens, so no Supabase is needed.
import { periodInfo } from "../src/periods.js";
import { SignJWT } from "jose";
import { AppError } from "../src/errors.js";
import { createApp } from "../src/app.js";
import { deriveStats, unlockedIds } from "../../src/utils/achievements.js";
import { loadConfig } from "../src/config.js";

export const SECRET = "test-shared-secret-test-shared-secret";
const URL_ = "http://127.0.0.1:1";

export const config = loadConfig({ NODE_ENV: "test", SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: "x".repeat(20), SUPABASE_JWT_SECRET: SECRET, MIN_ANSWER_MS: "0" }); // the answer-speed guard is tested on its own

export const token = (sub = "user-1", email = `${sub}@example.com`) =>
  new SignJWT({ email }).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuer(`${URL_}/auth/v1`).setAudience("authenticated").setExpirationTime("1h").sign(new TextEncoder().encode(SECRET));

export function createFakeDb() {
  const categories = [
    { slug: "science", name: "Science", emoji: "🧪", color: "mint" },
    { slug: "math", name: "Math", emoji: "🔢", color: "coral" },
  ];
  const questions = categories.flatMap((c) =>
    Array.from({ length: 12 }, (_, i) => ({ id: `${c.slug}-${i}`, category_slug: c.slug, q: `${c.name} question ${i}?`, options: [`right ${i}`, `wrong a${i}`, `wrong b${i}`, `wrong c${i}`], why: `because ${i}` })),
  );
  const sessions = new Map();
  const profiles = new Map();
  const rounds = [];
  const users = new Map(); // email -> { id, password }
  const calls = { reset: [], passwords: [], deleted: [], boards: [], cleanups: 0, roomLoads: 0 };
  const roomRows = new Map(); // code -> { room, members }
  const scores = []; // { user_id, period, key, points, quizzes, seq }
  const friends = []; // { user_id, friend_id }
  let seq = 0;

  const db = {
    ping: async () => true,
    listCategories: async () => categories.map((c) => ({ ...c, count: questions.filter((q) => q.category_slug === c.slug).length })),
    questionIds: async () => questions.map((q) => q.id),
    questionsByIds: async (ids) => questions.filter((q) => ids.includes(q.id)),
    questionsByCategory: async (slug) => questions.filter((q) => q.category_slug === slug),
    searchQuestions: async (term) => questions.filter((q) => q.q.toLowerCase().includes(term.toLowerCase())).slice(0, 8).map((q) => ({ id: q.id, q: q.q, category: categories.find((c) => c.slug === q.category_slug).name })),
    createSession: async (row) => {
      const id = crypto.randomUUID();
      sessions.set(id, { id, answers: {}, streak: 0, best_streak: 0, result: null, started_at: new Date().toISOString(), ...structuredClone(row) });
      return id;
    },
    getSession: async (id) => structuredClone(sessions.get(id) ?? null),
    updateSession: async (id, patch) => void Object.assign(sessions.get(id), structuredClone(patch)),

    // accounts
    createUser: async ({ email, password }) => {
      if (users.has(email)) throw new AppError("An account with this email already exists. Try signing in.", { code: "email_taken", status: 409 });
      const user = { id: `id-${users.size + 1}`, email };
      users.set(email, { ...user, password });
      return user;
    },
    signIn: async ({ email, password }) => {
      const u = users.get(email);
      if (!u || u.password !== password) throw new AppError("Email or password is incorrect.", { code: "invalid_credentials", status: 401 });
      return { user: { id: u.id, email, user_metadata: {} }, session: { access_token: `at-${u.id}`, refresh_token: `rt-${u.id}`, expires_at: 9999999999 } };
    },
    refresh: async (rt) => {
      if (!rt.startsWith("rt-")) throw new AppError("Your session has expired. Please sign in again.", { code: "invalid_token", status: 401 });
      return { access_token: "new-at", refresh_token: rt, expires_at: 9999999999 };
    },
    sendReset: async (email) => void calls.reset.push(email),
    setPassword: async (id, password) => void calls.passwords.push([id, password]),
    deleteUser: async (id) => void calls.deleted.push(id),

    // progress
    ensureProfile: async (id, name = "") => {
      if (!profiles.has(id)) profiles.set(id, { id, name, points: 0, best_points: 0, best_streak: 0, quizzes_today: 0, quizzes_day: null, points_today: 0, points_day: null, day_streak: 0, last_play_day: null, unlocked: {}, onboarded: false, prefs: {}, favorites: [], last_seen: null });
      return structuredClone(profiles.get(id));
    },
    updateProfile: async (id, patch) => void Object.assign(profiles.get(id), structuredClone(patch)),
    listRounds: async (userId) => rounds.filter((r) => r.user_id === userId).map((r) => ({ ...r })),
    // mirrors finish_round() in part6.sql (the real SQL is tested separately, on a real Postgres)
    finishRound: async (r) => {
      const dup = rounds.find((x) => x.session_id === r.session_id);
      if (dup) return { saved: false, points: dup.points };
      const p = await db.ensureProfile(r.user_id);
      const today = new Date().toISOString().slice(0, 10);
      const used = p.points_day === today ? p.points_today : 0;
      const granted = Math.max(0, Math.min(r.points, r.daily_cap - used));
      const { daily_cap, ...row } = structuredClone(r); // eslint-disable-line no-unused-vars
      rounds.push({ ...row, points: granted, created_at: new Date().toISOString() });
      const weekRows = () => scores.filter((x) => x.period === "week" && x.key === periodInfo("week").key);
      const before = weekRows().find((x) => x.user_id === r.user_id)?.points ?? 0;
      const rankBefore = 1 + weekRows().filter((x) => x.points > before).length;
      for (const period of ["week", "month", "all"]) {
        const key = periodInfo(period).key;
        let row2 = scores.find((x) => x.user_id === r.user_id && x.period === period && x.key === key);
        if (!row2) scores.push((row2 = { user_id: r.user_id, period, key, points: 0, quizzes: 0, seq: 0 }));
        row2.points += granted; row2.quizzes += 1; row2.seq = ++seq;
      }
      const rankAfter = 1 + weekRows().filter((x) => x.points > before + granted).length;
      const dayBefore = new Date(Date.parse(r.day) - 86_400_000).toISOString().slice(0, 10);
      const streak = p.last_play_day === r.day ? p.day_streak : p.last_play_day === dayBefore ? p.day_streak + 1 : 1;
      await db.updateProfile(r.user_id, { points: p.points + granted, best_points: Math.max(p.best_points, granted), best_streak: Math.max(p.best_streak, r.best_streak), quizzes_today: (p.quizzes_day === r.day ? p.quizzes_today : 0) + 1, quizzes_day: r.day, points_today: used + granted, points_day: today, day_streak: streak, last_play_day: r.day });
      // mirrors the achievements part of finish_round(): decided from the saved rounds
      const hist = rounds.filter((x) => x.user_id === r.user_id).map((x) => ({ ...x, bestStreak: x.best_streak }));
      const prof2 = profiles.get(r.user_id);
      const fresh = unlockedIds(deriveStats(hist, { points: prof2.best_points, streak: prof2.best_streak })).filter((id) => !prof2.unlocked[id]);
      for (const id of fresh) prof2.unlocked[id] = Date.now();
      return { saved: true, newly_unlocked: fresh, points: granted, capped: granted < r.points, rank_before: rankBefore, rank_after: rankAfter, total_points: p.points + granted, new_best: granted > p.best_points && p.best_points > 0, new_streak_best: r.best_streak > p.best_streak && r.best_streak >= 3 };
    },
    // mirrors get_board() in part6.sql
    getBoard: async ({ userId, period, key, prevKey, scope }) => {
      calls.boards.push({ userId, period, scope });
      const inScope = (id) => scope === "everyone" || id === userId || friends.some((f) => f.user_id === userId && f.friend_id === id);
      const pool = (k) => scores.filter((x) => x.period === period && x.key === k && inScope(x.user_id));
      const sorted = pool(key).sort((a, b) => b.points - a.points || a.seq - b.seq);
      const prof = (id) => profiles.get(id) ?? { name: "", points: 0, day_streak: 0, last_play_day: null };
      const info = (x) => ({ id: x.user_id, name: prof(x.user_id).name || "Player", score: x.points, quizzes: x.quizzes, total: prof(x.user_id).points, streak: prof(x.user_id).day_streak });
      const mine = scores.find((x) => x.user_id === userId && x.period === period && x.key === key);
      const myPoints = mine?.points ?? 0;
      const rank = 1 + pool(key).filter((x) => x.points > myPoints).length;
      let move = 0;
      const prev = prevKey && mine ? scores.find((x) => x.user_id === userId && x.period === period && x.key === prevKey) : null;
      if (prev) move = 1 + pool(prevKey).filter((x) => x.points > prev.points).length - rank;
      const above = sorted.filter((x) => x.points > myPoints).at(-1);
      const below = sorted.find((x) => x.points < myPoints && x.user_id !== userId);
      const p = prof(userId);
      return { rows: sorted.slice(0, 50).map(info), me: { id: userId, name: p.name || "Player", score: myPoints, quizzes: mine?.quizzes ?? 0, total: p.points, rank, streak: p.day_streak }, next: above ? { id: above.user_id, name: info(above).name, score: above.points } : null, behind: below ? { id: below.user_id, name: info(below).name, score: below.points } : null, move };
    },
    countSessionsSince: async (userId, iso) => [...sessions.values()].filter((x) => x.user_id === userId && x.started_at >= iso).length,
    cleanup: async () => void calls.cleanups++,

    // friends and rooms
    listFriends: async (userId) => friends.filter((x) => x.user_id === userId).map((x) => { const p = profiles.get(x.friend_id) ?? {}; return { id: x.friend_id, name: p.name ?? "", points: p.points ?? 0, last_seen: p.last_seen ?? null }; }),
    addFriends: async (a, b) => { for (const [u, v] of [[a, b], [b, a]]) if (!friends.some((x) => x.user_id === u && x.friend_id === v)) friends.push({ user_id: u, friend_id: v }); },
    touchProfile: async (id) => { if (profiles.has(id)) profiles.get(id).last_seen = new Date().toISOString(); },
    createRoom: async (r) => { if (roomRows.has(r.code)) return false; roomRows.set(r.code, { room: { ...r }, members: [] }); return true; },
    addRoomMember: async (code, m) => { const row = roomRows.get(code); if (row && !row.members.some((x) => x.member_key === m.member_key)) row.members.push({ ...m }); },
    removeRoomMember: async (code, key) => { const row = roomRows.get(code); if (row) row.members = row.members.filter((x) => x.member_key !== key); },
    deleteRoom: async (code) => void roomRows.delete(code),
    loadRoom: async (code) => { calls.roomLoads++; const row = roomRows.get(code); return row && Date.parse(row.room.expires_at) > Date.now() ? structuredClone(row) : null; },
    resetProgress: async (userId) => {
      for (let i = rounds.length - 1; i >= 0; i--) if (rounds[i].user_id === userId) rounds.splice(i, 1);
      for (let i = scores.length - 1; i >= 0; i--) if (scores[i].user_id === userId) scores.splice(i, 1);
      await db.updateProfile(userId, { points: 0, best_points: 0, best_streak: 0, quizzes_today: 0, quizzes_day: null, unlocked: {} });
    },
  };
  return { db, sessions, profiles, rounds, users, calls, scores, friends };
}

// starts the app on a random port; returns a fetch helper that sends the given user's token
export async function startServer(db, overrides = {}) {
  const server = await new Promise((res) => { const s = createApp({ db, config: { ...config, ...overrides } }).listen(0, () => res(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, as = "user-1") =>
    fetch(url + path, {
      method,
      headers: { "content-type": "application/json", ...(as ? { authorization: `Bearer ${await token(as)}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { server, call };
}
