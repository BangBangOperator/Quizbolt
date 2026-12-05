import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS, dayStreak, deriveStats, levelFor, unlockedIds } from "./achievements";

const round = (over = {}) => ({ t: 1, day: "2026-12-05", title: "Math quiz", difficulty: "medium", correct: 8, total: 10, points: 900, bestStreak: 3, cats: { Math: [8, 10] }, ...over });

describe("achievements", () => {
  it("unlocks nothing with no history", () => {
    expect(unlockedIds(deriveStats([]))).toEqual([]);
  });

  it("unlocks first steps, flawless and challenger from the right rounds", () => {
    const stats = deriveStats([round({ correct: 10, difficulty: "hard", bestStreak: 10 })]);
    const ids = unlockedIds(stats);
    expect(ids).toEqual(expect.arrayContaining(["first", "perfect", "hard", "streak5", "streak8"]));
    expect(ids).not.toContain("regular");
  });

  it("tracks categories and per-day rounds", () => {
    const stats = deriveStats([round(), round({ cats: { Art: [1, 2] } }), round({ cats: { Sports: [1, 2] } })]);
    expect(stats.categoriesPlayed).toBe(3);
    expect(unlockedIds(stats)).toContain("marathon");
  });

  it("every achievement has a positive goal", () => {
    for (const a of ACHIEVEMENTS) expect(a.goal).toBeGreaterThan(0);
  });
});

describe("dayStreak", () => {
  const now = new Date(2026, 11, 5, 12);
  it("counts consecutive days and tolerates not having played yet today", () => {
    expect(dayStreak([], now)).toBe(0);
    expect(dayStreak([round({ day: "2026-12-04" }), round({ day: "2026-12-03" })], now)).toBe(2);
    expect(dayStreak([round({ day: "2026-12-05" }), round({ day: "2026-12-04" }), round({ day: "2026-12-02" })], now)).toBe(2);
    expect(dayStreak([round({ day: "2026-12-01" })], now)).toBe(0);
  });
});

describe("levelFor", () => {
  it("never goes below level 1", () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(6480)).toBe(12);
  });
});
