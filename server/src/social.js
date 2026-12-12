// Part 7: friends and rooms.
//   GET  /friends                      -> [{ id, name, initials, color, level, online }]
//   POST /rooms                        { kind, category?, difficulty? } -> room        (name and initials come from your profile)
//   GET  /rooms/:code                  -> room                                           (polled every 2 seconds: served from memory)
//   POST /rooms/:code/start               (creator only, needs 2+ players)
//   POST /rooms/:code/join | /invite { friendId } | /leave
// room = { code, config, host, members: [{ id, name, initials, color, isMe }] }
//
// Friends are made by playing together: joining someone's room makes you and its host friends.
import { Router } from "express";
import { z } from "zod";
import { AppError } from "./errors.js";
import { limit } from "./limits.js";
import { person } from "./people.js";
import { CODE_RE, normCode } from "./rooms.js";
import { levelFor } from "../../src/utils/achievements.js";
import { DIFFICULTIES, MAX_ROUNDS_PER_DAY } from "../../src/shared/scoring.js";
import { buildRound } from "./quiz.js";
import { assertCanStart, createMatch, seen } from "./match.js";

const ONLINE_MS = 5 * 60_000; // "seen in the last 5 minutes" = online
const nameFromEmail = (e) => (e ?? "Player").split("@")[0].slice(0, 24);
const notFound = () => new AppError("We couldn't find that room. Check the code and try again.", { code: "not_found", status: 404 });
const roomSchema = z.object({ kind: z.enum(["quick", "category"]), category: z.string().trim().max(40).optional(), difficulty: z.string().max(10).optional() });
const inviteSchema = z.object({ friendId: z.string().min(1).max(60) });

export function createSocialRouter({ db, auth, rooms, touch = () => {} }) {
  const router = Router();

  // the signed-in player as shown in a room, taken from their profile (never from the request)
  async function whoAmI(user) {
    const profile = await db.ensureProfile(user.id, nameFromEmail(user.email));
    return person({ id: user.id, name: profile.name || nameFromEmail(user.email) });
  }
  async function find(req) {
    const code = normCode(req.params.code);
    const room = CODE_RE.test(code) ? await rooms.get(code) : null;
    if (!room) throw notFound();
    return room;
  }

  router.get("/friends", limit(60), auth.requireAuth, async (req, res) => {
    touch(req.user.id);
    const now = Date.now();
    const list = (await db.listFriends(req.user.id)).map((f) => ({
      ...person({ id: f.id, name: f.name || "Player" }),
      level: levelFor(f.points ?? 0),
      online: Boolean(f.last_seen) && now - Date.parse(f.last_seen) < ONLINE_MS,
    }));
    res.json(list.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)));
  });

  router.post("/rooms", limit(10), auth.requireAuth, async (req, res) => {
    const { kind, category, difficulty } = roomSchema.parse(req.body);
    const config = { kind, difficulty: Object.hasOwn(DIFFICULTIES, difficulty) ? difficulty : "medium" };
    if (kind === "category") {
      const found = (await db.listCategories()).find((c) => c.name === category);
      if (!found) throw new AppError("That category doesn't exist.", { code: "not_found", status: 404 });
      config.category = found.name;
    }
    const host = await whoAmI(req.user);
    const room = await rooms.create({ hostId: host.id, hostName: host.name, config, host });
    res.status(201).json(rooms.publish(room, req.user.id));
  });

  router.get("/rooms/:code", limit(600), auth.requireAuth, async (req, res) => {
    touch(req.user.id);
    const room = await find(req);
    seen(room, req.user.id);
    res.json(rooms.publish(room, req.user.id));
  });

  router.post("/rooms/:code/join", limit(30), auth.requireAuth, async (req, res) => {
    const room = await find(req);
    const who = await whoAmI(req.user);
    const added = await rooms.join(room, who);
    if (added && room.hostId && room.hostId !== who.id) await db.addFriends(room.hostId, who.id); // you met in a room: you are friends now
    res.json(rooms.publish(room, req.user.id));
  });

  router.post("/rooms/:code/start", limit(20), auth.requireAuth, async (req, res) => {
    const room = await find(req);
    const present = assertCanStart(room, req.user.id);
    if (room.starting) throw new AppError("The quiz is already starting.", { code: "match_running", status: 409 });
    room.starting = true; // a double click must not start two matches
    try {
      const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
      for (const p of present) {
        if ((await db.countSessionsSince(p.id, since)) >= MAX_ROUNDS_PER_DAY) throw new AppError(`${p.name} has reached today's round limit.`, { code: "daily_limit", status: 429 });
      }
      const { difficulty, rules, baseTime, timeLimit, title, questions } = await buildRound(db, room.config);
      const players = [];
      // one saved session per player, all with identical questions, so points and history work as in solo play
      for (const p of present) {
        const sessionId = await db.createSession({
          user_id: p.id, title, kind: room.config.kind,
          config: { kind: room.config.kind, category: room.config.category ?? null, difficulty, questionTime: baseTime },
          difficulty, multiplier: rules.mul, time_limit: timeLimit, questions,
        });
        players.push({ id: p.id, name: p.name, sessionId });
      }
      room.match = createMatch({ id: players[0].sessionId, title, difficulty, timeLimit, questions, players });
      res.status(201).json(rooms.publish(room, req.user.id));
    } finally {
      room.starting = false;
    }
  });

  router.post("/rooms/:code/invite", limit(30), auth.requireAuth, async (req, res) => {
    const { friendId } = inviteSchema.parse(req.body);
    const room = await find(req);
    if (!room.members.some((m) => m.id === req.user.id)) throw new AppError("Join the room first.", { code: "forbidden", status: 403 });
    const friends = await db.listFriends(req.user.id);
    if (!friends.some((f) => f.id === friendId)) throw new AppError("Room or friend not found.", { code: "not_found", status: 404 });
    room.invites.add(friendId); // they see it in their notification bell
    res.json({ invited: true });
  });

  router.post("/rooms/:code/leave", limit(30), auth.requireAuth, async (req, res) => {
    const code = normCode(req.params.code);
    const room = CODE_RE.test(code) ? await rooms.get(code) : null;
    if (room) await rooms.leave(room, req.user.id);
    res.json({ left: true });
  });

  return router;
}
