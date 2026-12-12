import { afterEach, expect, test, vi } from "vitest";
import { get, post, postWithToken } from "./http";

afterEach(() => vi.unstubAllGlobals());
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

test("server errors become ApiError with the server's message and code", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(410, { message: "This quiz session has expired. Please start again.", code: "session_expired" })));
  await expect(post("/sessions/x/answers", {})).rejects.toMatchObject({ name: "ApiError", code: "session_expired", status: 410 });
});

test("a failed GET is retried once; a failed POST is not", async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("failed")).mockResolvedValueOnce(reply(200, [1]));
  vi.stubGlobal("fetch", fetchMock);
  expect(await get("/categories")).toEqual([1]);
  expect(fetchMock).toHaveBeenCalledTimes(2);

  const postMock = vi.fn().mockRejectedValue(new TypeError("failed"));
  vi.stubGlobal("fetch", postMock);
  await expect(post("/sessions", {})).rejects.toMatchObject({ code: "network" });
  expect(postMock).toHaveBeenCalledTimes(1);
});

test("a non-JSON error body still gives a friendly ApiError", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 502, json: async () => { throw new Error("html"); } }));
  await expect(get("/categories")).rejects.toMatchObject({ code: "server_error", status: 502 });
});

/* ------------------------------------------------------------ login session */
function fakeStorage(initial = {}) {
  const store = { ...initial };
  vi.stubGlobal("localStorage", { getItem: (k) => store[k] ?? null, setItem: (k, v) => void (store[k] = String(v)), removeItem: (k) => void delete store[k] });
  return store;
}
const session = (over = {}) => JSON.stringify({ access_token: "old-at", refresh_token: "rt", expires_at: Math.floor(Date.now() / 1000) + 3600, ...over });

test("a signed-in request carries the access token; a guest request carries none", async () => {
  fakeStorage({ "quiz-auth": session() });
  const f = vi.fn().mockResolvedValue(reply(200, {}));
  vi.stubGlobal("fetch", f);
  await get("/me");
  expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer old-at");

  fakeStorage();
  await get("/categories");
  expect(f.mock.calls[1][1].headers.Authorization).toBeUndefined();
});

test("when the server says the token ended, it is renewed once and the request is repeated", async () => {
  const store = fakeStorage({ "quiz-auth": session() });
  const f = vi.fn()
    .mockResolvedValueOnce(reply(401, { message: "expired", code: "invalid_token" }))
    .mockResolvedValueOnce(reply(200, { session: { access_token: "new-at", refresh_token: "rt2", expires_at: 9999999999 } }))
    .mockResolvedValueOnce(reply(200, { ok: true }));
  vi.stubGlobal("fetch", f);
  expect(await post("/sessions", {})).toEqual({ ok: true });
  expect(f.mock.calls[1][0]).toMatch(/\/auth\/refresh$/);
  expect(f.mock.calls[2][1].headers.Authorization).toBe("Bearer new-at");
  expect(JSON.parse(store["quiz-auth"]).refresh_token).toBe("rt2");
});

test("a token that is about to end is renewed before the request is sent", async () => {
  fakeStorage({ "quiz-auth": session({ expires_at: Math.floor(Date.now() / 1000) + 10 }) });
  const f = vi.fn()
    .mockResolvedValueOnce(reply(200, { session: { access_token: "fresh", refresh_token: "rt", expires_at: 9999999999 } }))
    .mockResolvedValueOnce(reply(200, []));
  vi.stubGlobal("fetch", f);
  await get("/me");
  expect(f.mock.calls[1][1].headers.Authorization).toBe("Bearer fresh");
});

test("if renewing is refused the login is forgotten and the app is told to sign out", async () => {
  const store = fakeStorage({ "quiz-auth": session() });
  const expired = vi.fn();
  vi.stubGlobal("window", { dispatchEvent: expired });
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(reply(401, { message: "expired", code: "invalid_token" }))
    .mockResolvedValueOnce(reply(401, { message: "gone", code: "invalid_token" })));
  await expect(get("/me")).rejects.toMatchObject({ code: "invalid_token" });
  expect(store["quiz-auth"]).toBeUndefined();
  expect(expired).toHaveBeenCalledTimes(1);
});

test("postWithToken signs the request with the given token, not the stored login", async () => {
  const fetchMock = vi.fn().mockResolvedValue(reply(200, { updated: true }));
  vi.stubGlobal("fetch", fetchMock);
  await postWithToken("reset-token", "/auth/password", { password: "newpass123" });
  expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer reset-token");
});
