import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password !== confirm) { setError("Passwords do not match."); return; }
    const bytes = new TextEncoder().encode(password).byteLength;
    if (bytes < 12 || bytes > 72) { setError("Use a password between 12 and 72 UTF-8 bytes."); return; }
    setBusy(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password });
      navigate("/", { replace: true });
    } catch (requestError) { setError(requestError.message); }
    finally { setBusy(false); }
  }

  return <main className="auth-page"><section className="auth-panel">
    <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">J<span>.</span></span>JudgeBox</Link>
    <p className="eyebrow">CREATE YOUR ACCOUNT</p><h1>Start with a solution.</h1><p className="muted">A student account gives you a place to submit C++ code and review results.</p>
    <form className="auth-form" onSubmit={submit}>
      <label className="field-group" htmlFor="register-name"><span className="field-label">Full name</span><input id="register-name" autoComplete="name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} required /></label>
      <label className="field-group" htmlFor="register-email"><span className="field-label">Email address</span><input id="register-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
      <label className="field-group" htmlFor="register-password"><span className="field-label">Password <span className="field-hint">12–72 bytes</span></span><input id="register-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
      <label className="field-group" htmlFor="register-confirm"><span className="field-label">Confirm password</span><input id="register-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></label>
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
    </form>
    <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
  </section><aside className="auth-aside"><p className="eyebrow">C++ programming workspace</p><h2>Write code. Get a verdict.</h2><p>JudgeBox connects programming practice with automated evaluation and classroom tools.</p><ul className="auth-feature-list"><li>Practice with published programming problems</li><li>Track submissions and public test results</li><li>Manage problems and analytics as an instructor</li></ul><div className="auth-demo"><p className="demo-label">solution.cpp · C++17</p><pre>{'int main() {\n    // Your next solution.\n    return 0;\n}'}</pre></div></aside></main>;
}
