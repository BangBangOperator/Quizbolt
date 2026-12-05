// Transport for the mock backend. Every API call goes through request(), which adds latency and
// can simulate failures. When the real backend exists, replace the body of request() (or each
// function in api/index.js) with fetch() calls; the rest of the app does not change.
//
// Test loading/error states from the browser console:
//   localStorage.setItem("quiz-sim", "slow")   // 2s delay on every call
//   localStorage.setItem("quiz-sim", "fail")   // every call fails with a network error
//   localStorage.removeItem("quiz-sim")        // back to normal

export class ApiError extends Error {
  constructor(message, { code = "unknown", status } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function simMode() {
  try {
    return localStorage.getItem("quiz-sim");
  } catch {
    return null;
  }
}

export async function request(handler, { latency = 250 } = {}) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new ApiError("You appear to be offline.", { code: "offline" });
  }
  const sim = simMode();
  await delay(sim === "slow" ? 2000 : latency + Math.random() * 150);
  if (sim === "fail") throw new ApiError("Couldn't reach the server.", { code: "network", status: 503 });
  const result = await handler();
  // a JSON round-trip, like a real response: callers can never mutate the mock "database"
  return result === undefined ? undefined : JSON.parse(JSON.stringify(result));
}
