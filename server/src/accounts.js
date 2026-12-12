// Part 4/5: accounts and progress.
//   POST   /auth/signup | /auth/login   -> { user, session }
//   POST   /auth/refresh                -> { session }     (access tokens last about an hour)
//   POST   /auth/reset                  -> { sent: true }  (same answer whether or not the account exists)
//   POST   /auth/password               { password } -> { updated: true }  (finishes a reset; needs the token from the email link)
//   GET    /me                          -> { user, profile, history }   (creates the profile row on first call)
//   PATCH  /me                          name, onboarded, prefs, favorites (achievements are earned on the server only)
//   POST   /me/reset                    clears points and history
//   DELETE /me                          deletes the account
import { Router } from "express";
import { z } from "zod";
import { AppError } from "./errors.js";
import { limit } from "./limits.js";

const name = z.string().trim().min(1, "Please enter your name.").max(24, "Use at most 24 characters for your name.").transform((s) => s.replace(/\s+/g, " "));
const email = z.string().trim().toLowerCase().email("Enter a valid email address.");

const signupSchema = z.object({ name, email, password: z.string().min(8, "Use at least 8 characters for your password.").max(72, "Use at most 72 characters for your password.") });
const loginSchema = z.object({ email, password: z.string().min(1).max(72) });
const patchSchema = z.object({
  name: name.optional(),
  onboarded: z.boolean().optional(),
  prefs: z
    .object({
      questionTime: z.union([z.literal(15), z.literal(20), z.literal(30)]),
      difficulty: z.enum(["easy", "medium", "hard"]),
      sound: z.boolean(),
      haptics: z.boolean(),
      reduceMotion: z.boolean(),
      notifRank: z.boolean(),
      notifStreak: z.boolean(),
      notifInvites: z.boolean(),
    })
    .partial()
    .optional(), // unknown keys are dropped
  favorites: z.array(z.string().trim().min(1).max(30)).max(24).optional(),
});

// Friendly messages for forms (the general error handler would prefix them with the field name).
function parse(schema, body) {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw new AppError(r.error.issues[0].message, { code: "validation", status: 400 });
  return r.data;
}

const nameFromEmail = (e) => (e ?? "Player").split("@")[0].slice(0, 24);

export function createAccountsRouter({ db, auth, config, touch = () => {} }) {
  const router = Router();

  router.post("/auth/signup", limit(10), async (req, res) => {
    const { name: displayName, email: mail, password } = parse(signupSchema, req.body);
    const user = await db.createUser({ email: mail, password, name: displayName });
    await db.ensureProfile(user.id, displayName);
    const { session } = await db.signIn({ email: mail, password });
    res.status(201).json({ user: { name: displayName, email: mail }, session });
  });

  router.post("/auth/login", limit(10), async (req, res) => {
    const { email: mail, password } = parse(loginSchema, req.body);
    const { user, session } = await db.signIn({ email: mail, password });
    const profile = await db.ensureProfile(user.id, (user.user_metadata?.name || nameFromEmail(mail)).slice(0, 24));
    res.json({ user: { name: profile.name || nameFromEmail(mail), email: mail }, session });
  });

  router.post("/auth/refresh", limit(60), async (req, res) => {
    const token = req.body?.refresh_token;
    if (typeof token !== "string" || !token) throw new AppError("Your session has expired. Please sign in again.", { code: "invalid_token", status: 401 });
    res.json({ session: await db.refresh(token) });
  });

  router.post("/auth/reset", limit(5), async (req, res) => {
    const { email: mail } = parse(z.object({ email }), req.body);
    const redirectTo = config?.origins?.[0] ? `${config.origins[0]}/reset-password` : undefined;
    await db.sendReset(mail, redirectTo).catch((err) => console.error("password reset failed:", err.message)); // never reveals whether the account exists
    res.json({ sent: true });
  });

  // The reset email signs the person in with a short-lived token; the app's /reset-password page sends it here.
  router.post("/auth/password", limit(10), auth.requireAuth, async (req, res) => {
    const { password } = parse(z.object({ password: signupSchema.shape.password }), req.body);
    await db.setPassword(req.user.id, password);
    res.json({ updated: true });
  });

  router.get("/me", auth.requireAuth, async (req, res) => {
    touch(req.user.id); // "last seen", for the friends list
    const profile = await db.ensureProfile(req.user.id, nameFromEmail(req.user.email));
    const rounds = await db.listRounds(req.user.id);
    res.json({
      user: { name: profile.name || nameFromEmail(req.user.email), email: req.user.email },
      profile: {
        points: profile.points,
        best: { points: profile.best_points, streak: profile.best_streak },
        quizzesToday: profile.quizzes_today,
        quizzesDay: profile.quizzes_day,
        unlocked: profile.unlocked,
        onboarded: profile.onboarded,
        prefs: profile.prefs ?? {},
        favorites: profile.favorites ?? [],
      },
      history: rounds.map((r) => ({
        t: Date.parse(r.created_at),
        day: r.day,
        title: r.title,
        kind: r.kind,
        config: r.config,
        difficulty: r.difficulty,
        correct: r.correct,
        total: r.total,
        points: r.points,
        bestStreak: r.best_streak,
        avgTime: r.avg_time,
        cats: r.cats,
      })),
    });
  });

  router.patch("/me", auth.requireAuth, async (req, res) => {
    const body = parse(patchSchema, req.body);
    const profile = await db.ensureProfile(req.user.id, nameFromEmail(req.user.email));
    const patch = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.onboarded !== undefined) patch.onboarded = body.onboarded;
    if (body.prefs) patch.prefs = { ...profile.prefs, ...body.prefs };
    if (body.favorites) patch.favorites = [...new Set(body.favorites)];
    if (Object.keys(patch).length) await db.updateProfile(req.user.id, patch);
    res.json({ ok: true });
  });

  router.post("/me/reset", auth.requireAuth, async (req, res) => {
    await db.resetProgress(req.user.id);
    res.json({ reset: true });
  });

  router.delete("/me", auth.requireAuth, async (req, res) => {
    await db.deleteUser(req.user.id);
    res.json({ deleted: true });
  });

  return router;
}
