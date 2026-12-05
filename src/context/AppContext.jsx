import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { usePersistentState } from "@/hooks/usePersistentState";
import { initialsOf, todayKey } from "@/utils/format";
import { HISTORY_LIMIT, dayStreak, levelFor } from "@/utils/achievements";
import { START_POINTS, START_QUIZZES } from "@/api/mock/leaderboard";

// Everything about "who is playing": profile, preferences, theme and progress.
// Components read it with useApp() instead of receiving a dozen props.
// Persistence lives here, so when the backend arrives only this file talks to it.

const AppContext = createContext(null);

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}

export const DEFAULT_PREFS = {
  questionTime: 20,
  difficulty: "medium",
  sound: true,
  haptics: true,
  reduceMotion: false,
  notifRank: true,
  notifStreak: true,
  notifInvites: true,
};
export const DEFAULT_NAME = "Jamie Doe";
export const DAILY_GOAL = 5;

// keep only known settings, so keys from older versions don't linger in storage
function readPrefs(raw) {
  const saved = JSON.parse(raw);
  const merged = { ...DEFAULT_PREFS };
  for (const key of Object.keys(DEFAULT_PREFS)) {
    if (saved && key in saved) merged[key] = saved[key];
  }
  if (!["easy", "medium", "hard"].includes(merged.difficulty)) merged.difficulty = DEFAULT_PREFS.difficulty;
  if (![15, 20, 30].includes(merged.questionTime)) merged.questionTime = DEFAULT_PREFS.questionTime;
  return merged;
}

const freshProgress = () => ({ points: START_POINTS, quizzesDone: START_QUIZZES, day: todayKey() });

// points keep growing, but "quizzes done" is a DAILY goal: it starts again on a new day
function readProgress(raw) {
  const saved = JSON.parse(raw);
  if (!saved || !Number.isFinite(saved.points) || !Number.isFinite(saved.quizzesDone)) return undefined;
  return { points: saved.points, quizzesDone: saved.day === todayKey() ? saved.quizzesDone : 0, day: todayKey() };
}

const systemPrefersDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;

