import rateLimit from "express-rate-limit";
import { AppError } from "./errors.js";

// A stricter per-IP limit for one route (the app also has a general limit for everything).
export const limit = (perMinute) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res, next) => next(new AppError("Too many requests. Slow down a little.", { code: "rate_limited", status: 429 })),
  });
