# Quizbolt

A playful quiz app built with React 19 and Vite. It is **frontend only**: a mock server that runs in the
browser stands in for the backend, so everything works offline once loaded.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run lint       # ESLint
npm test           # Vitest (scoring, streaks, difficulty, auth, rooms, achievements)
```

## Features

- **Quizzes:** 12 topics with 20 questions each (10 random per round) and a mixed Quick Play.
  Explanations after every answer, a streak bonus, Easy / Medium / Hard difficulty, pause, sound and
  vibration feedback, keyboard shortcuts (1-4 or A-D to answer, P to pause).
- **Results:** confetti, new personal best, points and weekly-rank change, review of every answer,
  retry only the missed questions, share result.
- **Profile and achievements:** stats, 7-day activity, accuracy per category, round history, 10 badges.
- **Play with friends:** create or join a room by code (try `QUIZ1`), invite friends, start together.
- **Accounts (mock):** sign in, sign up, forgot password and a short onboarding. Guests can play without one.
- **Everyday polish:** favorites and "Jump back in", search across topics and question text, clickable and
  dismissible notifications, light / dark / system theme, loading, error, empty and offline states,
  installable as an app (web manifest and icons).

## Structure

```
src/
  api/         the ONLY place the UI gets data from (index.js).
    client.js    adds latency and simulated failures
    mock/        the fake server: questions (bank.js), answers, scoring, leaderboard, auth, rooms
  context/     AppContext (profile, prefs, theme, progress, history, favorites), CatalogContext, ToastContext
  hooks/       useAsync, usePersistentState, useOnlineStatus, useNavigation
  components/  Sidebar, Topbar, Notifications, Modal, Skeleton, ErrorState, EmptyState, Confetti, ...
  pages/       Home, QuizPage, Categories, Leaderboard, Settings, Profile, Achievements, Friends, Auth
  utils/       nav, formatting, categories, achievements (stats and badges), feedback (sound / vibration)
```

Styling is one hand-written `src/index.css` (Tailwind is only used for its base reset).

## Connecting the backend (in progress)

Quiz data (topics, rounds, answers, search) now comes from the Express server in `server/` when
`VITE_API_URL` is set; `npm run dev` defaults to `http://localhost:3001`. Start both:
`npm run dev` here and `npm run dev` inside `server/`. Set `VITE_API_URL=` (empty) to use the in-browser
mock again. **Playing needs an account** (sign up or log in); points, history and achievements are saved to it.
Still mocked: leaderboard, notifications, friends and rooms.

## Connecting a real backend

Every function in `src/api/index.js` is async and returns plain JSON, so replacing a body with a `fetch()`
call is all the UI needs; loading, error and retry states are already wired. Things the server must own:

- **Questions are sent without answers.** The client calls `submitAnswer(...)` and receives
  `{ correct, correctIndex, explanation, streak, streakBonus, earned }`. Scoring, difficulty rules, streaks
  and the clock belong on the server (`api/mock/server.js` is the reference).
- **Auth:** the mock stores accounts and plain-text passwords in localStorage. A real server must hash
  passwords, use a secure session cookie and send real reset emails.
- **Rooms:** the mock room is a lobby that starts a normal solo round. Live head-to-head scoring needs
  websockets.
- **Progress** (points, round history, achievements, favorites) is saved to localStorage by
  `context/AppContext.jsx` and should move to the user's account.

## Testing loading and error states

In the browser console, then reload:

```js
localStorage.setItem("quiz-sim", "slow"); // 2s delay on every API call
localStorage.setItem("quiz-sim", "fail"); // every API call fails
localStorage.removeItem("quiz-sim");      // normal
```

Toggling "Offline" in DevTools shows the offline banner.
