import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import "./AppLayout.css";

const studentLinks = [
  ["/", "Workspace", "▦"],
  ["/history", "Submission history", "◷"],
  ["/leaderboard", "Leaderboard", "≡"],
];
const instructorLinks = [
  ["/", "Workspace", "▦"],
  ["/problems", "Problem management", "▤"],
  ["/instructor/submissions", "Submission review", "✓"],
  ["/analytics", "Analytics", "▥"],
];

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const instructor = user.role === "instructor";
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await logout(); navigate("/login", { replace: true }); }
    catch { setError("Logout could not be confirmed. Please try again."); }
    finally { setBusy(false); }
  }
  return <div className="app-frame">
    <a className="skip-link" href="#workspace-content">Skip to content</a>
    <aside className="sidebar">
      <NavLink className="brand" to="/" aria-label="JudgeBox home"><span className="brand-mark" aria-hidden="true">J<span>.</span></span>JudgeBox</NavLink>
      <div className="sidebar-content">
        <span className="nav-label">{user.demo ? "Demo " : ""}{instructor ? "Instructor" : "Student"} workspace</span>
        <nav className="top-nav" aria-label={instructor ? "Instructor navigation" : "Main navigation"}>
          {(instructor ? instructorLinks : user.demo ? studentLinks.filter(([to]) => to !== "/leaderboard") : studentLinks).map(([to, label, icon]) =>
            <NavLink key={to} to={to} end={to === "/"} className={({isActive}) => isActive ? "active" : ""}><span className="nav-icon" aria-hidden="true">{icon}</span>{label}</NavLink>)}
        </nav>
      </div>
      <div className="account-area">
        <span className="avatar" aria-hidden="true">{user.name?.trim().charAt(0).toUpperCase() || "J"}</span>
        <div className="account-info"><strong className="account-name">{user.name}</strong><span>{user.demo ? "Demo account" : instructor ? "Instructor" : "Student"}</span></div>
        <button className="button button-quiet logout" onClick={signOut} disabled={busy}>{busy ? "Signing out…" : user.demo ? "Exit demo" : "Log out"}</button>
      </div>
    </aside>
    <div className="app-body" id="workspace-content" tabIndex={-1}>
      {user.demo && <div className="demo-banner"><strong>Local demo · {instructor ? "Instructor" : "Guest student"}</strong><span>{instructor ? "Manage demonstration problems and review guest submissions." : "Solve demo problems without a permanent account."}</span></div>}
      {error && <p className="notice notice-error layout-notice" role="alert">{error}</p>}
      <Outlet />
      <footer className="site-footer"><span>JudgeBox · C++17 evaluation workspace</span><span>Powered by the JudgeBox daemon</span></footer>
    </div>
  </div>;
}
