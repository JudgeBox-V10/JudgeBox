import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { problemsApi } from "../api/problems.js";
import CodeEditor, { STARTER_CODE } from "../components/CodeEditor.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EvaluationResult from "../components/EvaluationResult.jsx";
import LoadingState from "../components/LoadingState.jsx";
import ProblemSelector from "../components/ProblemSelector.jsx";
import SubmissionStatus from "../components/SubmissionStatus.jsx";
import { useSubmission } from "../hooks/useSubmission.js";
import { useSubmissionPolling } from "../hooks/useSubmissionPolling.js";

function NewSubmission() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [problems, setProblems] = useState([]);
  const [problemId, setProblemId] = useState(searchParams.get("problem") || "");
  const [sourceCode, setSourceCode] = useState(STARTER_CODE);
  const [loading, setLoading] = useState(true);
  const [problemError, setProblemError] = useState("");
  const submission = useSubmission();

  useEffect(() => {
    const controller = new AbortController();
    problemsApi.list({ signal: controller.signal }).then((data) => {
      const rows = Array.isArray(data?.problems) ? data.problems : [];
      setProblems(rows);
      const requested = searchParams.get("problem");
      setProblemId(rows.some((item) => item.id === requested) ? requested : rows[0]?.id || "");
    }).catch((error) => { if (!controller.signal.aborted) setProblemError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [searchParams]);

  const problem = useMemo(() => problems.find((item) => item.id === problemId) || null, [problems, problemId]);
  async function submit(event) {
    event.preventDefault();
    const accepted = await submission.submit({ problemId, sourceCode, availableProblemIds: problems.map((item) => item.id) });
    if (accepted) navigate(`/submissions/${encodeURIComponent(accepted.id)}`);
  }

  if (loading) return <LoadingState label="Preparing the submission workspace…" />;
  if (problemError) return <main className="page-main"><Link className="back-link" to="/">← Workspace</Link><ErrorState title="Could not load problems" message={problemError} /></main>;
  if (problems.length === 0) return <main className="page-main"><Link className="back-link" to="/">← Workspace</Link><p>No problem is available to submit yet.</p></main>;

  return <main className="page-main submission-workspace">
    <Link className="back-link" to="/">← Back to problems</Link>
    <section className="submission-heading"><div><p className="eyebrow">NEW SUBMISSION</p><h1>Work through the problem.</h1><p className="lead">Select a challenge and enter a complete C++17 program.</p></div><span className="language-tag">C++17</span></section>
    <div className="workspace-grid">
      <aside className="problem-panel">
        <ProblemSelector problems={problems} value={problemId} onChange={setProblemId} disabled={submission.submitting} />
        {problem && <><div className="problem-statement"><p className="eyebrow">PROBLEM STATEMENT</p><h2>{problem.title}</h2><p className="statement-copy">{problem.description}</p>
          {problem.statement && <div className="statement-copy">{problem.statement}</div>}
          {problem.constraints && <><h3>Constraints</h3><p className="statement-copy">{problem.constraints}</p></>}
        </div>
        {problem.sample && <div className="sample-block"><p className="eyebrow">SAMPLE CASE</p><h3>Input</h3><pre>{problem.sample.input}</pre><h3>Output</h3><pre>{problem.sample.output}</pre></div>}
        <div className="limits-note"><span aria-hidden="true">◷</span><p>Time limit <strong>{problem.timeLimitMs ? `${problem.timeLimitMs} ms` : "set by judge"}</strong></p><span aria-hidden="true">◇</span><p>Memory <strong>{problem.memoryLimitBytes ? `${Math.round(Number(problem.memoryLimitBytes) / (1024 * 1024))} MiB` : "set by judge"}</strong></p></div></>}
      </aside>
      <form className="submission-form" onSubmit={submit}>
        <CodeEditor value={sourceCode} onChange={setSourceCode} disabled={submission.submitting} />
        {submission.error && <p className="notice notice-error" role="alert">{submission.error}</p>}
        <div className="submit-row"><p>Only your source code and selected problem are sent. Test data stays on the server.</p><button className="button button-primary submit-button" disabled={submission.submitting || !problemId}>{submission.submitting ? <><span className="button-spinner" aria-hidden="true" /> Sending…</> : "Submit solution"}</button></div>
      </form>
    </div>
  </main>;
}

function ExistingSubmission({ id }) {
  const { status, result, error, loading, polling } = useSubmissionPolling(id);
  return <main className="page-main result-page"><Link className="back-link" to="/">← Back to workspace</Link>
    <section className="submission-heading"><div><p className="eyebrow">SUBMISSION RECEIPT</p><h1>Your code is with the judge.</h1><p className="lead">Lifecycle and evaluation verdict are reported separately.</p></div><code className="submission-id">{id}</code></section>
    {loading && !status && <LoadingState label="Checking submission status…" />}
    {status && <SubmissionStatus status={status.status} polling={polling} />}
    {error && <p className={`notice ${status ? "notice-warn" : "notice-error"}`} role="status">{error}{error.includes("session expired") && <> <Link to="/login">Sign in</Link></>}</p>}
    {status && !["COMPLETED", "FAILED"].includes(status.status) && <p className="muted progress-copy">Your submission is still being evaluated. This page checks for updates automatically.</p>}
    {status && ["COMPLETED", "FAILED"].includes(status.status) && result && <EvaluationResult result={result} />}
    {status && ["COMPLETED", "FAILED"].includes(status.status) && !result && !error && <p className="muted">Final result is unavailable.</p>}
  </main>;
}

export default function SubmissionPage() {
  const { id } = useParams();
  return id === "new" ? <NewSubmission /> : <ExistingSubmission id={id} />;
}
