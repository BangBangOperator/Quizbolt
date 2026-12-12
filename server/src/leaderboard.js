// Part 6: the leaderboard and the notification bell, built from real scores.
//   GET /leaderboard?period=week|month|all&scope=everyone|friends   -> { rows, me, next, behind, period, scope }
//   GET /notifications?streak=N                                     -> [{ id, emoji, type, color, title, text, time, href }]
// The shape matches what the Leaderboard, Home and bell components already read from the mock.
// Scores come from the `scores` table and are written only by finish_round(): the browser can't send its own.
import { Router } from "express";
import { limit } from "./limits.js";
import { periodInfo } from "./periods.js";
import { levelFor } from "../../src/utils/achievements.js";
import { person } from "./people.js";


function shape(raw, userId, info, scope) {
  // players with the same score share a rank; rows arrive sorted, so the first row with this score gives it
  const rankOf = (score) => 1 + raw.rows.findIndex((r) => r.score === score);
  const rows = raw.rows.map((r) => ({
    ...person(r),
    level: levelFor(r.total ?? 0),
    streak: r.streak ?? 0,
    quizzes: r.quizzes ?? 0,
    score: r.score,
    rank: r.id === userId ? raw.me.rank : rankOf(r.score),
    move: r.id === userId ? raw.move : 0, // only your own movement is tracked (it would cost a query per row)
    isMe: r.id === userId,
  }));
  let me = rows.find((r) => r.isMe);
  if (!me) {
    // you are not in the top 50 (or have no points yet): you still get a row, so the screens always have you
    me = { ...person(raw.me), level: levelFor(raw.me.total ?? 0), streak: raw.me.streak ?? 0, quizzes: raw.me.quizzes ?? 0, score: raw.me.score, rank: raw.me.rank, move: raw.move, isMe: true };
    rows.push(me);
  }
  const near = (p) => (p ? { ...person(p), score: p.score } : null);
  return { rows, me, next: near(raw.next), behind: near(raw.behind), period: { id: info.id, label: info.label, reset: info.reset }, scope };
}

export function createLeaderboardRouter({ db, auth, boards, rooms }) {
  const router = Router();

  // Cached for 20 seconds per player. The promise itself is cached, so Home, the bell and the Leaderboard
  // page asking at the same moment make ONE database call between them.
  function getBoard(userId, period, scope) {
    const cacheKey = `${userId}:${period}:${scope}`;
    const cached = boards.get(cacheKey);
    if (cached) return cached;
    const info = periodInfo(period);
    const pending = db.getBoard({ userId, period, key: info.key, prevKey: info.prevKey, scope }).then((raw) => shape(raw, userId, info, scope));
    boards.set(cacheKey, pending);
    pending.catch(() => boards.clearWhere(cacheKey)); // never keep a failure
    return pending;
  }

  router.get("/leaderboard", limit(60), auth.requireAuth, async (req, res) => {
    const period = ["week", "month", "all"].includes(req.query.period) ? req.query.period : "week";
    const scope = req.query.scope === "friends" ? "friends" : "everyone";
    res.json(await getBoard(req.user.id, period, scope));
  });

  router.get("/notifications", limit(60), auth.requireAuth, async (req, res) => {
    const streak = Math.min(Math.max(parseInt(req.query.streak, 10) || 0, 0), 9999); // only used for the wording of one message
    const { me } = await getBoard(req.user.id, "week", "everyone");
    const rank = me.score > 0 ? me.rank : null;
    const move = me.move;
    const rankTitle = move > 0 ? `You moved up ${move} ${move === 1 ? "rank" : "ranks"}` : move < 0 ? `You slipped ${-move} ${move === -1 ? "rank" : "ranks"}` : "Your weekly rank";
    const items = [
      { id: "rank", emoji: "🏆", type: "notifRank", color: "yellow", title: rankTitle, text: rank ? `You're #${rank} on this week's leaderboard.` : "See where you stand this week.", time: "This week", href: "/leaderboard" },
      { id: "streak", emoji: "🔥", type: "notifStreak", color: "peach", title: streak > 0 ? `${streak} day streak!` : "Start a streak today", text: "Play one quiz today to keep it going.", time: "Today", href: "/quiz" },
    ];
    // rooms a friend invited you to (and you have not joined yet)
    for (const inv of rooms?.invitesFor(req.user.id) ?? []) {
      items.push({ id: `invite-${inv.code}`, emoji: "👋", type: "notifInvites", color: "pink", title: `${inv.host} invited you`, text: "Join their room and play together.", time: "Just now", href: `/friends/${inv.code}` });
    }
    res.json(items);
  });

  return router;
}
