import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { usePersistentState } from "@/hooks/usePersistentState";
import { initialsOf, todayKey } from "@/utils/format";
import { HISTORY_LIMIT, dayStreak, levelFor } from "@/utils/achievements";
import { endSession, getMe, isLive, resetMyProgress, updateMe } from "@/api";
import { hasSession } from "@/api/session";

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
export const DEFAULT_NAME = ""; // nobody is signed in until they sign up or log in
export const DAILY_GOAL = 5;

// keep only known settings, so keys from older versions don't linger in storage
function readPrefs(raw) {
  return mergePrefs(JSON.parse(raw));
}
function mergePrefs(saved) {
  const merged = { ...DEFAULT_PREFS };
  for (const key of Object.keys(DEFAULT_PREFS)) {
    if (saved && key in saved) merged[key] = saved[key];
  }
  if (!["easy", "medium", "hard"].includes(merged.difficulty)) merged.difficulty = DEFAULT_PREFS.difficulty;
  if (![15, 20, 30].includes(merged.questionTime)) merged.questionTime = DEFAULT_PREFS.questionTime;
  return merged;
}

const freshProgress = () => ({ points: 0, quizzesDone: 0, day: todayKey() });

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
  const [name, setNameLocal] = usePersistentState("quiz-name", DEFAULT_NAME, {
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
  const prefsRef = useRef(prefs); // the latest values, for hydrate() to compare with the account
  prefsRef.current = prefs;
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const [onboarded, setOnboardedLocal] = usePersistentState("quiz-onboarded", false);

  // with a real server, name and onboarding are saved to the account too
  // Saves are batched: changes made within 0.8 seconds of each other (a toggle clicked twice, a slider) go out as ONE request.
  const pendingRef = useRef({});
  const timerRef = useRef(null);
  const flushSave = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    const changes = pendingRef.current;
    pendingRef.current = {};
    if (Object.keys(changes).length && isLive && hasSession()) updateMe(changes).catch(() => {});
  }, []);
  const saveToAccount = useCallback(
    (changes) => {
      if (!isLive || !hasSession()) return;
      const p = pendingRef.current;
      pendingRef.current = { ...p, ...changes, ...(changes.prefs ? { prefs: { ...p.prefs, ...changes.prefs } } : {}) };
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flushSave, 800);
    },
    [flushSave],
  );
  const setName = useCallback((v) => { setNameLocal(v); saveToAccount({ name: v }); }, [setNameLocal, saveToAccount]);
  const setOnboarded = useCallback((v) => { setOnboardedLocal(v); saveToAccount({ onboarded: v }); }, [setOnboardedLocal, saveToAccount]);

  const setPref = useCallback(
    (key, value) => {
      setPrefs((p) => ({ ...p, [key]: value }));
      saveToAccount({ prefs: { [key]: value } });
    },
    [setPrefs, saveToAccount],
  );

  const completeQuiz = useCallback(
    ({ points, bestStreak = 0, entry = null, newlyUnlocked = [] }) => {
      if (entry) setHistory((h) => [...h, entry].slice(-HISTORY_LIMIT));
      if (newlyUnlocked.length) {
        const now = Date.now();
        setUnlocked((u) => ({ ...u, ...Object.fromEntries(newlyUnlocked.filter((id) => !u[id]).map((id) => [id, now])) }));
      }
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
    saveToAccount({ prefs: DEFAULT_PREFS });
    setDark(false);
    setSidebarOpen(true);
  }, [setPrefs, setDark, setSidebarOpen, saveToAccount]);

  const clearLocalProgress = useCallback(() => {
    setProgress(freshProgress());
    setBest({ points: 0, streak: 0 });
    setHistory([]);
    setUnlocked({});
  }, [setProgress, setBest, setHistory, setUnlocked]);

  const resetProgress = useCallback(() => {
    clearLocalProgress();
    if (isLive && hasSession()) resetMyProgress().catch(() => {});
  }, [clearLocalProgress]);

  // nobody is signed in: forget the name, progress and account on this device
  const clearLocalAccount = useCallback(() => {
    clearLocalProgress();
    setNameLocal("");
    setOnboardedLocal(false);
    setAccount(null);
  }, [clearLocalProgress, setNameLocal, setOnboardedLocal, setAccount]);

  // loads this account's name, points, history and achievements from the server
  const hydrate = useCallback(async () => {
    try {
      const me = await getMe();
      setAccount({ email: me.user.email });
      setNameLocal(me.user.name);
      setProgress({ points: me.profile.points, quizzesDone: me.profile.quizzesDay === todayKey() ? me.profile.quizzesToday : 0, day: todayKey() });
      setBest(me.profile.best);
      setHistory(me.history);
      setUnlocked(me.profile.unlocked ?? {});
      setOnboardedLocal(me.profile.onboarded);
      // Settings and favorites follow the account. On a first login (nothing saved on the account yet) this
      // device's settings and favorites become the account's; points and history are never imported.
      if (Object.keys(me.profile.prefs ?? {}).length === 0) saveToAccount({ prefs: prefsRef.current });
      else setPrefs(mergePrefs(me.profile.prefs));
      const savedFavorites = (me.profile.favorites ?? []).filter((x) => typeof x === "string");
      if (savedFavorites.length === 0 && favoritesRef.current.length) saveToAccount({ favorites: favoritesRef.current });
      else setFavorites(savedFavorites);
    } catch {
      /* offline or server asleep: keep what is shown; an expired login signs out through the event below */
    }
  }, [setAccount, setNameLocal, setProgress, setBest, setHistory, setUnlocked, setOnboardedLocal, setPrefs, setFavorites, saveToAccount]);

  // After sign-up or log-in (the login session itself is already stored by api/). Playing needs an account.
  const signIn = useCallback(
    (user) => {
      setAccount({ email: user.email });
      setNameLocal(user.name);
      if (isLive) hydrate();
    },
    [setAccount, setNameLocal, hydrate],
  );
  const signOut = useCallback(() => {
    flushSave(); // send any change still waiting, while the login is still valid
    endSession();
    clearLocalAccount();
    setFavorites([]); // the next person on this device starts with their own
  }, [flushSave, clearLocalAccount, setFavorites]);

  // on load: signed in -> refresh from the server; not signed in -> drop any old demo data left in this browser
  useEffect(() => {
    if (!isLive) return;
    if (hasSession()) hydrate();
    else clearLocalAccount();
    const onExpired = () => clearLocalAccount();
    window.addEventListener("quiz-auth-expired", onExpired);
    return () => window.removeEventListener("quiz-auth-expired", onExpired);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const toggleFavorite = useCallback(
    (categoryName) => {
      const next = favorites.includes(categoryName) ? favorites.filter((x) => x !== categoryName) : [...favorites, categoryName];
      setFavorites(next);
      saveToAccount({ favorites: next });
    },
    [favorites, setFavorites, saveToAccount],
  );

  const chooseDark = useCallback(
    (value) => {
      setThemeChosen(true);
      setDark(typeof value === "function" ? value : Boolean(value));
    },
    [setDark, setThemeChosen],
  );

  const value = useMemo(
    () => ({
      name: name || "Guest",
      setName,
      initials: initialsOf(name || "Guest"),
      firstName: (name || "Guest").trim().split(/\s+/)[0],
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
