import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createApp } from "../src/app.js";
import { createAuth } from "../src/auth.js";
import { loadConfig } from "../src/config.js";
import { AppError, errorHandler } from "../src/errors.js";
import { scoreAnswer, DIFFICULTIES } from "../../src/shared/scoring.js";

const listen = (app) => new Promise((res) => { const s = app.listen(0, () => res(s)); });
const base = (s) => `http://127.0.0.1:${s.address().port}`;

let jwksServer, issuerBase, privateKey, otherKey, config, api, authApi, db;
const SECRET = "test-shared-secret-test-shared-secret";

before(async () => {
  // a pretend Supabase that publishes one public key
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey; // a different key = a forged token
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "ES256", use: "sig" };
  jwksServer = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise((r) => jwksServer.listen(0, r));
  issuerBase = `http://127.0.0.1:${jwksServer.address().port}`;

  config = loadConfig({ NODE_ENV: "test", SUPABASE_URL: issuerBase, SUPABASE_SERVICE_ROLE_KEY: "x".repeat(20), SUPABASE_JWT_SECRET: SECRET, FRONTEND_ORIGIN: "http://localhost:5173, https://quiz.example.com/" });
  db = { ping: async () => true };
  api = await listen(createApp({ db, config }));

  // a tiny app that only exercises the auth middleware
  const auth = createAuth(config);
  const a = express();
  a.get("/optional", auth.optionalAuth, (req, res) => res.json({ user: req.user }));
  a.get("/required", auth.requireAuth, (req, res) => res.json({ user: req.user }));
  a.use(errorHandler);
  authApi = await listen(a);
});

after(() => { api.close(); authApi.close(); jwksServer.close(); });

const token = (key = privateKey, { aud = "authenticated", exp = "1h", alg = "ES256", secret } = {}) =>
  new SignJWT({ email: "a@b.com" }).setProtectedHeader({ alg, kid: "k1" }).setSubject("user-123").setIssuer(`${issuerBase}/auth/v1`).setAudience(aud).setExpirationTime(exp).sign(secret ?? key);
const get = (srv, path, headers = {}) => fetch(base(srv) + path, { headers });

/* ---------------------------------------------------------------- app */
test("GET /health is ok when the database answers", async () => {
  const r = await get(api, "/health");
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.ok, true);
  assert.equal(body.db, true);
});

test("GET /health is 503 when the database is down", async () => {
  const down = await listen(createApp({ db: { ping: async () => { throw new Error("boom"); } }, config }));
  const r = await get(down, "/health");
  down.close();
  assert.equal(r.status, 503);
  assert.equal((await r.json()).ok, false);
});

test("unknown route returns { message, code: not_found }", async () => {
  const r = await get(api, "/nope");
  assert.equal(r.status, 404);
  assert.equal((await r.json()).code, "not_found");
});

test("broken JSON returns code validation, not a crash", async () => {
  const r = await fetch(base(api) + "/health", { method: "POST", headers: { "content-type": "application/json" }, body: "{oops" });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).code, "validation");
});

test("CORS: your frontend is allowed (even with a trailing slash in .env), strangers are not", async () => {
  const ok = await get(api, "/health", { Origin: "http://localhost:5173" });
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");
  const ok2 = await get(api, "/health", { Origin: "https://quiz.example.com" });
  assert.equal(ok2.headers.get("access-control-allow-origin"), "https://quiz.example.com");
  const bad = await get(api, "/health", { Origin: "https://evil.example" });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});

test("security headers are on and the server does not advertise Express", async () => {
  const r = await get(api, "/health");
  assert.ok(r.headers.get("x-content-type-options"));
  assert.equal(r.headers.get("x-powered-by"), null);
});

