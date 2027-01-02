import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { problemsApi } from "../api/problems.js";
import { apiUrl } from "../api/client.js";
import { useAuth } from "../context/AuthContext.jsx";
import CodeEditor, { STARTER_CODE } from "../components/CodeEditor.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EvaluationResult from "../components/EvaluationResult.jsx";
import LoadingState from "../components/LoadingState.jsx";
import ProblemSelector from "../components/ProblemSelector.jsx";
import SubmissionStatus from "../components/SubmissionStatus.jsx";
import { useSubmission } from "../hooks/useSubmission.js";
import { useSubmissionPolling } from "../hooks/useSubmissionPolling.js";
import { readDraft, writeDraft } from "../utils/drafts.js";
import { MAX_SOURCE_BYTES, sourceByteLength } from "../utils/validation.js";

function ProblemStatement({ problem }) {
  return <div className="problem-statement">
    <div className="statement-heading"><span className={`difficulty-tag difficulty-${String(problem.difficulty || "").toLowerCase()}`}>{problem.difficulty || "Unspecified"}</span><span>{problem.timeLimitMs ? `${problem.timeLimitMs} ms` : "Judge time limit"} · {problem.memoryLimitBytes ? `${Math.round(problem.memoryLimitBytes / 1048576)} MiB` : "Judge memory limit"}</span></div>
    <h2>{problem.title}</h2><p className="statement-copy">{problem.description}</p>
    {[[ "Input specification", problem.inputSpecification ], ["Output specification", problem.outputSpecification], ["Constraints", problem.constraints]].map(([label, value]) => value && <section key={label}><h3>{label}</h3><p className="statement-copy">{value}</p></section>)}
    {problem.sample && <section className="sample-block"><h3>Sample case</h3><h4>Input</h4><pre>{problem.sample.input || "(empty)"}</pre><h4>Expected output</h4><pre>{problem.sample.output || "(empty)"}</pre></section>}
  </div>;
}

function SolutionForm({ problem, userId, onBusy }) {
  const navigate = useNavigate();
  const [code, setCode] = useState(() => readDraft(userId, problem.id, STARTER_CODE));
  const [saved, setSaved] = useState(null);
  const submission = useSubmission();
  function changeCode(value) { setCode(value); setSaved(writeDraft(userId, problem.id, value)); submission.setError(""); }
  async function submit(event) {
    event.preventDefault();
    onBusy(true);
    try {
      const accepted = await submission.submit({ problemId: problem.id, sourceCode: code, availableProblemIds: [problem.id] });
      if (accepted) navigate(`/submissions/${encodeURIComponent(accepted.id)}`);
    } finally { onBusy(false); }
  }
  return <form className="submission-form" onSubmit={submit}>
    <div className="solution-heading"><div><h2>Code editor</h2><span className="muted">{saved === false ? "Draft storage unavailable" : saved ? "Draft saved in this tab" : "Drafts stay in this tab"}</span></div>
      <button type="button" className="button button-secondary" disabled={submission.submitting} onClick={() => { if (window.confirm("Reset the editor to the starter template?")) changeCode(STARTER_CODE); }}>Reset code</button>
    </div>
    <CodeEditor value={code} onChange={changeCode} disabled={submission.submitting} />
    {submission.error && <p className="notice notice-error" role="alert">{submission.error}</p>}
    <div className="submit-row"><p>Submit to the judge for evaluation against public and hidden tests.</p><button className="button button-primary submit-button" disabled={submission.submitting || !code.trim() || sourceByteLength(code) > MAX_SOURCE_BYTES}>{submission.submitting ? "Sending…" : "Submit solution"}</button></div>
  </form>;
}

