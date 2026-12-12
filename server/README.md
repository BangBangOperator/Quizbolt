# Quizbolt server

Lives next to `src/` (it shares `src/shared/scoring.js` and reads `src/api/mock/bank.js`).

## Part 1: database (done)
`supabase/schema.sql` creates the tables; `npm run seed` loads the questions; `npm run verify` checks it.
Question ids (`science-0`) never change. To retire a question set `active = false`.

## Part 2: Express skeleton
```
npm install
npm run dev      # http://localhost:3001/health  ->  {"ok":true,"db":true,...}
npm test         # 13 tests, no Supabase needed
```
| File | Job |
|---|---|
| `src/config.js` | reads `.env`, stops at startup with a clear message if something is missing |
| `src/db.js` | the one Supabase connection (secret key, server only) |
| `src/app.js` | security headers, CORS for your frontend only, gzip, rate limit, `/health` |
| `src/auth.js` | `optionalAuth` (guests allowed) and `requireAuth`, checks Supabase login tokens locally |
| `src/errors.js` | every error leaves as `{ message, code }`, the shape the frontend's `ApiError` expects |

`.env` needs `FRONTEND_ORIGIN` to match the address Vite prints (default `http://localhost:5173`).

## Part 3: quiz routes (done)
Only signed-in players can play; the answer key stays in the `sessions` table and never reaches the browser.
| Route | Job |
|---|---|
| `GET /categories` | topics with question counts (cached 60s) |
| `GET /questions/search?term=` | search question text (2+ letters, no answers) |
| `POST /sessions` | start a round: `{ kind, category?, ids?, difficulty, questionTime }` |
| `POST /sessions/:id/answers` | grade one answer: `{ questionId, picked, timeLeft }` |
| `POST /sessions/:id/complete` | close the round (safe to call twice) |

Code: `src/quiz.js` (routes) and the query methods in `src/db.js`. Tests use a fake database: `npm test`.
Quiz routes need a login: guests can only browse categories and search.

## Part 4/5: accounts and progress (done)
Needs `SUPABASE_ANON_KEY` in `.env` (login, refresh and reset use it). No new SQL: it uses `profiles` and `rounds`.
| Route | Job |
|---|---|
| `POST /auth/signup`, `/auth/login` | -> `{ user, session }` (sign-up creates a confirmed user: no email step yet) |
| `POST /auth/refresh` | new session (access tokens last ~1 hour; the frontend renews them itself) |
| `POST /auth/reset` | password-reset email; always answers `{ sent: true }` |
| `POST /auth/password` | `{ password }` with the token from the reset link -> `{ updated: true }` |
| `GET /me` | name, points, bests, achievements, round history (creates the profile on first call) |
| `PATCH /me` | name, onboarded, unlocked achievements (add-only) |
| `POST /me/reset`, `DELETE /me` | clear progress / delete the account |

Password reset: add `<FRONTEND_ORIGIN>/reset-password` (for example `http://localhost:5173/reset-password`) to Supabase > Authentication > URL Configuration > Redirect URLs, or the email link will not open the app's reset page.

Finishing a round (`/sessions/:id/complete`) saves it to `rounds` and adds the points to `profiles`, once per session.
Still the browser mock: leaderboard, notifications, friends, rooms.


## Part 6: leaderboard, safer scoring, daily limits
**Run `supabase/part6.sql` in the Supabase SQL Editor once** (safe to run again). It adds two database
functions and four profile columns:
- `finish_round()` saves a finished round, the points, the weekly/monthly/all-time scores and the streak in
  ONE transaction, and never pays the same round twice.
- `get_board()` returns a whole leaderboard screen in ONE call.
Both can only be called by the Express server (the public key is blocked).

Rules enforced by the server (change them in `src/shared/scoring.js`):
- `DAILY_POINT_CAP` = 20,000 points per UTC day. A round past the limit still plays but earns nothing.
- `MAX_ROUNDS_PER_DAY` = 60 rounds started per 24 hours.
- A round left for 6 hours expires. Sessions older than a day are deleted automatically.
- The player's `day` must be a real date within a day of the server's date.

Routes: `GET /leaderboard?period=week|month|all&scope=everyone|friends`, `GET /notifications`.
The leaderboard is cached for 20 seconds per player so a burst of screens makes one database call.
