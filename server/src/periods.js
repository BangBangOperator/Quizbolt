// Leaderboard periods. The keys MUST match what finish_round() writes in SQL
// (to_char(date, 'IYYY-"W"IW') for weeks, 'YYYY-MM' for months), always in UTC.
const DAY = 86_400_000;
const utcMidnight = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

export function weekKey(date = new Date()) {
  // ISO week: the week belongs to the year of its Thursday
  const day = new Date(utcMidnight(date));
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(day.getTime() + (3 - dow) * DAY);
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / (7 * DAY)) + 1;
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export const monthKey = (date = new Date()) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

const daysText = (ms) => {
  const days = Math.max(1, Math.ceil(ms / DAY));
  return `Resets in ${days} ${days === 1 ? "day" : "days"}`;
};

// { id, label, key (this period), prevKey (last period, for "moved up n places"), reset }
export function periodInfo(id, now = new Date()) {
  const today = utcMidnight(now);
  if (id === "month") {
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { id, label: "This month", key: monthKey(now), prevKey: monthKey(lastMonth), reset: daysText(next - today) };
  }
  if (id === "all") return { id, label: "All time", key: "all", prevKey: null, reset: "Lifetime ranking" };
  const dow = (new Date(today).getUTCDay() + 6) % 7;
  return { id: "week", label: "This week", key: weekKey(now), prevKey: weekKey(new Date(today - 7 * DAY)), reset: daysText((7 - dow) * DAY) };
}
