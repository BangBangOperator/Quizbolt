// Client-side helpers for categories. The category list itself comes from the API (see api/index.js).
export const FEATURED_COUNT = 4;

// URL helpers: "Science" <-> /quiz/science
export const slugOf = (name) => name.toLowerCase().replace(/\s+/g, "-");
export const categoryFromSlug = (list, slug) => list.find((c) => slugOf(c.name) === slug);

// The URL of a quiz: { kind: "quick" } -> /quiz/quick, { kind: "category", category } -> /quiz/science
// favorites first, then the original order
export const sortFavorites = (categories, favorites) => [...categories].sort((a, b) => Number(favorites.includes(b.name)) - Number(favorites.includes(a.name)));

// closest category names to a mistyped search (small edit distance), for "Did you mean"
export function closestNames(term, names) {
  const t = term.toLowerCase();
  const dist = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return row[b.length];
  };
  return names.filter((n) => dist(t, n.toLowerCase()) <= Math.max(2, Math.floor(t.length / 3))).slice(0, 3);
}

export const quizPath = (config) => {
  const base = config.kind === "quick" ? "/quiz/quick" : `/quiz/${slugOf(config.category)}`;
  return config.difficulty ? `${base}?d=${config.difficulty}` : base; // a room can fix the difficulty
};
