// Real transport: talks to the Express server in server/. Errors leave here as the same ApiError
// the mock throws, so every screen's loading / error / retry state keeps working unchanged.
//
// VITE_API_URL decides where the server lives:
//   not set + `npm run dev`  -> http://localhost:3001
//   set to an address        -> that server (put it in your host's environment settings for production)
//   set to nothing (empty)   -> no server: the in-browser mock is used (what the app did before)
import { ApiError } from "./client";
import { clearSession, getSession, saveSession } from "./session";

const fromEnv = import.meta.env.VITE_API_URL;
export const API_URL = (fromEnv ?? (import.meta.env.DEV ? "http://localhost:3001" : "")).replace(/\/+$/, "");

const TIMEOUT_MS = 30_000; // a sleeping free-tier server can need ~30s to wake up
const SLOW_MS = 4_000; // after this long, tell the person the server is probably waking up (see OfflineBanner)
const announceSlow = (slow) => {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("quiz-server-slow", { detail: slow }));
};

// Wake a sleeping server while the first screen is still loading.
if (API_URL && import.meta.env.MODE !== "test") fetch(`${API_URL}/health`).catch(() => {});

async function send(method, path, body, { auth = true, token } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let slowShown = false;
  const slowTimer = setTimeout(() => {
    slowShown = true;
    announceSlow(true);
  }, SLOW_MS);
  let res;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : auth && getSession() ? { Authorization: `Bearer ${getSession().access_token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw new ApiError("The server is taking too long to respond.", { code: "timeout", status: 504 });
    throw new ApiError("Couldn't reach the server.", { code: "network", status: 503 });
  } finally {
    clearTimeout(timer);
    clearTimeout(slowTimer);
    if (slowShown) announceSlow(false);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) {
    throw new ApiError(data?.message ?? "Something went wrong. Please try again.", { code: data?.code ?? "server_error", status: res.status });
  }
  return data;
}

// Access tokens last about an hour. Renew one a minute before it ends, or once after the server says it
// ended; if the renewal is refused, the person is signed out (AppContext listens for the event).
let renewing = null;
function renew() {
  renewing ??= (async () => {
    const session = getSession();
    if (!session) throw new ApiError("Please sign in again.", { code: "invalid_token", status: 401 });
    const { session: next } = await send("POST", "/auth/refresh", { refresh_token: session.refresh_token }, { auth: false });
    saveSession(next);
  })().finally(() => {
    renewing = null;
  });
  return renewing;
}
function expire() {
  clearSession();
  window.dispatchEvent(new Event("quiz-auth-expired"));
}

async function authed(method, path, body) {
  const session = getSession();
  if (session && session.expires_at * 1000 - Date.now() < 60_000) {
    try {
      await renew();
    } catch (err) {
      if (err.code === "invalid_token") expire(); // a network hiccup just tries the request anyway
    }
  }
  try {
    return await send(method, path, body);
  } catch (err) {
    if (err.code !== "invalid_token" || !getSession()) throw err;
    try {
      await renew();
    } catch {
      expire();
      throw err;
    }
    return send(method, path, body);
  }
}

async function http(method, path, body) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ApiError("You appear to be offline.", { code: "offline" });
  }
  try {
    return await authed(method, path, body);
  } catch (err) {
    // reads are safe to repeat once (a dropped connection while the server wakes up); writes are not
    if (method === "GET" && err.code === "network") return authed(method, path, body);
    throw err;
  }
}

// one request signed with a token you pass in (the password-reset link), never the stored login
export const postWithToken = (token, path, body = {}) => send("POST", path, body, { auth: false, token });
export const get = (path) => http("GET", path);
export const post = (path, body = {}) => http("POST", path, body);
export const patch = (path, body) => http("PATCH", path, body);
export const del = (path) => http("DELETE", path);
