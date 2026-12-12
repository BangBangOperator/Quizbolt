// The login session ({ access_token, refresh_token, expires_at }) kept in this browser.
// Only http.js reads it to sign requests; AppContext uses hasSession() to know if anyone is signed in.
const KEY = "quiz-auth";

export function getSession() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s?.access_token && s?.refresh_token ? s : null;
  } catch {
    return null;
  }
}
export const hasSession = () => getSession() !== null;

export function saveSession(session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* storage blocked: the login only lasts until reload */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
