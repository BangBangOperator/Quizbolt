// Part 3: the quiz itself. Same behaviour as the browser mock (src/api/mock/server.js), but the
// answer key lives in the database, so the browser never sees an answer before it is graded.
//
//   GET  /categories
//   GET  /questions/search?term=
//   POST /sessions                 start a round          -> questions WITHOUT answers
//   POST /sessions/:id/answers     grade one answer
//   POST /sessions/:id/complete    close the round (safe to call twice)
//
// Only signed-in players can play. A session belongs to the player who started it, and finishing a
// round saves it (history + points) to their account exactly once.
import { Router } from "express";
import { z } from "zod";
import { AppError } from "./errors.js";
import { limit } from "./limits.js";
import { QUICK_PLAY_COUNT, DIFFICULTIES, DAILY_POINT_CAP, MAX_ROUNDS_PER_DAY, scoreAnswer } from "../../src/shared/scoring.js";

const SESSION_MAX_AGE_MS = 6 * 3_600_000; // a round abandoned for 6 hours can no longer be answered

// The player's local day, as the browser reports it. Only a real date within a day of the server's own
// (UTC) date is believed: this stops invented days from faking streaks and breaking the database.
export function validDay(day, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return today;
  const t = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== day) return today; // e.g. 2026-13-45
  return Math.abs(t - Date.parse(`${today}T00:00:00Z`)) <= 86_400_000 ? day : today;
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const startSchema = z.object({
  kind: z.enum(["quick", "category", "retry"]),
  category: z.string().trim().min(1).max(40).optional(),
  ids: z.array(z.string().max(40)).max(50).optional(),
  difficulty: z.string().max(10).optional(),
  questionTime: z.number().optional(),
});
const answerSchema = z.object({
  questionId: z.string().max(40),
  picked: z.number().int().min(-1), // -1 = the time ran out
  timeLeft: z.number().optional(),
});

const expired = () => new AppError("This quiz session has expired. Please start again.", { code: "session_expired", status: 410 });
const isUuid = (v) => z.string().uuid().safeParse(v).success;

// picks the questions for a round (used by solo play and by room matches)
export async function buildRound(db, config) {
  const categories = await db.listCategories();
  const nameOf = Object.fromEntries(categories.map((c) => [c.slug, c.name]));

  const difficulty = Object.hasOwn(DIFFICULTIES, config.difficulty) ? config.difficulty : "medium";
  const rules = DIFFICULTIES[difficulty];
  const baseTime = [15, 20, 30].includes(config.questionTime) ? config.questionTime : 20;
  const timeLimit = Math.max(8, Math.round(baseTime * rules.time));

  let rows;
  let title;
  if (config.kind === "quick") {
    rows = await db.questionsByIds(shuffle(await db.questionIds()).slice(0, QUICK_PLAY_COUNT));
    title = "Quick Play";
  } else if (config.kind === "retry") {
    rows = await db.questionsByIds([...new Set(config.ids ?? [])]);
    if (rows.length === 0) throw new AppError("Nothing to retry.", { code: "not_found", status: 404 });
    title = "Missed questions";
  } else {
    const category = categories.find((c) => c.name === config.category);
    if (!category) throw new AppError("That category doesn't exist.", { code: "not_found", status: 404 });
    rows = shuffle(await db.questionsByCategory(category.slug)).slice(0, QUICK_PLAY_COUNT);
    title = `${category.name} quiz`;
  }
  if (rows.length === 0) throw new AppError("No questions are available right now.", { code: "not_found", status: 404 });

  const questions = shuffle(rows).map((row) => {
    // the first option in the database is the right one; shuffle so position never leaks
    let options = shuffle(row.options.map((text, i) => ({ text, correct: i === 0 })));
    if (rules.options < options.length) {
      const drop = options.findIndex((o) => !o.correct); // easy mode removes one wrong answer
      options = options.filter((_, i) => i !== drop);
    }
    return { id: row.id, q: row.q, category: nameOf[row.category_slug] ?? row.category_slug, options: options.map((o) => o.text), answer: options.findIndex((o) => o.correct), why: row.why };
  });
  return { difficulty, rules, baseTime, timeLimit, title, questions };
}

