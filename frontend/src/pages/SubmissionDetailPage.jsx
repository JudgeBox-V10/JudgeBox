import { useEffect,useState } from "react";
import { Link,useParams } from "react-router-dom";
import { submissionHistoryApi } from "../api/submissionHistory.js";
import LoadingState from "../components/LoadingState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EvaluationResult from "../components/EvaluationResult.jsx";
function date(v){const d=new Date(v);return v&&!Number.isNaN(d.getTime())?d.toLocaleString():"—";}
export default function SubmissionDetailPage(){
 const {id}=useParams();const [submission,setSubmission]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setLoading(true);submissionHistoryApi.detail(id,{signal:c.signal}).then(r=>{if(!c.signal.aborted){setSubmission(r.submission);setError("");}}).catch(e=>{if(!c.signal.aborted)setError(e.message||"Submission could not be loaded.");}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[id,retry]);
 if(loading)return <LoadingState label="Loading evaluation details…"/>;
 if(error||!submission)return <main className="page-main"><ErrorState title="Submission unavailable" message={error||"Submission not found."} onRetry={()=>setRetry(v=>v+1)}/><Link to="/history">Back to history</Link></main>;
 return <main className="page-main"><p><Link to="/history">← Back to history</Link></p><section className="hero-row"><div><p className="eyebrow">EVALUATION DETAILS</p><h1>{submission.problemTitle}</h1><p className="lead">{submission.verdict||submission.status} · {date(submission.submittedAt)}</p></div></section>
 {[ "COMPLETED", "FAILED" ].includes(submission.status) ? <EvaluationResult result={{pending:false,submission,summary:submission.summary,testResults:submission.testResults}}/> : <p className="notice notice-warn">Evaluation is still running. <Link to={`/submissions/${id}`}>View live evaluation</Link></p>}
 <section className="history-results"><h2>Submitted source code</h2>{submission.problemId && <Link className="button button-secondary" to={`/submissions/new?problem=${encodeURIComponent(submission.problemId)}`}>Open problem workspace</Link>}<pre><code>{submission.sourceCode}</code></pre></section></main>;
}
