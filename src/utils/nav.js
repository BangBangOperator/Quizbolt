export const navItems = [
  { label: "Home", icon: "home", path: "/" },
  { label: "Quiz", icon: "quiz", path: "/quiz" },
  { label: "Leaderboard", icon: "trophy", path: "/leaderboard" },
  { label: "Settings", icon: "settings", path: "/settings" },
];

// which sidebar item is highlighted for the current URL
export function navFor(pathname, from) {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/quiz")) return "Quiz";
  if (pathname.startsWith("/leaderboard")) return "Leaderboard";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/categories")) return from === "/quiz" ? "Quiz" : "Home"; // highlight where you came from
  return null;
}

export function titleFor(pathname) {
  const page = (name) => `${name} · Quizbolt`;
  if (pathname === "/") return page("Home");
  if (pathname === "/quiz") return page("Quiz");
  if (pathname === "/quiz/quick") return page("Quick Play");
  if (pathname.startsWith("/quiz/")) {
    const name = pathname.split("/")[2];
    return page(`${name.charAt(0).toUpperCase()}${name.slice(1)} quiz`);
  }
  if (pathname.startsWith("/categories")) return page("All categories");
  if (pathname.startsWith("/leaderboard")) return page("Leaderboard");
  if (pathname.startsWith("/settings")) return page("Settings");
  return page("Page not found");
}
