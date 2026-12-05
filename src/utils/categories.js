// Client-side helpers for categories. The category list itself comes from the API (see api/index.js).
export const FEATURED_COUNT = 4;

// URL helpers: "Science" <-> /quiz/science
export const slugOf = (name) => name.toLowerCase().replace(/\s+/g, "-");
export const categoryFromSlug = (list, slug) => list.find((c) => slugOf(c.name) === slug);

// The URL of a quiz: { kind: "quick" } -> /quiz/quick, { kind: "category", category } -> /quiz/science
export const quizPath = (config) => {
  const base = config.kind === "quick" ? "/quiz/quick" : `/quiz/${slugOf(config.category)}`;
  return config.difficulty ? `${base}?d=${config.difficulty}` : base; // a room can fix the difficulty
};
