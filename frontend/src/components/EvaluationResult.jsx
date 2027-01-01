const VERDICTS = {
  AC: ["Accepted", "Your solution passed the available test cases."],
  WA: ["Wrong Answer", "The output did not match for one or more test cases."],
  CE: ["Compilation Error", "The judge could not compile this source."],
  TLE: ["Time Limit Exceeded", "The solution exceeded the allowed execution time."],
  RE: ["Runtime Error", "The solution stopped with a runtime failure."],
  IE: ["Internal Error", "The judge could not complete this evaluation."],
};

function measure(value, unit) {
  return value === null || value === undefined ? "Unavailable" : `${value} ${unit}`;
}

export default function EvaluationResult({ result }) {
  if (!result || result.pending) return null;
  const verdict = result.submission?.verdict;
  const details = VERDICTS[verdict];
  const summary = result.summary;
  return <section className="result-card" aria-labelledby="result-heading">
    <div className="section-heading"><div><p className="eyebrow">FINAL EVALUATION</p><h2 id="result-heading">Result</h2></div>{verdict && <span className={`verdict-pill verdict-${verdict.toLowerCase()}`} aria-label={`Verdict ${verdict}`}>{verdict}</span>}</div>
    {details ? <><h3 className="result-title">{details[0]}</h3><p className="muted">{details[1]}</p></> : <p className="muted">The backend has not returned a final verdict.</p>}
    {summary && <div className="metrics-grid">
      <div className="metric"><span>Tests passed (aggregate)</span><strong>{summary.passedTests ?? "Unavailable"} / {summary.totalTests ?? "Unavailable"}</strong></div>
      <div className="metric"><span>Max public execution time</span><strong>{measure(summary.maxExecutionTimeMs, "ms")}</strong></div>
      <div className="metric"><span>Max public memory</span><strong>{summary.maxMemoryBytes == null ? "Unavailable" : `${(summary.maxMemoryBytes / 1024).toFixed(1)} KiB`}</strong></div>
    </div>}
    {Array.isArray(result.testResults) && result.testResults.length > 0 && <div className="public-tests"><h3>Test summary</h3><ul>{result.testResults.map((item, index) => <li key={`${item.test ?? index}-${index}`}><span>Visible test {item.test ?? index + 1}</span><strong>{item.verdict}</strong><span>{measure(item.executionTimeMs, "ms")}</span></li>)}</ul><p className="privacy-note">Private test inputs and expected outputs are never shown.</p></div>}
  </section>;
}
