import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, startServer } from "./fakeDb.js";

const { db, sessions, profiles, rounds } = createFakeDb();
let server, call;
before(async () => ({ server, call } = await startServer(db)));
after(() => server.close());

const start = async (config, as) => (await call("POST", "/sessions", config, as)).json();
// the test may peek at the answer key (the browser can't)
const keyOf = (session, qid) => sessions.get(session.id).questions.find((q) => q.id === qid).answer;

test("GET /categories lists topics with their question counts", async () => {
  const r = await call("GET", "/categories");
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.deepEqual(body.map((c) => [c.slug, c.name, c.count]), [["science", "Science", 12], ["math", "Math", 12]]);
});

test("a topic round is 10 questions and never leaks answers or explanations", async () => {
  const r = await call("POST", "/sessions", { kind: "category", category: "Science", difficulty: "medium", questionTime: 20 });
  assert.equal(r.status, 201);
  const s = await r.json();
  assert.equal(s.title, "Science quiz");
  assert.equal(s.timeLimit, 20);
  assert.equal(s.questions.length, 10);
  assert.ok(s.questions.every((q) => q.options.length === 4 && q.category === "Science"));
  const text = JSON.stringify(s);
  assert.ok(!text.includes('"answer"') && !text.includes('"why"') && !text.includes("because"), "answer key must stay on the server");
});

test("quick play mixes topics; easy has 3 options and more time; hard is faster; bad difficulty falls back to medium", async () => {
  const quick = await start({ kind: "quick", difficulty: "easy", questionTime: 20 });
  assert.equal(quick.questions.length, 10);
  assert.ok(quick.questions.every((q) => q.options.length === 3));
  assert.equal(quick.timeLimit, 30);
  assert.equal((await start({ kind: "quick", difficulty: "hard", questionTime: 20 })).timeLimit, 12);
  const odd = await start({ kind: "quick", difficulty: "toString" });
  assert.equal(odd.difficulty, "medium");
});

test("easy mode always keeps the right answer", async () => {
  const s = await start({ kind: "category", category: "Math", difficulty: "easy" });
  for (const q of s.questions) {
    const key = keyOf(s, q.id);
    assert.match(q.options[key], /^right /);
  }
});

test("retry replays only the given questions; unknown ids and unknown topics are 404; junk is 400", async () => {
  const s = await start({ kind: "retry", ids: ["math-1", "math-2", "math-2", "nope"] });
  assert.deepEqual(s.questions.map((q) => q.id).sort(), ["math-1", "math-2"]);
  assert.equal((await call("POST", "/sessions", { kind: "retry", ids: ["nope"] })).status, 404);
  const missing = await call("POST", "/sessions", { kind: "category", category: "Nope" });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "not_found");
  const bad = await call("POST", "/sessions", { kind: "banana" });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, "validation");
});

test("grading: streak bonus 0, 20, then a wrong answer resets; the same answer twice is graded once", async () => {
  const s = await start({ kind: "category", category: "Science", difficulty: "medium", questionTime: 20 });
  const [a, b, c] = s.questions;
  const answer = async (q, picked, timeLeft = 0) => (await call("POST", `/sessions/${s.id}/answers`, { questionId: q.id, picked, timeLeft })).json();

  const g1 = await answer(a, keyOf(s, a.id));
  assert.deepEqual([g1.correct, g1.streak, g1.streakBonus, g1.earned], [true, 1, 0, 100]);
  assert.equal(g1.correctIndex, keyOf(s, a.id));
  assert.match(g1.explanation, /^because/);

  const g2 = await answer(b, keyOf(s, b.id), 20); // full clock left = +100 speed bonus
  assert.deepEqual([g2.streak, g2.streakBonus, g2.earned], [2, 20, 220]);

  const repeat = await answer(a, (keyOf(s, a.id) + 1) % 4); // trying to change an answer after the fact
  assert.deepEqual(repeat, g1);

  const wrong = await answer(c, (keyOf(s, c.id) + 1) % 4);
  assert.deepEqual([wrong.correct, wrong.streak, wrong.earned], [false, 0, 0]);
  assert.equal(sessions.get(s.id).best_streak, 2);
});

test("a time-out (-1) is wrong; timeLeft cannot exceed the clock; bad picks and unknown questions are rejected", async () => {
  const s = await start({ kind: "category", category: "Science", questionTime: 20 });
  const post = (body) => call("POST", `/sessions/${s.id}/answers`, body);
  const timedOut = await (await post({ questionId: s.questions[0].id, picked: -1, timeLeft: 0 })).json();
  assert.deepEqual([timedOut.correct, timedOut.earned], [false, 0]);

  const q = s.questions[1];
  const cheat = await (await post({ questionId: q.id, picked: keyOf(s, q.id), timeLeft: 9999 })).json();
  assert.equal(cheat.earned, 200); // 100 + at most the full 100 speed bonus

  assert.equal((await post({ questionId: s.questions[2].id, picked: 4 })).status, 400);
  assert.equal((await post({ questionId: "nope", picked: 0 })).status, 404);
  assert.equal((await post({ picked: 0 })).status, 400);
});

