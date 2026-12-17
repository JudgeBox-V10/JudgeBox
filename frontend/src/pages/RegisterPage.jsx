import { useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
export default function RegisterPage() {
  const { register } = useAuth();
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError("");
    if (password !== confirm) { setError("Passwords do not match."); return; }
    if (new TextEncoder().encode(password).length > 72) { setError("Password must be 72 bytes or fewer."); return; }
    setBusy(true);
    try { await register({ name: name.trim(), email: email.trim(), password }); window.location.replace("/"); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-shell"><section className="auth-card">
    <a className="brand" href="/">JudgeBox</a><p className="eyebrow">STUDENT PORTAL</p>
    <h1>Create your account</h1><p className="muted">Register to submit solutions and track evaluation results.</p>
    <form onSubmit={submit}>
      <label htmlFor="register-name">Full name</label>
      <input id="register-name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={80} required />
      <label htmlFor="register-email">Email</label>
      <input id="register-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" maxLength={254} required />
      <label htmlFor="register-password">Password</label>
      <input id="register-password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" minLength={12} required />
      <label htmlFor="register-confirm">Confirm password</label>
      <input id="register-confirm" type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" minLength={12} required />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button" disabled={busy}>{busy ? "Creating account…" : "Create account"}</button>
    </form>
    <p className="auth-switch">Already registered? <a href="/login">Sign in</a></p>
  </section></main>;
}
