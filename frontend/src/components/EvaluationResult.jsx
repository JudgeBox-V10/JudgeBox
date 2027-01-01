const VERDICTS = {
  AC: ["Accepted", "Your solution passed every test case."],
  WA: ["Wrong Answer", "At least one output did not match the expected answer."],
  CE: ["Compilation Error", "Your program could not be compiled. No test cases ran."],
  TLE: ["Time Limit Exceeded", "At least one execution exceeded its time limit."],
  RE: ["Runtime Error", "The program terminated abnormally or exceeded an execution restriction."],
  IE: ["Internal Error", "The judge could not complete the evaluation. Try again after checking judge health."],
};
const measure = (value, unit) => value == null ? "Unavailable" : `${value} ${unit}`;
const formatMemory = value => value == null ? "Unavailable" : `${(value / 1024).toFixed(1)} KiB`;
const labelFor = verdict => VERDICTS[verdict]?.[0] || verdict || "Pending";

function OutputBlock({label,value,truncated}) {
  return <div className="evaluation-output"><h4>{label}</h4><pre>{value == null ? "Not recorded" : value === "" ? "(empty output)" : value}</pre>{truncated && <small>Preview truncated; the displayed text is not the complete recorded value.</small>}</div>;
}

function TestEvidence({ tests = [], instructor = false }) {
  if (!tests.length) return <p className="muted">No individual test results recorded.</p>;
  return <div className="evaluation-tests">{tests.map((item,index)=><details className="evaluation-test" key={`${item.test ?? index}-${index}`} open={item.verdict==="WA"&&index===0 ? true : undefined}>
    <summary><span><strong>{instructor ? (item.hidden ? "Hidden" : "Public") + " test" : "Visible test"} {item.test ?? index+1}</strong><small>{item.verdict==="CE" ? "Not executed" : labelFor(item.verdict)}</small></span><span className={`verdict-pill verdict-${String(item.verdict||"pending").toLowerCase()}`}>{item.verdict}</span></summary>
    <div className="test-metrics"><span>Wall time <strong>{measure(item.executionTimeMs,"ms")}</strong></span><span>CPU time <strong>{measure(item.cpuTimeMs,"ms")}</strong></span><span>Peak RSS <strong>{formatMemory(item.memoryBytes)}</strong></span>{item.exitCode!=null&&<span>Exit code <strong>{item.exitCode}</strong></span>}{item.terminationSignal!=null&&<span>Signal <strong>{item.terminationSignal}</strong></span>}</div>
    {item.feedback && <div className="evaluation-output-grid"><OutputBlock label="Test input" value={item.feedback.input} truncated={item.feedback.inputTruncated}/><OutputBlock label="Expected output" value={item.feedback.expected} truncated={item.feedback.expectedTruncated}/><OutputBlock label="Your output" value={item.feedback.actual} truncated={item.feedback.actualTruncated}/></div>}
    {item.verdict==="CE" && <p className="muted">Compilation failed before execution.</p>}
  </details>)}</div>;
}

export default function EvaluationResult({ result, instructor = false }) {
  if (!result || result.pending) return null;
  const verdict = result.submission?.verdict;
  const details = VERDICTS[verdict];
  const summary = result.summary;
  const tests = Array.isArray(result.testResults) ? result.testResults : [];
  const passed = summary?.passedTests;
  const total = summary?.totalTests;
  const visiblePassed = tests.filter(t=>t.verdict==="AC").length;
  const hiddenTotal = Number.isInteger(total) ? Math.max(0,total-tests.length) : null;
  const hiddenPassed = Number.isInteger(passed) ? Math.max(0,passed-visiblePassed) : null;
  const feedback = tests.find(t=>typeof t.compilationFeedback==="string")?.compilationFeedback;
  return <section className={`result-card evaluation-card evaluation-${String(verdict||"pending").toLowerCase()}`} aria-labelledby="result-heading">
    <div className="section-heading"><div><p className="eyebrow">Final evaluation</p><h2 id="result-heading">{details ? details[0] : "Result"}</h2></div>{verdict && <span className={`verdict-pill verdict-${verdict.toLowerCase()}`} aria-label={`Verdict ${verdict}`}>{verdict}</span>}</div>
    {details ? <p className="muted">{details[1]}</p> : <p className="muted">The backend has not returned a final verdict.</p>}
    {summary && <><div className="metrics-grid">
      <div className="metric"><span>Tests passed</span><strong>{passed ?? "Unavailable"} / {total ?? "Unavailable"}</strong></div>
      <div className="metric"><span>{instructor?"Max execution time":"Max public execution time"}</span><strong>{measure(summary.maxExecutionTimeMs,"ms")}</strong></div>
      <div className="metric"><span>{instructor?"Peak memory":"Peak public memory"}</span><strong>{formatMemory(summary.maxMemoryBytes)}</strong></div>
    </div>
    {total>0&&Number.isInteger(passed)&&<div className="test-pass-progress" role="progressbar" aria-label="Tests passed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={passed}><span style={{width:`${Math.min(100,Math.max(0,passed/total*100))}%`}}/></div>}
    {!instructor&&hiddenTotal>0&&<div className="hidden-results"><span><strong>Public results:</strong> {visiblePassed}/{tests.length} passed</span><span><strong>Hidden results:</strong> {hiddenPassed}/{hiddenTotal} passed</span></div>}
    </>}
    {verdict==="CE" && <section className="evaluation-compiler"><h3>Compiler feedback</h3>{feedback?<pre>{feedback}</pre>:<p>The compiler did not provide a safely displayable source-line error. Check the source and try again.</p>}</section>}
    <div className="public-tests"><h3>{instructor?"Test case breakdown":"Public test case breakdown"}</h3>{!instructor&&<p className="privacy-note">Hidden test inputs and outputs are never displayed to students. Expand a public case to inspect the comparison and measurements.</p>}<TestEvidence tests={tests} instructor={instructor}/></div>
  </section>;
}
