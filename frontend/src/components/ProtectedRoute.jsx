import { useEffect } from "react";
import { useAuth } from "../context/AuthContext.jsx";
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && !user) window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [loading, user]);
  if (loading) return <main className="page-state" aria-live="polite">Checking your session…</main>;
  if (!user) return <main className="page-state">Redirecting to login…</main>;
  return children;
}
