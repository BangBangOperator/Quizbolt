import { Icon } from "@/components/Icon";
import MenuBars from "@/components/MenuBars";
import Notifications from "@/components/Notifications";
import { useApp } from "@/context/AppContext";
import { useCategorySearch } from "@/hooks/useNavigation";

export default function Topbar() {
  const { dark, setDark, sidebarOpen, setSidebarOpen, initials } = useApp();
  const { query, setQuery, inRound } = useCategorySearch();
  return (
    <header className="topbar">
      <div className="mobile-brand brand">
        <span className="brand-mark">
          <Icon name="bolt" size={17} filled />
        </span>
        <span>
          Quizbolt<span className="brand-dot">.</span>
        </span>
      </div>
      <div className="topbar-left">
        <button
          className="round-btn menu-toggle topbar-toggle"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open menu"
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
          tabIndex={sidebarOpen ? -1 : 0}
        >
          <MenuBars />
        </button>
        <label className={`search${inRound ? " is-disabled" : ""}`}>
          <Icon name="search" size={20} />
          <input
            type="search"
            aria-label="Search categories"
            placeholder={inRound ? "Finish your quiz to search" : "Search topics or questions..."}
            disabled={inRound}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && query && setQuery("")}
          />
        </label>
      </div>
      <div className="header-actions">
        <button className="round-btn theme-toggle" onClick={() => setDark(!dark)} aria-label={`Switch to ${dark ? "light" : "dark"} theme`}>
          <Icon name={dark ? "sun" : "moon"} size={19} />
        </button>
        <Notifications />
        <span className="avatar avatar-j mobile-avatar">{initials}</span>
      </div>
    </header>
  );
}
