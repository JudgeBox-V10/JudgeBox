import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  async function signOut() {
    try { await logout(); navigate("/login", { replace: true }); }
    catch { navigate("/", { state: { notice: "Logout could not be confirmed. Please try again." } }); }
  }
  return <div className="app-frame">
    <header className="topbar">
      <NavLink className="brand" to="/" aria-label="JudgeBox home"><span className="brand-mark" aria-hidden="true">J</span>JudgeBox</NavLink>
      <nav className="top-nav" aria-label="Main navigation"><NavLink to="/" end>Workspace</NavLink>{user?.role === "instructor" && <NavLink to="/problems">Problem management</NavLink>}</nav>
      <div className="account-area"><span className="account-name">{user?.name}</span><button className="button button-quiet" onClick={signOut}>Log out</button></div>
    </header>
    <Outlet />
    <footer className="site-footer"><span>JudgeBox · C++ evaluation workspace</span><span>Results are produced by the JudgeBox daemon</span></footer>
  </div>;
}
