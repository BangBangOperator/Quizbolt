import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, startServer } from "./fakeDb.js";

const { db, profiles, rounds, calls } = createFakeDb();
let server, call;
before(async () => ({ server, call } = await startServer(db)));
after(() => server.close());

const json = async (r) => ({ status: r.status, ...(await r.json()) });

test("sign up validates with friendly messages (no field-name prefix)", async () => {
  assert.equal((await json(await call("POST", "/auth/signup", { name: " ", email: "a@b.co", password: "12345678" }, null))).message, "Please enter your name.");
  assert.equal((await json(await call("POST", "/auth/signup", { name: "Ann", email: "nope", password: "12345678" }, null))).message, "Enter a valid email address.");
  const short = await json(await call("POST", "/auth/signup", { name: "Ann", email: "a@b.co", password: "123" }, null));
  assert.deepEqual([short.status, short.code, short.message], [400, "validation", "Use at least 8 characters for your password."]);
});

test("sign up creates the account, a profile row, and returns a session; the same email again is email_taken", async () => {
  const r = await json(await call("POST", "/auth/signup", { name: "  Ann   Lee ", email: "ANN@Example.com", password: "12345678" }, null));
  assert.equal(r.status, 201);
  assert.deepEqual(r.user, { name: "Ann Lee", email: "ann@example.com" });
  assert.ok(r.session.access_token && r.session.refresh_token && r.session.expires_at);
  assert.equal(profiles.get("id-1").name, "Ann Lee");
  const again = await json(await call("POST", "/auth/signup", { name: "Ann", email: "ann@example.com", password: "12345678" }, null));
  assert.deepEqual([again.status, again.code], [409, "email_taken"]);
});

test("login: right password works, wrong password and unknown email give the same invalid_credentials", async () => {
  const ok = await json(await call("POST", "/auth/login", { email: "ann@example.com", password: "12345678" }, null));
  assert.deepEqual([ok.status, ok.user.name], [200, "Ann Lee"]);
  const bad = await json(await call("POST", "/auth/login", { email: "ann@example.com", password: "wrong-password" }, null));
  const none = await json(await call("POST", "/auth/login", { email: "nobody@example.com", password: "12345678" }, null));
  assert.deepEqual([bad.status, bad.code, bad.message], [401, "invalid_credentials", "Email or password is incorrect."]);
  assert.deepEqual([none.code, none.message], [bad.code, bad.message]);
});

test("refresh gives a new session; a bad refresh token is 401 invalid_token", async () => {
  const ok = await json(await call("POST", "/auth/refresh", { refresh_token: "rt-id-1" }, null));
  assert.equal(ok.session.access_token, "new-at");
  const bad = await json(await call("POST", "/auth/refresh", { refresh_token: "garbage" }, null));
  assert.deepEqual([bad.status, bad.code], [401, "invalid_token"]);
  assert.equal((await call("POST", "/auth/refresh", {}, null)).status, 401);
});

test("password reset always says sent, and rejects only malformed emails", async () => {
  assert.deepEqual(await (await call("POST", "/auth/reset", { email: "nobody@example.com" }, null)).json(), { sent: true });
  assert.deepEqual(calls.reset, ["nobody@example.com"]);
  assert.equal((await call("POST", "/auth/reset", { email: "x" }, null)).status, 400);
});

test("/me needs a login; a brand-new player starts at zero with no history", async () => {
  assert.equal((await call("GET", "/me", undefined, null)).status, 401);
  const me = await (await call("GET", "/me", undefined, "newbie")).json();
  assert.equal(me.user.name, "newbie"); // falls back to the part of the email before the @
  assert.deepEqual(me.profile, { points: 0, best: { points: 0, streak: 0 }, quizzesToday: 0, quizzesDay: null, unlocked: {}, onboarded: false, prefs: {}, favorites: [] });
  assert.deepEqual(me.history, []);
});

test("/me returns saved rounds in the shape the history screens read", async () => {
  rounds.push({ user_id: "carl", session_id: "s1", day: "2026-12-05", title: "Math quiz", kind: "category", config: { kind: "category", category: "Math" }, difficulty: "hard", correct: 7, total: 10, points: 900, best_streak: 4, avg_time: 6, cats: { Math: [7, 10] }, created_at: "2026-12-05T10:00:00.000Z" });
  const { history } = await (await call("GET", "/me", undefined, "carl")).json();
  assert.deepEqual(history, [{ t: Date.parse("2026-12-05T10:00:00.000Z"), day: "2026-12-05", title: "Math quiz", kind: "category", config: { kind: "category", category: "Math" }, difficulty: "hard", correct: 7, total: 10, points: 900, bestStreak: 4, avgTime: 6, cats: { Math: [7, 10] } }]);
});

test("PATCH /me saves name and onboarding; achievements can be added but never removed or overwritten", async () => {
  await call("GET", "/me", undefined, "dana");
  assert.equal((await call("PATCH", "/me", { name: "Dana K", onboarded: true, prefs: { difficulty: "hard", bogus: 1 }, favorites: ["Science", "Science", "Math"], unlocked: { first: 111 } }, "dana")).status, 200);
  await call("PATCH", "/me", { prefs: { sound: false } }, "dana"); // merged into the saved prefs, not replacing them
  assert.deepEqual([profiles.get("dana").name, profiles.get("dana").onboarded, profiles.get("dana").prefs, profiles.get("dana").favorites, profiles.get("dana").unlocked], ["Dana K", true, { difficulty: "hard", sound: false }, ["Science", "Math"], {}]); // achievements can NOT be claimed from the browser
  assert.equal((await call("PATCH", "/me", { prefs: { difficulty: "godmode" } }, "dana")).status, 400);
  assert.equal((await call("PATCH", "/me", { name: "x".repeat(40) }, "dana")).status, 400);
  assert.equal(profiles.get("dana").name, "Dana K");
});

test("reset clears points and history; delete removes the account", async () => {
  profiles.set("erin", { id: "erin", name: "Erin", points: 500, best_points: 300, best_streak: 3, quizzes_today: 2, quizzes_day: "2026-12-06", unlocked: { a: 1 }, onboarded: true });
  rounds.push({ user_id: "erin", session_id: "s9", created_at: new Date().toISOString() });
  assert.deepEqual(await (await call("POST", "/me/reset", {}, "erin")).json(), { reset: true });
  assert.deepEqual([profiles.get("erin").points, profiles.get("erin").unlocked, rounds.some((r) => r.user_id === "erin")], [0, {}, false]);
  assert.deepEqual(await (await call("DELETE", "/me", undefined, "erin")).json(), { deleted: true });
  assert.deepEqual(calls.deleted, ["erin"]);
});

test("a new password needs a login and a valid password", async () => {
  assert.equal((await call("POST", "/auth/password", { password: "newpass123" }, null)).status, 401);
  assert.equal((await call("POST", "/auth/password", { password: "123" }, "newbie")).status, 400);
  assert.deepEqual(await (await call("POST", "/auth/password", { password: "newpass123" }, "newbie")).json(), { updated: true });
  assert.equal(calls.passwords.length, 1);
  assert.equal(calls.passwords[0][1], "newpass123");
});
