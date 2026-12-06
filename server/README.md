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
