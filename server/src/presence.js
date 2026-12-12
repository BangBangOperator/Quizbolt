// "Last seen", for the online dot in the friends list. A player is written at most once every 2 minutes,
// so being online costs a handful of tiny writes per hour, not one per request.
export function createPresence(db) {
  const touched = new Map();
  return function touch(userId) {
    const now = Date.now();
    if (now - (touched.get(userId) ?? 0) < 120_000) return;
    if (touched.size > 5000) touched.clear();
    touched.set(userId, now);
    db.touchProfile(userId).catch(() => {});
  };
}
