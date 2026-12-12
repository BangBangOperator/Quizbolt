import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createFakeDb, startServer } from "./fakeDb.js";

const fake = createFakeDb();
const { server, call } = await startServer(fake.db);
after(() => server.close());
const json = async (p) => (await p).json();

test("a match needs two players, only the host starts it, and both get the same question", async () => {
  const { code } = await json(call("POST", "/rooms", { kind: "quick" }, "host"));
  const start = (who) => call("POST", `/rooms/${code}/start`, {}, who);
  assert.equal((await start("host")).status, 409); // alone
  await call("POST", `/rooms/${code}/join`, {}, "guest");
  await call("GET", `/rooms/${code}`, undefined, "guest"); // guest is in the lobby
  assert.equal((await start("guest")).status, 403);
  assert.equal((await start("host")).status, 201);
  await new Promise((r) => setTimeout(r, 3100)); // countdown
  const get = async (who) => (await json(call("GET", `/rooms/${code}`, undefined, who))).match;
  const [a, b] = [await get("host"), await get("guest")];
  assert.equal(a.question.id, b.question.id);
  assert.notEqual(a.sessionId, b.sessionId);
  await call("POST", `/sessions/${a.sessionId}/answers`, { questionId: a.question.id, picked: 0, timeLeft: 5 }, "host");
  assert.deepEqual((await get("guest")).players.map((p) => p.answered), [true, false]);
  await call("POST", `/sessions/${b.sessionId}/answers`, { questionId: b.question.id, picked: 0, timeLeft: 5 }, "guest");
  assert.equal((await get("host")).phase, "reveal");
});