test("errors thrown by routes use the { message, code } shape", async () => {
  const a = express();
  a.get("/boom", () => { throw new AppError("Nope.", { code: "email_taken", status: 409 }); });
  a.get("/crash", async () => { throw new Error("secret internals"); });
  a.use(errorHandler);
  const s = await listen(a);
  const e1 = await get(s, "/boom");
  assert.equal(e1.status, 409);
  assert.deepEqual(await e1.json(), { message: "Nope.", code: "email_taken" });
  const origError = console.error; console.error = () => {};
  const e2 = await get(s, "/crash");
  console.error = origError; s.close();
  assert.equal(e2.status, 500);
  const body = await e2.json();
  assert.equal(body.code, "server_error");
  assert.ok(!JSON.stringify(body).includes("secret internals"), "internal error text must not leak");
});

/* --------------------------------------------------------------- auth */
test("guest (no token): optional passes with user null, required says 401 unauthorized", async () => {
  assert.deepEqual(await (await get(authApi, "/optional")).json(), { user: null });
  const r = await get(authApi, "/required");
  assert.equal(r.status, 401);
  assert.equal((await r.json()).code, "unauthorized");
});

test("a valid Supabase token gives the user id and email", async () => {
  const t = await token();
  const r = await get(authApi, "/required", { Authorization: `Bearer ${t}` });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { user: { id: "user-123", email: "a@b.com" } });
});

test("expired, forged, wrong-audience and garbage tokens are all 401 invalid_token (never treated as guest)", async () => {
  const bad = [
    await token(privateKey, { exp: "-1m" }),
    await token(otherKey),
    await token(privateKey, { aud: "something-else" }),
    "not-a-token",
  ];
  for (const t of bad) {
    const r = await get(authApi, "/optional", { Authorization: `Bearer ${t}` });
    assert.equal(r.status, 401);
    assert.equal((await r.json()).code, "invalid_token");
  }
  const malformed = await get(authApi, "/optional", { Authorization: "Token abc" });
  assert.equal(malformed.status, 401);
});

test("old-style HS256 tokens work when SUPABASE_JWT_SECRET is set", async () => {
  const t = await token(null, { alg: "HS256", secret: new TextEncoder().encode(SECRET) });
  const r = await get(authApi, "/required", { Authorization: `Bearer ${t}` });
  assert.equal(r.status, 200);
  const wrong = await token(null, { alg: "HS256", secret: new TextEncoder().encode("a-different-secret-a-different-secret") });
  assert.equal((await get(authApi, "/required", { Authorization: `Bearer ${wrong}` })).status, 401);
});

/* ------------------------------------------------------------- config */
test("bad configuration fails with a readable message", () => {
  assert.throws(() => loadConfig({ SUPABASE_URL: "nonsense" }), /SUPABASE_URL/);
  assert.throws(() => loadConfig({ SUPABASE_URL: "https://a.supabase.co" }), /SUPABASE_SERVICE_ROLE_KEY/);
  const ok = loadConfig({ SUPABASE_URL: "https://a.supabase.co/", SUPABASE_SERVICE_ROLE_KEY: "y".repeat(20) });
  assert.equal(ok.SUPABASE_URL, "https://a.supabase.co");
  assert.deepEqual(ok.origins, ["http://localhost:5173"]);
  assert.equal(ok.PORT, 3001);
});

/* ------------------------------------------------------ shared scoring */
test("shared scoring loads in plain Node and pays the streak bonus 0, 20, 40, then resets", () => {
  let streak = 0;
  const bonus = [];
  for (const correct of [true, true, true, false, true]) {
    const r = scoreAnswer({ correct, streakBefore: streak, left: 0, questionTime: 20, mul: 1 });
    streak = r.streak;
    bonus.push(r.streakBonus);
  }
  assert.deepEqual(bonus, [0, 20, 40, 0, 0]);
  const hard = scoreAnswer({ correct: true, streakBefore: 0, left: 10, questionTime: 20, mul: DIFFICULTIES.hard.mul });
  assert.equal(hard.earned, Math.round((100 + 50) * 1.5));
});
