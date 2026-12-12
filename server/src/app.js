import express from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import rateLimit from "express-rate-limit";
import { createAuth } from "./auth.js";
import { AppError, errorHandler, notFoundHandler } from "./errors.js";
import { createQuizRouter } from "./quiz.js";
import { createAccountsRouter } from "./accounts.js";
import { createLeaderboardRouter } from "./leaderboard.js";
import { createTtlCache } from "./cache.js";
import { createSocialRouter } from "./social.js";
import { createRoomStore } from "./rooms.js";
import { createPresence } from "./presence.js";
import { recordAnswer } from "./match.js";

// Builds the Express app. `db` and `config` are passed in (not imported) so tests can plug in fakes.
export function createApp({ db, config }) {
  const app = express();
  const auth = createAuth(config);
  app.locals.auth = auth;
  const rooms = createRoomStore(db); // open rooms, kept in memory (see rooms.js)
  app.locals.rooms = rooms;
  const touch = createPresence(db);
  const boards = createTtlCache(20_000); // leaderboards, kept for 20 seconds (see leaderboard.js)

  app.set("trust proxy", 1); // Render sits behind one proxy; needed for the real client IP
  app.use(helmet());
  app.use(
    cors({
      // only your frontend may call the API from a browser (tools like curl send no Origin and pass)
      origin: (origin, cb) => cb(null, !origin || config.origins.includes(origin)),
      methods: ["GET", "POST", "PATCH", "DELETE"],
      allowedHeaders: ["Authorization", "Content-Type"],
      maxAge: 600, // the browser remembers the permission check for 10 minutes: fewer preflight requests
    })
  );
  app.use(compression()); // smaller responses = less bandwidth used
  app.use(express.json({ limit: "100kb" }));

  if (config.NODE_ENV !== "test") {
    app.use((req, res, next) => {
      const t = Date.now();
      res.on("finish", () => console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - t}ms`));
      next();
    });
  }

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300, // per IP per minute; Part 3 adds stricter limits on specific routes
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (req, res, next) => next(new AppError("Too many requests. Slow down a little.", { code: "rate_limited", status: 429 })),
    })
  );

  // Used by the weekly keep-alive ping and by the frontend to wake the server early.
  app.get("/health", async (req, res) => {
    const dbOk = await db.ping().catch(() => false);
    res.status(dbOk ? 200 : 503).json({ ok: dbOk, db: dbOk, uptime: Math.round(process.uptime()) });
  });

  app.use(createAccountsRouter({ db, auth, config, touch })); // Part 4/5: sign up, log in, profile, progress
  app.use(createQuizRouter({ db, auth, boards, config, onAnswer: (...a) => rooms.recordAnswer(...a) })); // Part 3: categories, quiz sessions, search
  app.use(createLeaderboardRouter({ db, auth, boards, rooms })); // Part 6: leaderboard and notifications
  app.use(createSocialRouter({ db, auth, rooms, touch })); // Part 7: friends and rooms

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
