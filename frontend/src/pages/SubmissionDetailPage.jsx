import { useEffect,useState } from "react";
import { Link,useParams } from "react-router-dom";
import { submissionHistoryApi } from "../api/submissionHistory.js";
import LoadingState from "../components/LoadingState.jsx";
import ErrorState from "../components/ErrorState.jsx";
function date(v){const d=new Date(v);return v&&!Number.isNaN(d.getTime())?d.toLocaleString():"—";}
export default function SubmissionDetailPage(){
 const {id}=useParams();const [submission,setSubmission]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setLoading(true);submissionHistoryApi.detail(id,{signal:c.signal}).then(r=>{if(!c.signal.aborted){setSubmission(r.submission);setError("");}}).catch(e=>{if(!c.signal.aborted)setError(e.message||"Submission could not be loaded.");}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[id,retry]);
 if(loading)return <LoadingState label="Loading evaluation details…"/>;
 if(error||!submission)return <main className="page-main"><ErrorState title="Submission unavailable" message={error||"Submission not found."} onRetry={()=>setRetry(v=>v+1)}/><Link to="/history">Back to history</Link></main>;
 return <main className="page-main"><p><Link to="/history">← Back to history</Link></p><section className="hero-row"><div><p className="eyebrow">EVALUATION DETAILS</p><h1>{submission.problemTitle}</h1><p className="lead">{submission.verdict||submission.status} · {date(submission.submittedAt)}</p></div></section>
 <section className="history-summary"><div><span>Verdict</span><strong>{submission.verdict||submission.status}</strong></div><div><span>Passed</span><strong>{submission.summary.passedTests}/{submission.summary.totalTests}</strong></div><div><span>Max public execution</span><strong>{submission.summary.maxExecutionTimeMs??"—"} ms</strong></div><div><span>Max public memory</span><strong>{submission.summary.maxMemoryBytes??"—"} bytes</strong></div></section>
 <section className="history-results"><h2>Public test results</h2><p>Hidden test details are not shown. The aggregate passed count includes all evaluated cases for new submissions.</p><div className="history-table-wrap"><table><thead><tr><th>Test</th><th>Verdict</th><th>Time</th><th>Memory</th></tr></thead><tbody>{submission.testResults.map(t=><tr key={t.test}><td>{t.test}</td><td>{t.verdict}</td><td>{t.executionTimeMs??"—"} ms</td><td>{t.memoryBytes??"—"} bytes</td></tr>)}</tbody></table></div></section>
 <section className="history-results"><h2>Submitted source code</h2>{submission.problemId && <Link className="button button-secondary" to={`/submissions/new?problem=${encodeURIComponent(submission.problemId)}`}>Open problem workspace</Link>}<pre><code>{submission.sourceCode}</code></pre></section></main>;
}
