import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { submissionHistoryApi } from "../api/submissionHistory.js";
import LoadingState from "../components/LoadingState.jsx";
import ErrorState from "../components/ErrorState.jsx";
import EmptyState from "../components/EmptyState.jsx";
function date(value) { const parsed = new Date(value); return value && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString() : "—"; }
export default function SubmissionHistoryPage() {
 const [data,setData]=useState(null),[page,setPage]=useState(1),[verdict,setVerdict]=useState(""),[sort,setSort]=useState("newest"),[loading,setLoading]=useState(true),[error,setError]=useState(""),[retry,setRetry]=useState(0);
 useEffect(()=>{const c=new AbortController();setLoading(true);setError("");setData(null);submissionHistoryApi.list({page,pageSize:10,sort,verdict:verdict||undefined,signal:c.signal}).then(x=>{if(!c.signal.aborted){setData(x);setError("");}}).catch(e=>{if(!c.signal.aborted)setError(e.message||"History could not be loaded.");}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();},[page,sort,verdict,retry]);
 return <main className="page-main"><section className="hero-row"><div><p className="eyebrow">YOUR ACTIVITY</p><h1>Submission history</h1><p className="lead">Review previous attempts and inspect evaluation results.</p></div></section>
 {error&&<ErrorState title="History is unavailable" message={error} onRetry={()=>setRetry(v=>v+1)}/>}
 <section className="history-filters"><label>Verdict <select value={verdict} onChange={e=>{setPage(1);setVerdict(e.target.value);}}><option value="">All verdicts</option>{["AC","WA","CE","TLE","RE","IE"].map(v=><option key={v}>{v}</option>)}</select></label><label>Order <select value={sort} onChange={e=>{setPage(1);setSort(e.target.value);}}><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label></section>
 {!loading&&!error&&data?.submissions?.length===0&&<EmptyState title="No submissions found">Your submissions will appear here after you submit a solution.</EmptyState>}
 {loading && <LoadingState label="Loading your submissions…"/>}<section className="history-list">{data?.submissions?.map(s=><article className="history-card" key={s.id}><div><span className={`verdict-pill verdict-${String(s.verdict||"pending").toLowerCase()}`}>{s.verdict||s.status||"PENDING"}</span><h2>{s.problemTitle}</h2><p>Submitted {date(s.submittedAt)}</p></div><Link className="button button-secondary" to={`/submissions/${s.id}/${["COMPLETED","FAILED"].includes(s.status) ? "details" : ""}`.replace(/\/$/,"")}>{["COMPLETED","FAILED"].includes(s.status) ? "View details" : "Track evaluation"} →</Link></article>)}</section>
 <nav className="history-pagination" aria-label="History pages"><button className="button button-secondary" disabled={page<=1||loading} onClick={()=>setPage(v=>v-1)}>Previous</button><span>Page {data?.pagination?.page||page} of {Math.max(1,data?.pagination?.totalPages||1)}</span><button className="button button-secondary" disabled={loading||page>=(data?.pagination?.totalPages||1)} onClick={()=>setPage(v=>v+1)}>Next</button></nav></main>;
}
