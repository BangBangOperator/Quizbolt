// A tiny in-memory cache with an expiry, so a burst of identical requests (Home + the bell + the
// leaderboard page all load at once) costs ONE database call instead of three.
// It lives in the server's memory: a restart simply empties it, which is harmless.
export function createTtlCache(ttlMs, maxEntries = 500) {
  const map = new Map(); // key -> { at, value }
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (Date.now() - hit.at > ttlMs) {
        map.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value) {
      if (map.size >= maxEntries) map.delete(map.keys().next().value); // forget the oldest
      map.set(key, { at: Date.now(), value });
    },
    // forget everything stored for one player (their score just changed)
    clearWhere(prefix) {
      for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
    },
    get size() {
      return map.size;
    },
  };
}
