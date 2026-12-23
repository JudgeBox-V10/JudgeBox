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
    <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">J</span>JudgeBox</Link>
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
  </section><aside className="auth-aside"><div className="aside-orbit" aria-hidden="true"><span>01</span><span>02</span><span>03</span></div><p className="eyebrow">BUILT FOR LEARNING</p><h2>Make each run count.</h2><p>JudgeBox keeps private tests on the server and returns only the public evaluation summary.</p></aside></main>;
}
