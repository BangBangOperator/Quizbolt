import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, startServer } from "./fakeDb.js";
import { validDay } from "../src/quiz.js";
import { weekKey, monthKey, periodInfo } from "../src/periods.js";
import { createTtlCache } from "../src/cache.js";
import { DAILY_POINT_CAP, MAX_ROUNDS_PER_DAY } from "../../src/shared/scoring.js";

const { db, sessions, profiles, rounds, calls, scores, friends } = createFakeDb();
let server, call;
before(async () => ({ server, call } = await startServer(db)));
after(() => server.close());

const dayOf = (n = 0) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const keyOf = (session, qid) => sessions.get(session.id).questions.find((q) => q.id === qid).answer;
// plays one round as `as`, answering `right` questions correctly (the test peeks at the answer key)
async function play(as, right = 3, { day = dayOf(0), difficulty = "medium" } = {}) {
  const s = await (await call("POST", "/sessions", { kind: "category", category: "Science", difficulty, questionTime: 20 }, as)).json();
  for (const q of s.questions.slice(0, right)) await call("POST", `/sessions/${s.id}/answers`, { questionId: q.id, picked: keyOf(s, q.id), timeLeft: 0 }, as);
  const res = await call("POST", `/sessions/${s.id}/complete`, { day }, as);
  return { s, res, body: await res.json() };
}

/* -------------------------------------------------------- hardening */
test("validDay only believes a real date within a day of the server's date", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(validDay("2026-12-06", now), "2026-12-06");
  assert.equal(validDay("2026-12-07", now), "2026-12-07"); // a timezone ahead of UTC
  assert.equal(validDay("2026-12-05", now), "2026-12-05"); // a timezone behind UTC
  for (const bad of ["9999-99-99", "2026-13-45", "2026-02-30", "2099-01-01", "2020-01-01", "tomorrow", "", null, undefined, 20261206, {}]) {
    assert.equal(validDay(bad, now), "2026-12-06", `${JSON.stringify(bad)} should fall back to today`);
  }
});

test("an invented day no longer breaks saving, and can't fake a streak: today is used", async () => {
  const { res, body } = await play("dayfaker", 2, { day: "9999-99-99" });
  assert.equal(res.status, 200);
  assert.equal(body.points, 220);
  assert.equal(rounds.find((r) => r.user_id === "dayfaker").day, dayOf(0));
  const far = await play("dayfaker", 1, { day: "2099-01-01" });
  assert.equal(far.res.status, 200);
  assert.equal(rounds.filter((r) => r.user_id === "dayfaker").every((r) => r.day === dayOf(0)), true);
});

test("points above the daily limit are not granted, and the round says so", async () => {
  await db.ensureProfile("grinder");
  await db.updateProfile("grinder", { points_today: DAILY_POINT_CAP - 150, points_day: dayOf(0), points: DAILY_POINT_CAP - 150 });
  const { body } = await play("grinder", 3); // would be worth 360
  assert.equal(body.points, 150);
  assert.equal(body.capped, true);
  assert.equal(profiles.get("grinder").points, DAILY_POINT_CAP);
  const again = await play("grinder", 3);
  assert.equal(again.body.points, 0); // limit reached: still playable, nothing earned
  assert.equal(again.body.capped, true);
  assert.equal(profiles.get("grinder").points, DAILY_POINT_CAP);
  assert.equal(rounds.filter((r) => r.user_id === "grinder").at(-1).points, 0);
});

test("starting too many rounds in 24 hours is refused with code daily_limit", async () => {
  for (let i = 0; i < MAX_ROUNDS_PER_DAY; i++) await db.createSession({ user_id: "spammer", title: "x", kind: "quick", config: {}, difficulty: "medium", multiplier: 1, time_limit: 20, questions: [] });
  const r = await call("POST", "/sessions", { kind: "quick" }, "spammer");
  assert.equal(r.status, 429);
  assert.equal((await r.json()).code, "daily_limit");
  assert.equal((await call("POST", "/sessions", { kind: "quick" }, "someone-else")).status, 201); // only that player is limited
});

test("a round left alone for over 6 hours expires, but a finished round can still be read back", async () => {
  const s = await (await call("POST", "/sessions", { kind: "quick" }, "sleepy")).json();
  sessions.get(s.id).started_at = new Date(Date.now() - 7 * 3_600_000).toISOString();
  const q = s.questions[0];
  const stale = await call("POST", `/sessions/${s.id}/answers`, { questionId: q.id, picked: 0, timeLeft: 5 }, "sleepy");
  assert.equal(stale.status, 410);
  assert.equal((await call("POST", `/sessions/${s.id}/complete`, {}, "sleepy")).status, 410);

  const done = await play("sleepy", 2);
  sessions.get(done.s.id).started_at = new Date(Date.now() - 20 * 3_600_000).toISOString();
  const again = await call("POST", `/sessions/${done.s.id}/complete`, {}, "sleepy");
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), done.body);
});

