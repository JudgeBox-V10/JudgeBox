import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function LoginPage() {
  const { login, sessionError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login({ email: email.trim(), password });
      navigate(location.state?.from || "/", { replace: true });
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  return <main className="auth-page"><section className="auth-panel">
    <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">J<span>.</span></span>JudgeBox</Link>
    <p className="eyebrow">ACCOUNT ACCESS</p><h1>Welcome back.</h1><p className="muted">Sign in to your student or instructor workspace.</p>
    {sessionError && <p className="notice notice-error" role="alert">{sessionError}</p>}
    <form className="auth-form" onSubmit={submit}>
      <label className="field-group" htmlFor="login-email"><span className="field-label">Email address</span><input id="login-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label className="field-group" htmlFor="login-password"><span className="field-label">Password</span><input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p className="auth-switch">New to JudgeBox? <Link to="/register">Create an account</Link></p>
  </section><aside className="auth-aside"><p className="eyebrow">C++ programming workspace</p><h2>Write code. Get a verdict.</h2><p>JudgeBox connects programming practice with automated evaluation and classroom tools.</p><ul className="auth-feature-list"><li>Practice with published programming problems</li><li>Track submissions and public test results</li><li>Manage problems and analytics as an instructor</li></ul><div className="auth-demo"><p className="demo-label">solution.cpp · C++17</p><pre>{'int main() {\n    // Your next solution.\n    return 0;\n}'}</pre></div></aside></main>;
}
