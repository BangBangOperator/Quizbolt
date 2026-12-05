# Quizbolt

A React + Vite quiz app (frontend only, with a mock backend).

```bash
npm install
npm run dev
```

## Structure

```
src/
  api/         the ONLY place the UI gets data from (index.js). client.js adds latency/failures;
               mock/ is a fake server that owns questions, answers, scoring and the leaderboard.
  context/     AppContext (profile, prefs, theme, progress, saved to localStorage),
               CatalogContext (categories), ToastContext (toasts)
  hooks/       useAsync (loading/error/data), usePersistentState, useOnlineStatus, useNavigation
  components/  Sidebar, Topbar, Notifications, Modal, Skeleton, ErrorState, EmptyState, ErrorBoundary...
  pages/       Home, QuizPage, Categories, Leaderboard, Settings, NotFound
  utils/       nav, formatting, category/leaderboard helpers
```

## Connecting the real backend

Every function in `src/api/index.js` is async and returns plain JSON. Replace its body with a
`fetch()` call; loading, error and retry UI are already wired. Questions arrive **without** answers:
the client sends `submitAnswer(...)` and the server returns `{ correct, correctIndex, earned }`.
Persistence of profile/progress lives in `src/context/AppContext.jsx`.

## Testing loading and error states

In the browser console:

```js
localStorage.setItem("quiz-sim", "slow"); // 2s delay on every API call
localStorage.setItem("quiz-sim", "fail"); // every API call fails
localStorage.removeItem("quiz-sim");      // normal
```
Reload after changing it. Toggling "Offline" in DevTools shows the offline banner.
