// Part 7: rooms. The lobby is polled every 2 seconds, so rooms live in memory and the lobby never touches
// the database. Every change is also written to the database (rooms + room_members), which is only read
// back when a room is not in memory (after the server restarts or wakes up). Rooms expire after 6 hours.
import { AppError } from "./errors.js";
import { recordAnswer, viewMatch } from "./match.js";

export const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I, so codes are easy to read aloud
export const CODE_RE = new RegExp(`^[${CODE_CHARS}]{5}$`);
export const ROOM_TTL_MS = 6 * 3_600_000;
export const MAX_MEMBERS = 8;
const MAX_ROOMS = 5000;
export const normCode = (c) => String(c ?? "").trim().toUpperCase();
const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");

export function createRoomStore(db) {
  const rooms = new Map(); // code -> { code, hostId, host, config, expiresAt, members: [{ id, name, initials, color }], invites: Set }
  const missing = new Map(); // code -> time until which "not found" is remembered, so polling a dead room can't hammer the database

  const fromDb = ({ room, members }) => ({
    code: room.code,
    hostId: room.host_id,
    host: room.host_name,
    config: room.config,
    expiresAt: Date.parse(room.expires_at),
    members: members.map((m) => ({ id: m.member_key, name: m.name, initials: m.initials, color: m.color })),
    invites: new Set(),
  });
  const asMember = (who) => ({ id: who.id, name: who.name, initials: who.initials, color: who.color });
  const memberRow = (who) => ({ member_key: who.id, user_id: who.id, name: who.name, initials: who.initials, color: who.color });

  const store = {
    async get(code) {
      const mem = rooms.get(code);
      if (mem && mem.expiresAt > Date.now()) return mem;
      rooms.delete(code);
      if ((missing.get(code) ?? 0) > Date.now()) return null;
      const row = await db.loadRoom(code); // only after a restart, or for a code that does not exist
      if (!row) {
        if (missing.size > 1000) missing.clear();
        missing.set(code, Date.now() + 30_000);
        return null;
      }
      const room = fromDb(row);
      rooms.set(code, room);
      return room;
    },
    async create({ hostId, hostName, config, host }) {
      if (rooms.size >= MAX_ROOMS) throw new AppError("Lots of rooms are open right now. Try again in a few minutes.", { code: "busy", status: 503 });
      for (let i = 0; i < 6; i++) {
        const code = newCode();
        if (rooms.has(code)) continue;
        const expiresAt = Date.now() + ROOM_TTL_MS;
        if (!(await db.createRoom({ code, host_id: hostId, host_name: hostName, config, expires_at: new Date(expiresAt).toISOString() }))) continue; // code taken
        const room = { code, hostId, host: hostName, config, expiresAt, members: [asMember(host)], invites: new Set() };
        await db.addRoomMember(code, memberRow(host));
        rooms.set(code, room);
        missing.delete(code);
        return room;
      }
      throw new Error("could not find a free room code");
    },
    /** true when the person was added, false when they were already in */
    async join(room, who) {
      if (room.members.some((m) => m.id === who.id)) return false;
      if (room.members.length >= MAX_MEMBERS) throw new AppError("This room is full.", { code: "room_full", status: 409 });
      room.members.push(asMember(who));
      room.invites.delete(who.id);
      await db.addRoomMember(room.code, memberRow(who));
      return true;
    },
    /** the host leaving closes the room */
    async leave(room, userId) {
      if (room.hostId === userId) {
        rooms.delete(room.code);
        missing.set(room.code, Date.now() + 30_000);
        await db.deleteRoom(room.code);
      } else {
        for (const p of room.match?.players ?? []) if (p.id === userId) p.left = true; // don't make others wait
        room.members = room.members.filter((m) => m.id !== userId);
        await db.removeRoomMember(room.code, userId);
      }
    },
    recordAnswer(sessionId, questionId, grade) {
      for (const r of rooms.values()) recordAnswer(r.match, sessionId, questionId, grade);
    },
    /** rooms a friend invited this player to, that they have not joined yet */
    invitesFor(userId) {
      const now = Date.now();
      return [...rooms.values()].filter((r) => r.expiresAt > now && r.invites.has(userId) && !r.members.some((m) => m.id === userId)).map((r) => ({ code: r.code, host: r.host }));
    },
    publish: (room, userId) => ({
      code: room.code,
      config: room.config,
      host: room.host,
      isHost: room.hostId === userId,
      match: viewMatch(room.match, userId),
      members: room.members.map((m) => ({ ...m, isMe: m.id === userId })),
    }),
    sweep() {
      const now = Date.now();
      for (const [code, r] of rooms) if (r.expiresAt <= now) rooms.delete(code);
    },
    get size() {
      return rooms.size;
    },
  };
  return store;
}