/* ------------------------------------------------- results and ranks */
test("complete returns the rank change, new bests and total, saved with the result (same answer twice)", async () => {
  const first = await play("ann", 3); // 100 + 120 + 140 = 360
  const b = first.body;
  assert.equal(b.points, 360);
  assert.deepEqual([b.totalPoints, b.capped, b.newBest, b.newStreakBest], [360, false, false, true]);
  assert.ok(b.rankBefore >= 1 && b.rankAfter >= 1);
  const second = await play("ann", 5);
  assert.equal(second.body.newBest, true); // beat her own best of 360
  assert.equal(second.body.totalPoints, 360 + second.body.points);
  const repeat = await call("POST", `/sessions/${second.s.id}/complete`, { day: dayOf(0) }, "ann");
  assert.deepEqual(await repeat.json(), second.body);
  assert.equal(profiles.get("ann").points, 360 + second.body.points); // never paid twice
});

test("climbing the board: rankBefore and rankAfter reflect passing another player", async () => {
  await db.ensureProfile("rival", "Rival");
  const r = await play("rival", 5);
  const low = await play("newcomer", 1);
  assert.ok(low.body.rankAfter > r.body.rankAfter);
  const up = await play("newcomer", 5);
  assert.ok(up.body.rankAfter <= up.body.rankBefore);
});

/* -------------------------------------------------------- leaderboard */
test("GET /leaderboard needs a login", async () => {
  assert.equal((await call("GET", "/leaderboard", undefined, null)).status, 401);
  assert.equal((await call("GET", "/notifications", undefined, null)).status, 401);
});

