import { Link, useNavigate } from "react-router-dom";
import { Icon } from "@/components/Icon";
import MenuBars from "@/components/MenuBars";
import { useApp } from "@/context/AppContext";
import { navItems } from "@/utils/nav";

export default function Sidebar({ navActive }) {
  const { sidebarOpen, setSidebarOpen, name, initials, level, streak, account } = useApp();
  const navigate = useNavigate();
  return (
    <aside className="sidebar" id="app-sidebar" inert={!sidebarOpen}>
      <div className="sidebar-head">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="bolt" size={20} filled />
          </span>
          <span>
            Quizbolt<span className="brand-dot">.</span>
          </span>
        </div>
        <button className="round-btn menu-toggle is-open sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close menu">
          <MenuBars />
        </button>
      </div>
      <nav className="side-nav" aria-label="Main navigation">
        <p className="nav-label">MENU</p>
        {navItems.map((item) => (
          <Link
            key={item.label}
            to={item.path}
            className={navActive === item.label ? "nav-item active" : "nav-item"}
            aria-current={navActive === item.label ? "page" : undefined}
          >
            <Icon name={item.icon} size={19} />
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
      <div className="streak-card">
        <div className="streak-icon">🔥</div>
        <div>
          <strong>{streak > 0 ? `${streak} day streak!` : "No streak yet"}</strong>
          <p>{streak > 0 ? "Keep it going" : "Play a quiz to start one"}</p>
        </div>
      </div>
      <div className="sidebar-footer">
        <button className="profile-mini" onClick={() => navigate(account ? "/profile" : "/login")} aria-label={account ? "Open your profile" : "Sign in"}>
          <span className="avatar avatar-j">{initials}</span>
          <span>
            <strong>{name}</strong>
            <small>{account ? `Level ${level}` : "Sign in to play"}</small>
          </span>
          <span className="more">•••</span>
        </button>
      </div>
    </aside>
  );
}