export function AppProvider({ children }) {
  // existing storage keys and formats are kept, so nobody loses their saved settings
  const themeChosenRef = useRef(false);
  const [dark, setDark] = usePersistentState("quiz-theme", systemPrefersDark, {
    read: (raw) => (raw === "dark" ? true : raw === "light" ? false : undefined),
    write: (v) => (v ? "dark" : "light"),
  });
  const [sidebarOpen, setSidebarOpen] = usePersistentState("quiz-sidebar", true, {
    read: (raw) => raw !== "closed",
    write: (v) => (v ? "open" : "closed"),
  });
  const [name, setName] = usePersistentState("quiz-name", DEFAULT_NAME, {
    read: (raw) => raw || undefined,
    write: (v) => v,
  });
  const [prefs, setPrefs] = usePersistentState("quiz-prefs", DEFAULT_PREFS, { read: readPrefs });
  const [progress, setProgress] = usePersistentState("quiz-progress", freshProgress, { read: readProgress });

  // personal bests, kept across days
  const [best, setBest] = usePersistentState("quiz-best", { points: 0, streak: 0 }, {
    read: (raw) => {
      const v = JSON.parse(raw);
      return v && Number.isFinite(v.points) && Number.isFinite(v.streak) ? { points: v.points, streak: v.streak } : undefined;
    },
  });

  // every finished round (newest last), the achievements unlocked so far, and the optional account
  const [history, setHistory] = usePersistentState("quiz-history", []);
  const [unlocked, setUnlocked] = usePersistentState("quiz-achievements", {});
  const [account, setAccount] = usePersistentState("quiz-account", null);
  const [favorites, setFavorites] = usePersistentState("quiz-favorites", [], {
    read: (raw) => {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x) => typeof x === "string") : undefined;
    },
  });
  const [themeChosen, setThemeChosen] = usePersistentState("quiz-theme-chosen", false, { read: (raw) => raw === "1", write: (v) => (v ? "1" : "0") });
  themeChosenRef.current = themeChosen;
  const [onboarded, setOnboarded] = usePersistentState("quiz-onboarded", false);

  const setPref = useCallback((key, value) => setPrefs((p) => ({ ...p, [key]: value })), [setPrefs]);

  const completeQuiz = useCallback(
    ({ points, bestStreak = 0, entry = null, newlyUnlocked = [] }) => {
      if (entry) setHistory((h) => [...h, entry].slice(-HISTORY_LIMIT));
      if (newlyUnlocked.length) setUnlocked((u) => ({ ...u, ...Object.fromEntries(newlyUnlocked.filter((id) => !u[id]).map((id) => [id, Date.now()])) }));
      setBest((b) => ({ points: Math.max(b.points, points), streak: Math.max(b.streak, bestStreak) }));
      setProgress((p) => ({
        points: p.points + points,
        quizzesDone: (p.day === todayKey() ? p.quizzesDone : 0) + 1,
        day: todayKey(),
      }));
    },
    [setProgress, setBest, setHistory, setUnlocked],
  );

  const resetPrefs = useCallback(() => {
    setPrefs(DEFAULT_PREFS);
    setDark(false);
    setSidebarOpen(true);
  }, [setPrefs, setDark, setSidebarOpen]);

  const resetProgress = useCallback(() => {
    setProgress(freshProgress());
    setBest({ points: 0, streak: 0 });
    setHistory([]);
    setUnlocked({});
  }, [setProgress, setBest, setHistory, setUnlocked]);

  // mock sign-in: remembers the account and uses its name. Guests can still play without one.
  const signIn = useCallback(
    (user) => {
      setAccount({ email: user.email });
      setName(user.name);
    },
    [setAccount, setName],
  );
  const signOut = useCallback(() => setAccount(null), [setAccount]);

  // follow the OS theme until the person picks one themselves
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      try {
        if (themeChosenRef.current) return;
      } catch {
        return;
      }
      setDark(mq.matches);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [setDark]);

  // "system" follows the OS; picking Light or Dark pins the choice
  const setThemeMode = useCallback(
    (mode) => {
      if (mode === "system") {
        setThemeChosen(false);
        setDark(systemPrefersDark());
      } else {
        setThemeChosen(true);
        setDark(mode === "dark");
      }
    },
    [setThemeChosen, setDark],
  );

  const toggleFavorite = useCallback((categoryName) => setFavorites((f) => (f.includes(categoryName) ? f.filter((x) => x !== categoryName) : [...f, categoryName])), [setFavorites]);

  const chooseDark = useCallback(
    (value) => {
      setThemeChosen(true);
      setDark(typeof value === "function" ? value : Boolean(value));
    },
    [setDark, setThemeChosen],
  );

  const value = useMemo(
    () => ({
      name,
      setName,
      initials: initialsOf(name),
      firstName: name.trim().split(/\s+/)[0],
      level: levelFor(progress.points),
      streak: dayStreak(history),
      favorites,
      toggleFavorite,
      themeMode: themeChosen ? (dark ? "dark" : "light") : "system",
      setThemeMode,
      dark,
      setDark: chooseDark,
      sidebarOpen,
      setSidebarOpen,
      prefs,
      setPref,
      resetPrefs,
      points: progress.points,
      quizzesDone: progress.quizzesDone,
      dailyGoal: DAILY_GOAL,
      best,
      history,
      unlocked,
      account,
      signIn,
      signOut,
      onboarded,
      setOnboarded,
      completeQuiz,
      resetProgress,
    }),
    [name, setName, dark, chooseDark, sidebarOpen, setSidebarOpen, prefs, setPref, resetPrefs, progress, best, history, favorites, toggleFavorite, themeChosen, setThemeMode, unlocked, account, signIn, signOut, onboarded, setOnboarded, completeQuiz, resetProgress],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
