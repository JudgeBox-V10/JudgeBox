import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { problemsApi } from "../api/problems.js";
import EmptyState from "../components/EmptyState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import LoadingState from "../components/LoadingState.jsx";

const difficulties = ["Easy", "Medium", "Hard"];
function Difficulty({ value }) {
  return <span className={`difficulty-tag difficulty-${String(value || "").toLowerCase()}`}>{value || "Unspecified"}</span>;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const instructor = user.role === "instructor";
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    problemsApi.list(instructor ? { management: true } : user.demo ? { demo:true } : {}, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.problems)) throw new Error("The backend returned an invalid problem list.");
      setProblems(data.problems.filter((p) => typeof p.id === "string" && typeof p.title === "string"));
    }).catch((err) => { if (!controller.signal.aborted) setError(err.message || "Problems could not be loaded."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, instructor, user.demo]);
  const filtered = useMemo(() => problems.filter(p => (!difficulty || p.difficulty === difficulty) &&
    `${p.title} ${p.description || ""}`.toLowerCase().includes(search.trim().toLowerCase())), [problems, difficulty, search]);
  const stats = instructor
    ? [["Your problems", problems.length], ["Drafts", problems.filter(p => p.status === "DRAFT").length], ["Published", problems.filter(p => p.status === "PUBLISHED").length]]
    : [["Available problems", problems.length], ["Easy", problems.filter(p => p.difficulty === "Easy").length], ["Medium / hard", problems.filter(p => ["Medium", "Hard"].includes(p.difficulty)).length]];
  return <main className="page-main dashboard-page">
    <header className="hero-row dashboard-heading"><div><p className="eyebrow">{instructor ? "Instructor workspace" : "Practice workspace"}</p><h1>{instructor ? "Manage your classroom" : "What will you solve today?"}</h1><p className="lead">{instructor ? "Prepare programming challenges, manage evaluations and monitor student progress." : "Browse programming challenges and submit your C++ solutions."}</p></div>{instructor && <Link to="/problems?create=1" className="button button-primary">Create problem +</Link>}</header>
    <div className="dashboard-stats">{stats.map(([label, value]) => <section key={label} className="dashboard-stat"><span>{label}</span><strong>{loading || error ? "—" : value}</strong></section>)}</div>
    {instructor ? <div className="dashboard-actions">
      <Link to="/problems" className="action-card"><span className="action-icon" aria-hidden="true">▤</span><h2>Problem management</h2><p>Create drafts, add test cases and publish challenges.</p><strong>Open problem management →</strong></Link>
      <Link to="/instructor/submissions" className="action-card"><span className="action-icon" aria-hidden="true">✓</span><h2>Submission review</h2><p>Inspect student code, test results and verdicts for your problems.</p><strong>Review submissions →</strong></Link><Link to="/analytics" className="action-card"><span className="action-icon" aria-hidden="true">▥</span><h2>Instructor analytics</h2><p>View student performance, submission activity and verdicts.</p><strong>View analytics →</strong></Link>
    </div> : <section className="catalogue" aria-labelledby="problem-heading">
      <div className="section-heading"><div><h2 id="problem-heading">Problem library</h2><p className="muted">Choose a challenge to open the coding workspace.</p></div><span className="count-chip">{loading || error ? "—" : filtered.length} problems</span></div>
      <div className="catalogue-controls"><label className="field-group"><span className="sr-only">Search problems</span><input type="search" placeholder="Search problems…" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="field-group"><span className="sr-only">Difficulty</span><select value={difficulty} onChange={e => setDifficulty(e.target.value)}><option value="">All difficulties</option>{difficulties.map(d => <option key={d}>{d}</option>)}</select></label><button className="button button-secondary" onClick={() => { setSearch(""); setDifficulty(""); }} disabled={!search && !difficulty}>Clear filters</button></div>
      {loading ? <LoadingState label="Loading available problems…" /> : error ? null : problems.length === 0 ? <EmptyState title="No problems yet">No published problems are available. Ask your instructor to publish a challenge.</EmptyState> : filtered.length === 0 ? <EmptyState title="No matching problems">Try another search or difficulty.</EmptyState> : <div className="catalogue-table-wrap"><table className="catalogue-table"><thead><tr><th scope="col">Problem</th><th scope="col">Difficulty</th><th scope="col">Time limit</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead><tbody>{filtered.map(problem => <tr key={problem.id}><th scope="row"><Link to={`/submissions/new?problem=${encodeURIComponent(problem.id)}`}>{problem.title}</Link><p>{problem.description}</p></th><td><Difficulty value={problem.difficulty} /></td><td>{problem.timeLimitMs ? `${problem.timeLimitMs} ms` : "—"}</td><td><Link className="button button-secondary" to={`/submissions/new?problem=${encodeURIComponent(problem.id)}`} aria-label={`Solve ${problem.title}`}>Solve →</Link></td></tr>)}</tbody></table></div>}
    </section>}
    {error && <ErrorState title="Problems are unavailable" message={error} onRetry={() => setAttempt(v => v + 1)} />}
    {!instructor && <div className="dashboard-actions"><Link to="/history" className="action-card"><h2>Submission history</h2><p>Review results and revisit your previous solutions.</p><strong>View history →</strong></Link>{!user.demo && <Link to="/leaderboard" className="action-card"><h2>Leaderboard</h2><p>See your ranking and acceptance rate.</p><strong>View rankings →</strong></Link>}</div>}
  </main>;
}
