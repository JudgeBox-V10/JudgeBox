import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { problemsApi } from "../api/problems.js";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import LoadingState from "../components/LoadingState.jsx";

export default function DashboardPage() {
  const location = useLocation();
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    problemsApi.list({ signal: controller.signal }).then((data) => {
      const rows = Array.isArray(data?.problems) ? data.problems : [];
      setProblems(rows.filter((problem) => typeof problem.id === "string" && typeof problem.title === "string"));
      setError("");
    }).catch((requestError) => {
      if (!controller.signal.aborted) setError(requestError.message || "Problems could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);

  if (loading) return <LoadingState label="Loading available problems…" />;
  return <main className="page-main">
    <section className="hero-row"><div><p className="eyebrow">STUDENT WORKSPACE</p><h1>What will you solve today?</h1><p className="lead">Choose a problem, write your C++ solution, and let the judge evaluate it.</p></div><div className="hero-badge"><span>LANGUAGE</span><strong>C++17</strong></div></section>
    {location.state?.notice && <p className="notice notice-error" role="alert">{location.state.notice}</p>}
    {error ? <ErrorState title="Problems are unavailable" message={error} onRetry={() => setAttempt((value) => value + 1)} /> : problems.length === 0 ? <EmptyState title="No problems yet">There are no public problems available right now. Check back after the problem set is published.</EmptyState> : <section aria-labelledby="problem-heading">
      <div className="section-heading"><div><p className="eyebrow">PICK A CHALLENGE</p><h2 id="problem-heading">Available problems</h2></div><span className="count-chip">{problems.length} {problems.length === 1 ? "problem" : "problems"}</span></div>
      <div className="problem-grid">{problems.map((problem, index) => <article className="problem-card" key={problem.id}>
        <div className="problem-number">{String(index + 1).padStart(2, "0")}</div><div className="problem-content"><div className="problem-meta"><span className="difficulty-tag">STARTER</span><span>{problem.timeLimitMs ? `${problem.timeLimitMs} ms` : "C++"}</span></div><h3>{problem.title}</h3><p>{problem.description}</p>
          {problem.sample && <div className="sample-preview"><div><span>Sample input</span><code>{problem.sample.input || "(empty)"}</code></div><div><span>Sample output</span><code>{problem.sample.output || "(empty)"}</code></div></div>}
          <Link className="button button-secondary" to={`/submissions/new?problem=${encodeURIComponent(problem.id)}`}>Open problem <span aria-hidden="true">→</span></Link>
        </div>
      </article>)}</div>
    </section>}
  </main>;
}
