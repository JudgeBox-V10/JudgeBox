import { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
export default function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await login({ email: email.trim(), password });
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.replace(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-shell"><section className="auth-card">
    <a className="brand" href="/">JudgeBox</a><p className="eyebrow">STUDENT PORTAL</p>
    <h1>Welcome back</h1><p className="muted">Sign in to view your submissions and results.</p>
    <form onSubmit={submit}>
      <label htmlFor="login-email">Email</label>
      <input id="login-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={254} required />
      <label htmlFor="login-password">Password</label>
      <input id="login-password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p className="auth-switch">New to JudgeBox? <a href="/register">Create an account</a></p>
  </section></main>;
}