test("the leaderboard has the shape the screens read, sorted, with you flagged", async () => {
  await db.ensureProfile("zed", "Zed Zimmer");
  await play("zed", 4);
  const r = await call("GET", "/leaderboard?period=week&scope=everyone", undefined, "zed");
  assert.equal(r.status, 200);
  const b = await r.json();
  assert.deepEqual(b.period, { id: "week", label: "This week", reset: b.period.reset });
  assert.match(b.period.reset, /^Resets in \d days?$/);
  assert.equal(b.scope, "everyone");
  const scoresDesc = b.rows.map((x) => x.score);
  assert.deepEqual(scoresDesc, [...scoresDesc].sort((a, c) => c - a));
  assert.equal(b.rows.filter((x) => x.isMe).length, 1);
  assert.equal(b.me.id, "zed");
  assert.equal(b.me.name, "Zed Zimmer");
  assert.equal(b.me.initials, "ZZ");
  for (const key of ["id", "name", "initials", "color", "level", "streak", "quizzes", "score", "rank", "move", "isMe"]) assert.ok(key in b.me, `row has ${key}`);
  assert.match(b.me.color, /^#[0-9a-f]{6}$/);
  assert.ok(b.me.level >= 1);
  assert.equal(JSON.stringify(b).includes("email"), false, "no emails on the board");
});

test("players tied on points share a rank, and next/behind are the neighbours", async () => {
  const board = async (as) => (await call("GET", "/leaderboard?period=all", undefined, as)).json();
  await play("tie-a", 2);
  await play("tie-b", 2);
  const a = await board("tie-a");
  const b = await board("tie-b");
  assert.equal(a.me.score, b.me.score);
  assert.equal(a.me.rank, b.me.rank);
  assert.ok(a.next === null || a.next.score > a.me.score);
  assert.ok(a.behind === null || a.behind.score < a.me.score);
});

test("a player with no points yet still gets a valid board with themselves in it", async () => {
  const b = await (await call("GET", "/leaderboard?period=week", undefined, "fresh-face")).json();
  assert.equal(b.me.score, 0);
  assert.ok(b.rows.some((r) => r.isMe));
  assert.equal(b.me.move, 0);
});

test("the friends board is you plus your friends; an unknown period or scope falls back safely", async () => {
  friends.push({ user_id: "zed", friend_id: "ann" });
  const b = await (await call("GET", "/leaderboard?period=week&scope=friends", undefined, "zed")).json();
  assert.deepEqual(b.rows.map((r) => r.id).sort(), ["ann", "zed"]);
  assert.equal(b.scope, "friends");
  const odd = await (await call("GET", "/leaderboard?period=forever&scope=everybody", undefined, "zed")).json();
  assert.deepEqual([odd.period.id, odd.scope], ["week", "everyone"]);
});

test("the board is cached for a moment (one database call for a burst) and refreshed after you play", async () => {
  calls.boards.length = 0;
  const get = () => call("GET", "/leaderboard?period=month&scope=everyone", undefined, "cache-kid");
  await Promise.all([get(), get(), get()]); // Home + bell + Leaderboard page at the same instant
  await get();
  assert.equal(calls.boards.filter((c) => c.userId === "cache-kid").length, 1);
  await play("cache-kid", 3);
  const after = await (await get()).json();
  assert.equal(after.me.score > 0, true, "a finished round clears the cache, so the new points show at once");
  assert.equal(calls.boards.filter((c) => c.userId === "cache-kid").length, 2);
});

test("a failed board lookup is not cached", async () => {
  let fail = true;
  const real = db.getBoard;
  db.getBoard = async (a) => { if (fail) throw new Error("db down"); return real(a); };
  const orig = console.error; console.error = () => {};
  const bad = await call("GET", "/leaderboard?period=all", undefined, "flaky");
  console.error = orig;
  assert.equal(bad.status, 500);
  fail = false;
  assert.equal((await call("GET", "/leaderboard?period=all", undefined, "flaky")).status, 200);
  db.getBoard = real;
});

/* ------------------------------------------------------ notifications */
test("notifications use your real rank and have no made-up invitation", async () => {
  await play("noti", 5);
  const list = await (await call("GET", "/notifications?streak=4", undefined, "noti")).json();
  assert.deepEqual(list.map((n) => n.id), ["rank", "streak"]);
  assert.match(list[0].text, /^You're #\d+ on this week's leaderboard\.$/);
  assert.equal(list[1].title, "4 day streak!");
  for (const key of ["emoji", "type", "color", "title", "text", "time", "href"]) assert.ok(key in list[0]);
  const none = await (await call("GET", "/notifications?streak=-5", undefined, "nobody-yet")).json();
  assert.equal(none[0].text, "See where you stand this week.");
  assert.equal(none[1].title, "Start a streak today");
});

/* ----------------------------------------------------- reset progress */
test("resetting progress also clears leaderboard points, but not the daily point limit", async () => {
  await play("quitter", 3);
  assert.ok(scores.some((s) => s.user_id === "quitter"));
  const used = profiles.get("quitter").points_today;
  await call("POST", "/me/reset", {}, "quitter");
  assert.equal(scores.some((s) => s.user_id === "quitter"), false);
  assert.equal(profiles.get("quitter").points, 0);
  assert.equal(profiles.get("quitter").points_today, used);
});

/* ------------------------------------------------------------- helpers */
test("week and month keys follow ISO weeks (UTC), and reset text counts days", () => {
  assert.equal(weekKey(new Date("2020-12-31T10:00:00Z")), "2020-W53");
  assert.equal(weekKey(new Date("2021-01-03T23:59:00Z")), "2020-W53");
  assert.equal(weekKey(new Date("2021-01-04T00:00:00Z")), "2021-W01");
  assert.equal(weekKey(new Date("2026-12-06T08:00:00Z")), "2026-W49");
  assert.equal(monthKey(new Date("2026-12-06T08:00:00Z")), "2026-12");
  const sunday = periodInfo("week", new Date("2026-12-06T08:00:00Z")); // a Sunday: Monday is 1 day away
  assert.equal(sunday.reset, "Resets in 1 day");
  assert.equal(sunday.prevKey, "2026-W48");
  assert.equal(periodInfo("week", new Date("2026-12-07T08:00:00Z")).reset, "Resets in 7 days");
  const dec = periodInfo("month", new Date("2026-12-06T08:00:00Z"));
  assert.deepEqual([dec.key, dec.prevKey, dec.reset], ["2026-12", "2026-11", "Resets in 26 days"]);
  assert.deepEqual([periodInfo("month", new Date("2026-01-15T00:00:00Z")).prevKey], ["2025-12"]);
  assert.deepEqual([periodInfo("all").key, periodInfo("all").prevKey, periodInfo("all").reset], ["all", null, "Lifetime ranking"]);
});

test("the TTL cache expires entries, forgets the oldest at its limit, and clears by prefix", async () => {
  const c = createTtlCache(30, 2);
  c.set("a:1", 1); c.set("a:2", 2); c.set("b:1", 3);
  assert.equal(c.get("a:1"), undefined, "oldest was dropped at the limit");
  assert.equal(c.get("b:1"), 3);
  c.clearWhere("b:");
  assert.equal(c.get("b:1"), undefined);
  c.set("x", 9);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(c.get("x"), undefined);
});
