import { useEffect } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { Icon } from "@/components/Icon";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import OfflineBanner from "@/components/OfflineBanner";
import ErrorBoundary from "@/components/ErrorBoundary";
import { ToastProvider } from "@/context/ToastContext";
import { CatalogProvider } from "@/context/CatalogContext";
import { useApp } from "@/context/AppContext";
import { navFor, navItems, titleFor } from "@/utils/nav";
import { useCameFrom } from "@/hooks/useNavigation";
import Home from "@/pages/Home";
import QuizPage from "@/pages/QuizPage";
import Categories from "@/pages/Categories";
import Leaderboard from "@/pages/Leaderboard";
import Settings from "@/pages/Settings";
import NotFound from "@/pages/NotFound";
import Profile from "@/pages/Profile";
import Achievements from "@/pages/Achievements";
import Friends from "@/pages/Friends";
import { Forgot, Login, Signup, Welcome } from "@/pages/Auth";

// these pages have no sidebar or top bar
const AUTH_PATHS = ["/login", "/signup", "/forgot-password", "/welcome"];

// The app shell: theme + layout + routes. Data and state live in the contexts (see src/context).
export default function App() {
  const { dark, sidebarOpen, prefs } = useApp();
  const { pathname } = useLocation();
  const navActive = navFor(pathname, useCameFrom());

  useEffect(() => {
    window.scrollTo({ top: 0 });
    document.title = titleFor(pathname);
  }, [pathname]);

  const appClass = `app${dark ? " dark" : ""}${sidebarOpen ? "" : " sidebar-collapsed"}${prefs.reduceMotion ? " reduce-motion" : ""}`;

  if (AUTH_PATHS.includes(pathname)) {
    return (
      <div className={`${appClass} auth-app`}>
        <ToastProvider>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/forgot-password" element={<Forgot />} />
            <Route path="/welcome" element={<Welcome />} />
          </Routes>
        </ToastProvider>
      </div>
    );
  }

  return (
    <div className={`app${dark ? " dark" : ""}${sidebarOpen ? "" : " sidebar-collapsed"}${prefs.reduceMotion ? " reduce-motion" : ""}`}>
      <ToastProvider>
        <CatalogProvider>
          <Sidebar navActive={navActive} />
          <main>
            <Topbar />
            <OfflineBanner />
            <ErrorBoundary resetKey={pathname}>
              <div key={pathname} className="page-fade">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/quiz/:slug?" element={<QuizPage />} />
                <Route path="/categories" element={<Categories />} />
                <Route path="/leaderboard" element={<Leaderboard />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/achievements" element={<Achievements />} />
                <Route path="/friends/:code?" element={<Friends />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
              </div>
            </ErrorBoundary>
          </main>

          <nav className="bottom-nav" aria-label="Mobile navigation">
            {navItems.filter((item) => item.mobile).map((item) => (
              <Link
                key={item.label}
                to={item.path}
                className={navActive === item.label ? "active" : ""}
                aria-current={navActive === item.label ? "page" : undefined}
              >
                <Icon name={item.icon} size={20} />
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>
        </CatalogProvider>
      </ToastProvider>
    </div>
  );
}
