// Turns the frontend's question bank into database rows, and checks them.
// The bank (src/api/mock/bank.js) stays the single source for the first seed; after that the
// database is the source of truth.
import { bank } from "../../src/api/mock/bank.js";

// Copied from src/api/mock/server.js (categoryMeta). The order here is the order shown in the app.
export const CATEGORY_META = [
  { name: "Science", emoji: "🧪", color: "mint" },
  { name: "History", emoji: "🏛️", color: "peach" },
  { name: "Geography", emoji: "🌍", color: "blue" },
  { name: "Arts", emoji: "🎨", color: "pink" },
  { name: "Technology", emoji: "💻", color: "lilac" },
  { name: "Sports", emoji: "⚽", color: "mint" },
  { name: "Music", emoji: "🎵", color: "pink" },
  { name: "Movies", emoji: "🎬", color: "yellow" },
  { name: "Nature", emoji: "🌿", color: "teal" },
  { name: "Food", emoji: "🍜", color: "peach" },
  { name: "Literature", emoji: "📚", color: "blue" },
  { name: "Math", emoji: "🔢", color: "coral" },
];

// same rule as slugOf() in the mock server, so ids match what the frontend already stores
export const slugOf = (name) => name.toLowerCase().replace(/\s+/g, "-");

export function buildRows() {
  const categories = CATEGORY_META.map((c, i) => ({ slug: slugOf(c.name), name: c.name, emoji: c.emoji, color: c.color, sort: i }));

  const questions = [];
  for (const { name } of CATEGORY_META) {
    const list = bank[name];
    if (!list) throw new Error(`The bank has no "${name}" category.`);
    list.forEach((item, i) => {
      questions.push({
        id: `${slugOf(name)}-${i}`, // index in the bank, exactly like keyed() in the mock server
        category_slug: slugOf(name),
        q: item.q,
        options: item.options, // the first option is the correct one
        why: item.why ?? "",
      });
    });
  }
  return { categories, questions };
}

// Returns a list of problems (empty = all good).
export function check({ categories, questions }) {
  const problems = [];
  const ids = new Set();
  for (const row of questions) {
    if (ids.has(row.id)) problems.push(`duplicate id ${row.id}`);
    ids.add(row.id);
    if (!row.q?.trim()) problems.push(`${row.id}: empty question`);
    if (!Array.isArray(row.options) || row.options.length !== 4) problems.push(`${row.id}: needs exactly 4 options`);
    else if (new Set(row.options).size !== 4 || row.options.some((o) => !String(o).trim())) problems.push(`${row.id}: options must be 4 different, non-empty answers`);
    if (!row.why?.trim()) problems.push(`${row.id}: missing explanation`);
  }
  for (const c of categories) {
    const n = questions.filter((q) => q.category_slug === c.slug).length;
    if (n < 20) problems.push(`${c.name}: only ${n} questions (expected at least 20)`);
  }
  return problems;
}
