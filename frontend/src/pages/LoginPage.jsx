import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { authApi } from "../api/auth.js";

export default function LoginPage({ instructor = false }) {
  const { login, startDemo, sessionError } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoEnabled, setDemoEnabled] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    authApi.demoStatus({ signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setDemoEnabled(data?.enabled === true);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError(""); setBusy(true);
    try {
      await login({ email: email.trim(), password, ...(instructor ? { expectedRole: "instructor" } : {}) });
      navigate(location.state?.from || "/", { replace: true });
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }
  async function demo(role) {
    if (busy) return;
    setBusy(true); setError("");
    try { await startDemo(role); navigate("/", { replace: true }); }
    catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  return <main className="auth-page"><section className="auth-panel access-panel">
    <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">J<span>.</span></span>JudgeBox</Link>
    <nav className="access-tabs" aria-label="Account access"><Link className={!instructor ? "selected" : ""} to="/login">Student sign-in</Link><Link className={instructor ? "selected" : ""} to="/instructor/login">Instructor sign-in</Link></nav>
    <h1>{instructor ? "Instructor portal" : "Welcome back."}</h1>
    <p className="muted">{instructor ? "Manage programming problems, test cases and student submissions." : "Sign in to practice problems and review your evaluations."}</p>
    {sessionError && <p className="notice notice-error" role="alert">{sessionError}</p>}
    <form className="auth-form" onSubmit={submit}>
      <label className="field-group" htmlFor="login-email"><span className="field-label">Email address</span><input id="login-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} required /></label>
      <label className="field-group" htmlFor="login-password"><span className="field-label">Password</span><input id="login-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Please wait…" : instructor ? "Sign in as instructor" : "Sign in"}</button>
    </form>
    {!instructor && <p className="auth-switch">New to JudgeBox? <Link to="/register">Create an account</Link></p>}
    {demoEnabled && <section className="demo-access" aria-label="Local demonstration">
      <div className="demo-access-title"><span className="demo-dot" aria-hidden="true"/><h2>Local demonstration</h2></div><p>No email or password needed. Practice and manage the demo problem set separately from regular accounts.</p>
      <button className="button button-secondary button-wide" disabled={busy} onClick={() => demo("student")}>Continue as guest student →</button>
      <button className="button button-secondary button-wide" disabled={busy} onClick={() => demo("instructor")}>Open demo instructor workspace →</button>
    </section>}
  </section><aside className="auth-aside"><p className="eyebrow">{instructor ? "Instructor control center" : "C++ programming workspace"}</p><h2>{instructor ? "Teach. Evaluate. Improve." : "Write code. Get a verdict."}</h2><p>{instructor ? "Create coding exercises, define hidden test cases and review the judge's results for every submission to your problems." : "Choose a beginner challenge, write a program and get feedback from the real JudgeBox evaluator."}</p><ul className="auth-feature-list">{(instructor ? ["Create and publish programming problems","Manage public and hidden test cases","Review submitted code, verdicts and analytics"] : ["Practice with published programming problems","Track submissions and public test results","See your progress across attempts"]).map(text => <li key={text}>{text}</li>)}</ul><div className="auth-demo"><p className="demo-label">solution.cpp · C++17</p><pre>{'int main() {\n    // Your next solution.\n    return 0;\n}'}</pre></div></aside></main>;
}
