import { useEffect, useState } from "react";
import { submissionApi } from "../api/auth.js";
import { useAuth } from "../context/AuthContext.jsx";
export default function SubmissionPage() {
  const { user, logout } = useAuth();
  const id = window.location.pathname.split("/")[2];
  const [status, setStatus] = useState(null); const [result, setResult] = useState(null);
  const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [s, r] = await Promise.all([submissionApi.status(id), submissionApi.result(id)]);
        if (active) { setStatus(s.submission); setResult(r.result); setError(""); }
      } catch (err) {
        if (active) { setError(err.status === 401 ? "Your session expired. Please sign in again." : err.message); if (err.status === 401) window.location.replace("/login"); }
      } finally { if (active) setLoading(false); }
    }
    load();
    return () => { active = false; };
  }, [id]);
  async function signOut() { try { await logout(); window.location.replace("/login"); } catch (err) { setError(err.message); } }
  return <main className="dashboard">
    <header className="topbar"><a className="brand" href="/">JudgeBox</a><div><span>{user?.name}</span><button className="text-button" onClick={signOut}>Log out</button></div></header>
    <section className="result-panel"><a href="/" className="back-link">← Dashboard</a><h1>Submission details</h1>
      {loading && <p className="muted">Loading submission…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {status && <><div className="status-row"><span>Lifecycle status</span><strong>{status.status}</strong></div>
        <div className="status-row"><span>Verdict</span><strong>{status.verdict || "Pending"}</strong></div>
        <div className="status-row"><span>Submission ID</span><code>{status.id}</code></div>
      </>}
      {result?.pending && <p className="muted">Evaluation is still in progress. Refresh this page to check again.</p>}
      {result && !result.pending && <><h2>Evaluation summary</h2>
        <div className="metrics"><div><strong>{result.summary.passedTests}/{result.summary.totalTests}</strong><span>Tests passed</span></div>
          <div><strong>{result.summary.maxExecutionTimeMs ?? "—"} ms</strong><span>Max execution time</span></div>
          <div><strong>{result.summary.maxMemoryBytes == null ? "—" : `${(result.summary.maxMemoryBytes / 1024).toFixed(1)} KB`}</strong><span>Max memory</span></div></div>
        <h2>Test results</h2><ul className="test-list">{result.testResults.map(item => <li key={item.test}><span>Test {item.test}</span><strong>{item.verdict}</strong><span>{item.executionTimeMs ?? "—"} ms</span></li>)}</ul>
      </>}
    </section>
  </main>;
}
