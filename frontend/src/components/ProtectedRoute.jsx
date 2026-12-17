import { useAuth } from "../context/AuthContext.jsx";
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <main className="page-state" aria-live="polite">Checking your session…</main>;
  if (!user) {
    window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
    return <main className="page-state">Redirecting to login…</main>;
  }
  return children;
}