export function createQuizRouter({ db, auth, boards, config, onAnswer = () => {} }) {
  const router = Router();

  async function loadSession(req) {
    if (!isUuid(req.params.id)) throw expired();
    const session = await db.getSession(req.params.id);
    // someone else's session looks exactly like a missing one
    if (!session || session.user_id !== req.user.id) throw expired();
    if (!session.result && Date.now() - Date.parse(session.started_at) > SESSION_MAX_AGE_MS) throw expired();
    return session;
  }

  router.get("/categories", async (req, res) => {
    res.set("Cache-Control", "public, max-age=60");
    res.json(await db.listCategories());
  });

  router.get("/questions/search", async (req, res) => {
    const term = String(req.query.term ?? "").trim().slice(0, 60);
    res.json(term.length < 2 ? [] : await db.searchQuestions(term));
  });

  router.post("/sessions", limit(30), auth.requireAuth, async (req, res) => {
    const config = startSchema.parse(req.body);
    const recent = await db.countSessionsSince(req.user.id, new Date(Date.now() - 24 * 3_600_000).toISOString());
    if (recent >= MAX_ROUNDS_PER_DAY) {
      throw new AppError(`You've played ${MAX_ROUNDS_PER_DAY} rounds in the last 24 hours. Take a break and come back later!`, { code: "daily_limit", status: 429 });
    }
    const { difficulty, rules, baseTime, timeLimit, title, questions } = await buildRound(db, config);

    const id = await db.createSession({
      user_id: req.user.id,
      title,
      kind: config.kind,
      config: { kind: config.kind, category: config.category ?? null, difficulty, questionTime: baseTime },
      difficulty,
      multiplier: rules.mul,
      time_limit: timeLimit,
      questions,
    });

    res.status(201).json({
      id,
      title,
      difficulty,
      timeLimit,
      questions: questions.map(({ answer, why, ...publicQuestion }) => publicQuestion), // eslint-disable-line no-unused-vars
    });
  });

  router.post("/sessions/:id/answers", limit(200), auth.requireAuth, async (req, res) => {
    const { questionId, picked, timeLeft } = answerSchema.parse(req.body);
    const session = await loadSession(req);
    const question = session.questions.find((q) => q.id === questionId);
    if (!question) throw new AppError("Unknown question.", { code: "not_found", status: 404 });
    if (picked >= question.options.length) throw new AppError("That answer doesn't exist.", { code: "validation", status: 400 });

    // idempotent: answering twice (a retry after a dropped response) returns the first grade
    const existing = session.answers[questionId];
    if (existing) return res.json(existing.grade);
    if (session.result) throw new AppError("This round is already finished.", { code: "session_finished", status: 409 });

    // Nobody can read a question and answer it in under half a second: that is a script. The gap is measured
    // from the previous answer (or from the start of the round), on the server's own clock.
    const since = Date.parse(session.last_answer_at ?? session.started_at);
    if (Date.now() - since < (config?.MIN_ANSWER_MS ?? 500)) {
      throw new AppError("That was too fast. Take a moment to read the question.", { code: "too_fast", status: 429 });
    }

    // `timeLeft` comes from the browser, so it is only clamped to the clock. (Measuring it on the server would
    // count the time spent reading each explanation, so it stays client-reported for now.)
    const left = Math.min(Math.max(timeLeft ?? 0, 0), session.time_limit);
    const correct = picked === question.answer;
    const { streak, streakBonus, earned } = scoreAnswer({ correct, streakBefore: session.streak, left, questionTime: session.time_limit, mul: Number(session.multiplier) });
    const grade = { correct, correctIndex: question.answer, explanation: question.why, streak, streakBonus, earned };

    await db.updateSession(session.id, {
      answers: { ...session.answers, [questionId]: { picked, spent: session.time_limit - left, grade } },
      streak,
      best_streak: Math.max(session.best_streak, streak),
      last_answer_at: new Date().toISOString(),
    });
    onAnswer(session.id, questionId, grade);
    res.json(grade);
  });

  router.post("/sessions/:id/complete", limit(60), auth.requireAuth, async (req, res) => {
    const session = await loadSession(req);
    if (session.result) return res.json(session.result);

    const review = session.questions.map((q) => {
      const a = session.answers[q.id];
      return {
        id: q.id,
        category: q.category,
        q: q.q,
        options: q.options,
        picked: a ? a.picked : -1,
        correctIndex: q.answer,
        correct: a ? a.grade.correct : false,
        earned: a ? a.grade.earned : 0,
        explanation: q.why,
        spent: a ? a.spent : 0,
      };
    });
    const total = review.length;
    const cats = {};
    for (const r of review) {
      cats[r.category] ??= [0, 0];
      cats[r.category][0] += r.correct ? 1 : 0;
      cats[r.category][1] += 1;
    }
    const result = {
      title: session.title,
      difficulty: session.difficulty,
      bestStreak: session.best_streak,
      total,
      correct: review.filter((r) => r.correct).length,
      points: review.reduce((sum, r) => sum + r.earned, 0),
      avgTime: Math.round(review.reduce((sum, r) => sum + r.spent, 0) / Math.max(total, 1)),
      review,
    };
    // Everything below happens in ONE database transaction (finish_round): the round, the points, the
    // weekly/monthly scores and the streak. The unique session_id means a retry after a lost response
    // can never pay out twice, and points above the daily limit are not granted.
    const out = await db.finishRound({
      user_id: req.user.id,
      session_id: session.id,
      day: validDay(req.body?.day),
      title: result.title,
      kind: session.kind,
      config: session.kind === "retry" ? null : { kind: session.kind, ...(session.config?.category ? { category: session.config.category } : {}) },
      difficulty: result.difficulty,
      correct: result.correct,
      total,
      points: result.points,
      best_streak: result.bestStreak,
      avg_time: result.avgTime,
      cats,
      daily_cap: DAILY_POINT_CAP,
    });
    const final = {
      ...result,
      points: out.points ?? result.points, // what was actually granted (can be lower than the sum of the answers)
      ...(out.saved ? { capped: out.capped, rankBefore: out.rank_before, rankAfter: out.rank_after, newBest: out.new_best, newStreakBest: out.new_streak_best, totalPoints: out.total_points, newlyUnlocked: out.newly_unlocked ?? [] } : {}),
    };
    boards.clearWhere(`${req.user.id}:`); // this player's cached leaderboard is out of date now
    await db.updateSession(session.id, { result: final, finished_at: new Date().toISOString() });
    res.json(final);
  });

  return router;
}