test("unknown or malformed session ids say session_expired (410)", async () => {
  for (const id of [crypto.randomUUID(), "not-a-uuid"]) {
    const r = await call("POST", `/sessions/${id}/answers`, { questionId: "science-0", picked: 0 });
    assert.equal(r.status, 410);
    assert.equal((await r.json()).code, "session_expired");
    assert.equal((await call("POST", `/sessions/${id}/complete`)).status, 410);
  }
});

test("complete totals the round, reviews every question, and is safe to call twice", async () => {
  const s = await start({ kind: "category", category: "Math", difficulty: "medium", questionTime: 20 });
  const answered = s.questions.slice(0, 3);
  await call("POST", `/sessions/${s.id}/answers`, { questionId: answered[0].id, picked: keyOf(s, answered[0].id), timeLeft: 0 });
  await call("POST", `/sessions/${s.id}/answers`, { questionId: answered[1].id, picked: (keyOf(s, answered[1].id) + 1) % 4, timeLeft: 0 });

  const r1 = await (await call("POST", `/sessions/${s.id}/complete`)).json();
  assert.equal(r1.total, 10);
  assert.equal(r1.correct, 1);
  assert.equal(r1.points, 100);
  assert.equal(r1.review.length, 10);
  assert.equal(r1.review.filter((x) => x.picked === -1).length, 8); // never answered
  assert.deepEqual(r1.review[1].correct, false);
  assert.ok(r1.review.every((x) => x.explanation.startsWith("because") && typeof x.correctIndex === "number"));

  assert.deepEqual(await (await call("POST", `/sessions/${s.id}/complete`)).json(), r1);

  const late = await call("POST", `/sessions/${s.id}/answers`, { questionId: answered[2].id, picked: 0, timeLeft: 5 });
  assert.equal(late.status, 409);
});

test("search needs 2+ letters and returns text only", async () => {
  assert.deepEqual(await (await call("GET", "/questions/search?term=a")).json(), []);
  const hits = await (await call("GET", "/questions/search?term=math%20question%201")).json();
  assert.ok(hits.length > 0 && hits.length <= 8);
  assert.deepEqual(Object.keys(hits[0]).sort(), ["category", "id", "q"]);
});

/* ------------------------------------------------ sign-in and saving progress */
test("guests cannot play: starting, answering and completing all need a login (401)", async () => {
  for (const [path, body] of [["/sessions", { kind: "quick" }], [`/sessions/${crypto.randomUUID()}/answers`, { questionId: "x", picked: 0 }], [`/sessions/${crypto.randomUUID()}/complete`, {}]]) {
    const r = await call("POST", path, body, null);
    assert.equal(r.status, 401);
    assert.equal((await r.json()).code, "unauthorized");
  }
  assert.equal((await call("GET", "/categories", undefined, null)).status, 200); // browsing is still open
});

test("a session belongs to the player who started it", async () => {
  const s = await start({ kind: "category", category: "Math" }, "alice");
  const r = await call("POST", `/sessions/${s.id}/answers`, { questionId: s.questions[0].id, picked: 0 }, "mallory");
  assert.equal(r.status, 410);
  assert.equal((await call("POST", `/sessions/${s.id}/complete`, {}, "mallory")).status, 410);
});

const dayOf = (n = 0) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); // today (UTC) +/- n days

test("finishing a round saves it once: history row + points, streak day, best score; calling complete again changes nothing", async () => {
  const s = await start({ kind: "category", category: "Science", difficulty: "medium", questionTime: 20 }, "bob");
  for (const q of s.questions.slice(0, 2)) await call("POST", `/sessions/${s.id}/answers`, { questionId: q.id, picked: keyOf(s, q.id), timeLeft: 0 }, "bob");

  const done = await (await call("POST", `/sessions/${s.id}/complete`, { day: dayOf(0) }, "bob")).json();
  assert.equal(done.points, 100 + 120); // 100, then 100 + 20 streak bonus
  await call("POST", `/sessions/${s.id}/complete`, { day: dayOf(0) }, "bob");

  const mine = rounds.filter((r) => r.user_id === "bob");
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0].day, mine[0].title, mine[0].correct, mine[0].total, mine[0].best_streak], [dayOf(0), "Science quiz", 2, 10, 2]);
  assert.deepEqual(mine[0].config, { kind: "category", category: "Science" });
  assert.deepEqual(mine[0].cats, { Science: [2, 10] });
  const p = profiles.get("bob");
  assert.deepEqual([p.points, p.best_points, p.best_streak, p.quizzes_today, p.quizzes_day], [220, 220, 2, 1, dayOf(0)]);

  // a second round the same day adds up; a new day restarts the daily count
  const s2 = await start({ kind: "category", category: "Science" }, "bob");
  await call("POST", `/sessions/${s2.id}/complete`, { day: dayOf(0) }, "bob");
  assert.equal(profiles.get("bob").quizzes_today, 2);
  const s3 = await start({ kind: "quick" }, "bob");
  await call("POST", `/sessions/${s3.id}/complete`, { day: dayOf(1) }, "bob");
  assert.deepEqual([profiles.get("bob").quizzes_today, profiles.get("bob").points], [1, 220]);
});
