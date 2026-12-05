// Stats and achievements are derived from the round history, so there is one source of truth.
// An entry: { t, day, title, kind, difficulty, correct, total, points, bestStreak, avgTime, cats: { Science: [right, asked] } }

export function deriveStats(history, best = { points: 0, streak: 0 }) {
  const rounds = history.length;
  const totalCorrect = history.reduce((n, h) => n + h.correct, 0);
  const totalAsked = history.reduce((n, h) => n + h.total, 0);
  const cats = {};
  for (const h of history) for (const [name, [c, t]] of Object.entries(h.cats ?? {})) {
    cats[name] ??= [0, 0];
    cats[name][0] += c;
    cats[name][1] += t;
  }
  const perDay = {};
  for (const h of history) perDay[h.day] = (perDay[h.day] ?? 0) + 1;
  return {
    rounds,
    totalCorrect,
    totalAsked,
    accuracy: totalAsked ? Math.round((totalCorrect / totalAsked) * 100) : 0,
    perfectRounds: history.filter((h) => h.correct === h.total && h.total > 0).length,
    hardWins: history.filter((h) => h.difficulty === "hard" && h.total > 0 && h.correct / h.total >= 0.8).length,
    bestStreak: Math.max(best.streak, ...history.map((h) => h.bestStreak ?? 0), 0),
    bestRound: Math.max(best.points, ...history.map((h) => h.points), 0),
    categoriesPlayed: Object.keys(cats).length,
    busiestDay: Math.max(0, ...Object.values(perDay)),
    cats,
  };
}

export const ACHIEVEMENTS = [
  { id: "first", emoji: "🌱", title: "First steps", text: "Finish your first quiz.", goal: 1, value: (s) => s.rounds },
  { id: "regular", emoji: "📅", title: "Regular", text: "Finish 10 quizzes.", goal: 10, value: (s) => s.rounds },
  { id: "perfect", emoji: "💯", title: "Flawless", text: "Get every question right in a round.", goal: 1, value: (s) => s.perfectRounds },
  { id: "streak5", emoji: "🔥", title: "On fire", text: "Answer 5 in a row correctly.", goal: 5, value: (s) => s.bestStreak },
  { id: "streak8", emoji: "⚡", title: "Unstoppable", text: "Answer 8 in a row correctly.", goal: 8, value: (s) => s.bestStreak },
  { id: "explorer", emoji: "🧭", title: "Explorer", text: "Play 5 different categories.", goal: 5, value: (s) => s.categoriesPlayed },
  { id: "hard", emoji: "🧗", title: "Challenger", text: "Score 80% or more on Hard.", goal: 1, value: (s) => s.hardWins },
  { id: "highroller", emoji: "💎", title: "High roller", text: "Earn 1,500 points in one round.", goal: 1500, value: (s) => s.bestRound },
  { id: "sharp", emoji: "🎯", title: "Sharp mind", text: "Keep 80% accuracy over 30 questions.", goal: 30, value: (s) => (s.accuracy >= 80 ? s.totalAsked : 0) },
  { id: "marathon", emoji: "🏃", title: "Marathon", text: "Finish 3 quizzes in one day.", goal: 3, value: (s) => s.busiestDay },
];

export const unlockedIds = (stats) => ACHIEVEMENTS.filter((a) => a.value(stats) >= a.goal).map((a) => a.id);
export const HISTORY_LIMIT = 200;

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// consecutive days with at least one round, counting back from today. Not having played yet today
// doesn't break the streak until the day is over.
export function dayStreak(history, now = new Date()) {
  const days = new Set(history.map((h) => h.day));
  const d = new Date(now);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export const POINTS_PER_LEVEL = 540;
export const levelFor = (points) => Math.max(1, Math.floor(points / POINTS_PER_LEVEL));
