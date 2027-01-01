import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { problemsApi } from "../api/problems.js";
import { instructorApi } from "../api/instructor.js";
import LoadingState from "../components/LoadingState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EmptyState from "../components/EmptyState.jsx";
import EvaluationResult from "../components/EvaluationResult.jsx";

const verdicts = {AC:"Accepted",WA:"Wrong answer",CE:"Compilation error",TLE:"Time limit exceeded",RE:"Runtime error",IE:"Internal error"};
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleString() : "—";

function Verdict({ submission }) {
  return <span className={`verdict-pill verdict-${String(submission.verdict || "pending").toLowerCase()}`}>{verdicts[submission.verdict] || submission.status}</span>;
}

function ReviewList() {
  const [problems, setProblems] = useState([]);
  const [filters, setFilters] = useState({ problemId:"", verdict:"", status:"", student:"", page:1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [problemError, setProblemError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    problemsApi.list({ management:true }, { signal:c.signal }).then(result => { if (!c.signal.aborted) { setProblems(result.problems); setProblemError(""); } }).catch(err => { if (!c.signal.aborted) setProblemError(err.message); });
    return () => c.abort();
  }, [refresh]);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true); setError(""); setData(null);
    instructorApi.submissions({ ...filters, signal:c.signal }).then(result => { if (!c.signal.aborted) setData(result); }).catch(err => { if (!c.signal.aborted) setError(err.message); }).finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [filters,refresh]);
  function filter(field,value) { setFilters(current => ({ ...current,[field]:value,page:1 })); }
  return <main className="page-main">
    <header className="hero-row"><div><p className="eyebrow">Instructor workspace</p><h1>Submission review</h1><p className="lead">Inspect the code and automated evaluation of submissions to your problems.</p></div><button className="button button-secondary" disabled={loading} onClick={() => setRefresh(v=>v+1)}>Refresh submissions</button></header>
    <section className="catalogue"><div className="review-filters">
      <label className="field-group"><span className="field-label">Student name</span><input type="search" value={filters.student} placeholder="Search students" maxLength={80} onChange={e=>filter("student",e.target.value)}/></label>
      <label className="field-group"><span className="field-label">Problem</span><select value={filters.problemId} onChange={e=>filter("problemId",e.target.value)}><option value="">All problems</option>{problems.map(p=><option value={p.id} key={p.id}>{p.title}</option>)}</select></label>
      <label className="field-group"><span className="field-label">Verdict</span><select value={filters.verdict} onChange={e=>filter("verdict",e.target.value)}><option value="">All verdicts</option>{Object.entries(verdicts).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label className="field-group"><span className="field-label">Status</span><select value={filters.status} onChange={e=>filter("status",e.target.value)}><option value="">All statuses</option>{["QUEUED","COMPILING","RUNNING","COMPLETED","FAILED"].map(s=><option key={s}>{s}</option>)}</select></label>
    </div>{problemError && <p className="notice notice-warn">Problem filter unavailable: {problemError}</p>}
      {loading ? <LoadingState label="Loading submissions…" /> : error ? <ErrorState title="Could not load submissions" message={error} onRetry={()=>setRefresh(v=>v+1)} /> : !data?.submissions?.length ? <EmptyState title="No matching submissions">Students or guests must submit solutions to your published problems before results appear here.</EmptyState> :
      <div className="catalogue-table-wrap" role="region" aria-label="Submissions" tabIndex={0}><table className="review-table"><thead><tr><th scope="col">Student</th><th scope="col">Problem</th><th scope="col">Verdict</th><th scope="col">Submitted</th><th scope="col">Action</th></tr></thead><tbody>{data.submissions.map(s=><tr key={s.id}><th scope="row">{s.studentName}</th><td>{s.problemTitle}</td><td><Verdict submission={s} /></td><td>{date(s.submittedAt)}</td><td><Link className="button button-secondary" to={`/instructor/submissions/${s.id}`}>Review code →</Link></td></tr>)}</tbody></table></div>}
      <nav className="history-pagination" aria-label="Submission review pages"><button className="button button-secondary" disabled={loading||filters.page<=1} onClick={()=>setFilters(f=>({...f,page:f.page-1}))}>Previous</button><span>Page {filters.page} of {Math.max(1,data?.pagination?.totalPages||1)}</span><button className="button button-secondary" disabled={loading||filters.page>=(data?.pagination?.totalPages||1)} onClick={()=>setFilters(f=>({...f,page:f.page+1}))}>Next</button></nav>
    </section>
  </main>;
}

function ReviewDetail({ id }) {
  const [data,setData] = useState(null);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  const [refresh,setRefresh] = useState(0);
  useEffect(()=>{
    const c=new AbortController();
    setLoading(true);setError("");setData(null);
    instructorApi.detail(id,{signal:c.signal}).then(r=>{if(!c.signal.aborted)setData(r.submission);}).catch(err=>{if(!c.signal.aborted)setError(err.message);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
    return ()=>c.abort();
  },[id,refresh]);
  return <main className="page-main"><Link to="/instructor/submissions" className="back-link">← Submission review</Link>
    {loading ? <LoadingState label="Loading submission…" /> : error || !data ? <ErrorState title="Submission unavailable" message={error||"Submission not found."} onRetry={()=>setRefresh(v=>v+1)}/> : <>
      <header className="hero-row"><div><p className="eyebrow">Evaluation review</p><h1>{data.problemTitle}</h1><p className="lead">{data.studentName} · {date(data.submittedAt)}</p><Verdict submission={data}/></div><button className="button button-secondary" onClick={()=>setRefresh(v=>v+1)}>Refresh result</button></header>
      {data.status==="COMPLETED"||data.status==="FAILED" ? <EvaluationResult result={{pending:false,submission:data,summary:data.summary,testResults:data.testResults}} instructor/> : <p className="notice notice-warn">Evaluation is not finished yet. Refresh to check again.</p>}
      <section className="history-results"><h2>Submitted source code</h2><pre><code>{data.sourceCode}</code></pre></section>

    </>}
  </main>;
}

export default function InstructorSubmissionsPage() {
  const { id } = useParams();
  return id ? <ReviewDetail key={id} id={id}/> : <ReviewList/>;
}