function NewSubmission() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("problem");
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    problemsApi.list(user.demo ? {demo:true} : {}, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(data?.problems)) throw new Error("Invalid problem list.");
      setProblems(data.problems);
    }).catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry, user.demo]);
  const problem = (requested ? problems.find(p => p.id === requested) : problems[0]) || null;
  return <main className="page-main submission-workspace">
    <Link className="back-link" to="/">← Problem library</Link>
    <header className="submission-heading"><div><p className="eyebrow">Coding workspace</p><h1>{problem?.title || "New submission"}</h1><p className="lead">Read the task, write your program, and submit it for evaluation.</p></div><Link className="button button-secondary" to="/history">Submission history</Link></header>
    {loading ? <LoadingState label="Preparing the submission workspace…" /> : error ? <ErrorState title="Could not load problems" message={error} onRetry={() => setRetry(v => v + 1)} /> : problems.length === 0 ? <ErrorState title="No published problems" message="Ask your instructor to publish a problem." onRetry={() => setRetry(v => v + 1)} /> :
      <div className="workspace-grid">
        <aside className="problem-panel"><ProblemSelector problems={problems} value={problem?.id || ""} onChange={id => setSearchParams({ problem: id }, { replace: true })} disabled={submitting} />
          {problem ? <ProblemStatement problem={problem} /> : <ErrorState title="Problem unavailable" message="This problem may have been unpublished. Select another problem." />}
        </aside>
        {problem && <SolutionForm key={`${user.id}:${problem.id}`} problem={problem} userId={user.id} onBusy={setSubmitting} />}
      </div>}
  </main>;
}

function JudgeAvailability() {
  const [available,setAvailable] = useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    async function check() {
      try {
        const response=await fetch(apiUrl("/api/health/judge"),{signal:controller.signal});
        if (controller.signal.aborted) return;
        if (response.status===503) setAvailable(false);
        else if(response.ok) {
          const data=await response.json();
          if(!controller.signal.aborted && typeof data.ready==="boolean")setAvailable(data.ready);
        }
      } catch { /* The status poll reports network failures separately. */ }
    }
    void check();
    const timer=setInterval(check,10000);
    return()=>{controller.abort();clearInterval(timer);};
  },[]);
  return available===false ? <p className="notice notice-warn" role="status">The judge daemon is temporarily unavailable. The submitted code is saved; JudgeBox will retry. Ask the administrator to check the judge container if this persists.</p> : null;
}
function ExistingSubmission({ id }) {
  const { status, result, error, loading, polling, retry } = useSubmissionPolling(id);
  const terminal = ["COMPLETED", "FAILED"].includes(status?.status);
  return <main className="page-main result-page">
    <Link className="back-link" to="/history">← Submission history</Link>
    <header className="submission-heading"><div><p className="eyebrow">Submission receipt</p><h1>{terminal ? "Evaluation finished" : "Your code is with the judge."}</h1><p className="lead">{terminal ? "Review the verdict, measured resources and test evidence below." : "Processing the submitted C++ program against the problem's test cases."}</p></div><code className="submission-id">{id}</code></header>
    {loading && !status && <LoadingState label="Checking submission status…" />}
    {status && <SubmissionStatus status={status.status} polling={polling} />}
    {error && <div className="notice notice-error" role="alert">{error} {!polling && <button className="button button-secondary" onClick={retry}>Check again</button>}</div>}
    {error?.includes("session expired") && <Link to="/login">Sign in</Link>}
    {status && !terminal && <JudgeAvailability/>}
    {status && !terminal && <p className="muted progress-copy">{polling ? "Your submission is still being evaluated. This page checks for updates automatically." : "Automatic checks have stopped. Check again to refresh the status."}</p>}
    {terminal && result && <EvaluationResult result={result} />}
    {terminal && !result && !error && <LoadingState label="Loading final result…" />}
    {status && <div className="result-actions"><Link className="button button-secondary" to={`/submissions/${id}/details`}>View submission details</Link><Link className="button button-primary" to={`/submissions/new?problem=${encodeURIComponent(status.problemId)}`}>Back to solution</Link></div>}
  </main>;
}
export default function SubmissionPage() {
  const { id } = useParams();
  return id === "new" ? <NewSubmission /> : <ExistingSubmission key={id} id={id} />;
}
