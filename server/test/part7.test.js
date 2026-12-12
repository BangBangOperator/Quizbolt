// Part 5/6/7 additions: answer-speed guard, server-side achievements, friends, rooms, invites, room storage.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, startServer } from "./fakeDb.js";
import { createRoomStore } from "../src/rooms.js";

const fake = createFakeDb();
const { server, call } = await startServer(fake.db);
const slow = await startServer(fake.db, { MIN_ANSWER_MS: 500 }); // the real guard
after(() => { server.close(); slow.server.close(); });

const json = async (p) => (await p).json();
const keyOf = (sid, qid) => fake.sessions.get(sid).questions.find((q) => q.id === qid).answer;

// plays one Science round, every answer right, and returns the finish response
async function playRound(as) {
  const s = await json(call("POST", "/sessions", { kind: "category", category: "Science" }, as));
  for (const q of s.questions) await call("POST", `/sessions/${s.id}/answers`, { questionId: q.id, picked: keyOf(s.id, q.id), timeLeft: 10 }, as);
  return json(call("POST", `/sessions/${s.id}/complete`, {}, as));
}

test("answers faster than the guard are refused with 429 too_fast; a repeat of a graded answer is not", async () => {
  const s = await json(slow.call("POST", "/sessions", { kind: "quick" }, "speedy"));
  const [q1, q2] = s.questions;
  const fast = await slow.call("POST", `/sessions/${s.id}/answers`, { questionId: q1.id, picked: keyOf(s.id, q1.id), timeLeft: 10 }, "speedy");
  assert.deepEqual([fast.status, (await fast.json()).code], [429, "too_fast"]);
  await new Promise((r) => setTimeout(r, 600));
  const ok = await slow.call("POST", `/sessions/${s.id}/answers`, { questionId: q1.id, picked: keyOf(s.id, q1.id), timeLeft: 10 }, "speedy");
  assert.equal(ok.status, 200);
  const next = await slow.call("POST", `/sessions/${s.id}/answers`, { questionId: q2.id, picked: 0, timeLeft: 10 }, "speedy"); // straight after the last one
  assert.equal(next.status, 429);
  assert.equal((await slow.call("POST", `/sessions/${s.id}/answers`, { questionId: q1.id, picked: 0, timeLeft: 10 }, "speedy")).status, 200); // a retry returns the first grade
});

test("achievements are unlocked by the server when a round is saved, once each", async () => {
  const first = await playRound("ace");
  for (const id of ["first", "perfect", "streak5", "streak8", "highroller"]) assert.ok(first.newlyUnlocked.includes(id), `${id} should unlock`);
  assert.equal((await playRound("ace")).newlyUnlocked.length, 0); // nothing is announced twice
  assert.deepEqual((await playRound("ace")).newlyUnlocked.sort(), ["marathon", "sharp"]); // three rounds in one day, and 30 questions at 100%
  const me = await json(call("GET", "/me", undefined, "ace"));
  assert.deepEqual(Object.keys(me.profile.unlocked).sort(), ["first", "highroller", "marathon", "perfect", "sharp", "streak5", "streak8"]);
});

test("GET /me returns prefs and favorites saved with PATCH /me", async () => {
  await call("GET", "/me", undefined, "prefuser");
  await call("PATCH", "/me", { prefs: { questionTime: 30 }, favorites: ["Music"] }, "prefuser");
  const me = await json(call("GET", "/me", undefined, "prefuser"));
  assert.deepEqual([me.profile.prefs, me.profile.favorites], [{ questionTime: 30 }, ["Music"]]);
});

