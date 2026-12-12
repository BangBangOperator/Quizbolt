// Quiz rules shared by the browser mock (src/api/mock/server.js) and the Express server
// (server/). Keep this file free of imports and of browser or Node-only code, so both can load it.
// Change a rule here and both sides change together.

export const QUICK_PLAY_COUNT = 10;

// Difficulty is decided on the server: it changes the clock, how many answers are on screen,
// and how much a right answer is worth.
export const DIFFICULTIES = {
  easy: { time: 1.5, options: 3, mul: 0.75 },
  medium: { time: 1, options: 4, mul: 1 },
  hard: { time: 0.6, options: 4, mul: 1.5 },
};

// Fair-play limits (enforced by the server, in server/src/quiz.js and finish_round()).
export const DAILY_POINT_CAP = 20000; // most points a player can earn per UTC day; a perfect hard round is about 4,000
export const MAX_ROUNDS_PER_DAY = 60; // most rounds a player can start in any 24 hours

export const STREAK_STEP = 20; // bonus per extra right answer in a row
export const STREAK_CAP = 5; // the bonus stops growing after this many steps

// Scores one answer.
//   correct       was the pick right?
//   streakBefore  right answers in a row BEFORE this one
//   left          seconds left on the clock (already clamped to 0..questionTime)
//   questionTime  the round's seconds per question
//   mul           the difficulty multiplier
// Returns the new streak and the points. The first right answer pays no streak bonus.
export function scoreAnswer({ correct, streakBefore, left, questionTime, mul }) {
  const streak = correct ? streakBefore + 1 : 0;
  const streakBonus = correct ? Math.min(streak - 1, STREAK_CAP) * STREAK_STEP : 0;
  const speedBonus = correct ? Math.round((left / questionTime) * 100) : 0;
  return {
    streak,
    streakBonus: Math.round(streakBonus * mul),
    earned: correct ? Math.round((100 + speedBonus + streakBonus) * mul) : 0,
  };
}
