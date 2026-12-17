import { AuthProvider, useAuth } from "./context/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import SubmissionPage from "./pages/SubmissionPage.jsx";
function Dashboard() {
  const { user, logout, sessionError } = useAuth();
  async function signOut() { try { await logout(); window.location.replace("/login"); } catch { window.alert("Logout could not be confirmed. Please try again."); } }
  return <main className="dashboard"><header className="topbar"><a className="brand" href="/">JudgeBox</a><div><span>{user?.name}</span><button className="text-button" onClick={signOut}>Log out</button></div></header>
    <section className="welcome"><p className="eyebrow">STUDENT WORKSPACE</p><h1>Good to see you, {user?.name?.split(" ")[0]}.</h1><p className="muted">Your JudgeBox account is ready. Open a submission to review its status and result.</p>{sessionError && <p className="form-error" role="alert">{sessionError}</p>}
      <div className="empty-state"><h2>Submission status</h2><p>Use a submission ID to view its current lifecycle status and evaluation result.</p><form className="lookup-form" onSubmit={e => { e.preventDefault(); const id = new FormData(e.currentTarget).get("submissionId"); window.location.assign(`/submissions/${encodeURIComponent(id)}`); }}><label htmlFor="submission-id">Submission ID</label><input id="submission-id" name="submissionId" type="text" required pattern="[0-9a-fA-F-]{36}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" /><button className="primary-button">View submission</button></form></div>
    </section></main>;
}
function RouteView() {
  const path = window.location.pathname;
  if (path === "/login") return <LoginPage />;
  if (path === "/register") return <RegisterPage />;
  if (path.startsWith("/submissions/")) return <ProtectedRoute><SubmissionPage /></ProtectedRoute>;
  if (path === "/") return <ProtectedRoute><Dashboard /></ProtectedRoute>;
  return <main className="page-state"><h1>Page not found</h1><a href="/">Return home</a></main>;
}
export default function App() { return <AuthProvider><RouteView /></AuthProvider>; }