test("rooms: create, join, see each other, become friends, invite, notification, leave", async () => {
  const bad = await call("POST", "/rooms", { kind: "category", category: "Nope" }, "host1");
  assert.equal(bad.status, 404);
  const made = await call("POST", "/rooms", { kind: "category", category: "Science", difficulty: "hard", name: "ignored" }, "host1");
  assert.equal(made.status, 201);
  const room = await made.json();
  assert.match(room.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
  assert.deepEqual([room.config, room.host, room.members.length, room.members[0].isMe], [{ kind: "category", difficulty: "hard", category: "Science" }, "host1", 1, true]);

  const joined = await json(call("POST", `/rooms/${room.code.toLowerCase()}/join`, {}, "guest1"));
  assert.deepEqual(joined.members.map((m) => [m.name, m.isMe]), [["host1", false], ["guest1", true]]);
  assert.equal((await json(call("POST", `/rooms/${room.code}/join`, {}, "guest1"))).members.length, 2); // joining twice changes nothing
  assert.deepEqual((await json(call("GET", `/rooms/${room.code}`, undefined, "host1"))).members.map((m) => m.isMe), [true, false]);

  const friendsOfHost = await json(call("GET", "/friends", undefined, "host1"));
  assert.deepEqual(friendsOfHost.map((f) => f.name), ["guest1"]);
  assert.deepEqual((await json(call("GET", "/friends", undefined, "guest1"))).map((f) => f.name), ["host1"]);
  assert.equal(typeof friendsOfHost[0].online, "boolean");

  await call("GET", "/me", undefined, "late"); // creates the profile
  await call("POST", `/rooms/${room.code}/join`, {}, "late");
  await call("POST", `/rooms/${room.code}/leave`, {}, "late"); // still friends with the host
  assert.equal((await call("POST", `/rooms/${room.code}/invite`, { friendId: "late" }, "outsider")).status, 403); // not in the room
  assert.equal((await call("POST", `/rooms/${room.code}/invite`, { friendId: "nobody" }, "host1")).status, 404); // not a friend
  assert.equal((await call("POST", `/rooms/${room.code}/invite`, { friendId: "late" }, "host1")).status, 200);
  const bell = await json(call("GET", "/notifications", undefined, "late"));
  assert.deepEqual(bell.filter((n) => n.type === "notifInvites").map((n) => [n.id, n.href, n.title]), [[`invite-${room.code}`, `/friends/${room.code}`, "host1 invited you"]]);
  await call("POST", `/rooms/${room.code}/join`, {}, "late");
  assert.equal((await json(call("GET", "/notifications", undefined, "late"))).some((n) => n.type === "notifInvites"), false); // joined: no longer pending

  await call("POST", `/rooms/${room.code}/leave`, {}, "guest1");
  assert.equal((await json(call("GET", `/rooms/${room.code}`, undefined, "host1"))).members.some((m) => m.name === "guest1"), false);
  await call("POST", `/rooms/${room.code}/leave`, {}, "host1"); // the host leaving closes the room
  assert.equal((await call("GET", `/rooms/${room.code}`, undefined, "guest1")).status, 404);
});

test("room codes: wrong format or unknown code is 404, and guests are turned away", async () => {
  for (const code of ["ZZ", "OOOOO", "QQQQQ"]) assert.equal((await call("GET", `/rooms/${code}`, undefined, "x1")).status, 404);
  assert.equal((await call("GET", "/rooms/ABCDE", undefined, null)).status, 401);
  assert.equal((await call("GET", "/friends", undefined, null)).status, 401);
});

test("the lobby is served from memory; a restarted server reads the room back from the database once", async () => {
  const db = createFakeDb();
  const host = { id: "h", name: "Hana", initials: "H", color: "#fff" };
  const first = createRoomStore(db.db);
  const room = await first.create({ hostId: "h", hostName: "Hana", config: { kind: "quick", difficulty: "medium" }, host });
  for (let i = 0; i < 5; i++) await first.get(room.code); // polling
  assert.equal(db.calls.roomLoads, 0);

  const restarted = createRoomStore(db.db); // empty memory, same database
  for (let i = 0; i < 5; i++) assert.equal((await restarted.get(room.code)).members[0].name, "Hana");
  assert.equal(db.calls.roomLoads, 1);

  for (let i = 0; i < 5; i++) assert.equal(await restarted.get("QQQQQ"), null); // a dead code is looked up once, not every 2 seconds
  assert.equal(db.calls.roomLoads, 2);

  room.expiresAt = Date.now() - 1; // an expired room is swept out of memory
  first.sweep();
  assert.equal(first.size, 0);
});
