// How a player looks on screen (initials + a stable pastel colour). Shared by the leaderboard and rooms.
const PASTEL = ["#ffc7d9", "#bcebe0", "#bdddf8", "#ffe7d4", "#fff1bd", "#f6e2f5", "#daf4e9", "#dfefff"];
export const colorOf = (id) => PASTEL[[...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PASTEL.length];
export const initialsOf = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
export const person = (p) => ({ id: p.id, name: p.name, initials: initialsOf(p.name), color: colorOf(p.id) });
