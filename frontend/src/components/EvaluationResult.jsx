import { useEffect, useRef, useState } from "react";

const VERDICTS = {
  AC: ["Accepted", "Your solution passed every test case."],
  WA: ["Wrong Answer", "At least one output did not match the expected answer. Compare your output with the public expected output below."],
  CE: ["Compilation Error", "Your program could not be compiled. No test cases ran. Review the compiler's reported source locations below."],
  TLE: ["Time Limit Exceeded", "At least one execution exceeded its time limit. Check your loops and algorithm complexity."],
  RE: ["Runtime Error", "The program terminated abnormally or exceeded an execution restriction. Check the exit status and any recorded standard error below."],
  IE: ["Internal Error", "The judge could not complete the evaluation. Try again after checking judge health."],
};
const measure = (value, unit) => value == null ? "Unavailable" : `${value} ${unit}`;
const formatMemory = value => value == null ? "Unavailable" : `${(value / 1024).toFixed(1)} KiB`;
const labelFor = verdict => VERDICTS[verdict]?.[0] || verdict || "Pending";
const signalNames = { 6: "SIGABRT (aborted)", 8: "SIGFPE (arithmetic exception)", 9: "SIGKILL (killed)", 11: "SIGSEGV (invalid memory access)", 24: "SIGXCPU (CPU time limit)", 25: "SIGXFSZ (file size limit)" };
const LINES_PER_PAGE = 200;

function OutputBlock({ label, value, truncated, className = "" }) {
  return <div className={`evaluation-output ${className}`}><h4>{label}</h4><pre>{value == null ? "Not recorded" : value === "" ? "(empty output)" : value}</pre>{truncated && <small>Preview truncated; the displayed text is not the complete recorded value.</small>}</div>;
}

function TestEvidence({ tests = [], instructor = false, compilationFailed }) {
  if (!tests.length) return <p className="muted">{compilationFailed ? "No tests executed." : "No individual public test results available."}</p>;
  return <div className="evaluation-tests">{tests.map((item, index) => {
    const notExecuted = item.verdict === "CE";
    return <details className="evaluation-test" key={`${item.test ?? index}-${index}`} open={index === 0 || item.verdict !== "AC"}>
      <summary>
        <span><strong>{instructor ? (item.hidden ? "Hidden" : "Public") + " test" : "Visible test"} {item.test ?? index + 1}</strong><small>{notExecuted ? "Not executed" : labelFor(item.verdict)}{item.executionTimeMs != null && !notExecuted ? ` · ${item.executionTimeMs} ms` : ""}</small></span>
        <span className="test-summary-actions"><span className={`verdict-pill verdict-${String(item.verdict || "pending").toLowerCase()}`}>{item.verdict}</span><span className="test-chevron" aria-hidden="true">▾</span></span>
      </summary>
      {notExecuted ? <p className="muted">Compilation failed before execution.</p> : <>
        <div className="test-metrics"><span>Wall time <strong>{measure(item.executionTimeMs, "ms")}</strong></span><span>CPU time <strong>{measure(item.cpuTimeMs, "ms")}</strong></span><span>Peak RSS <strong>{formatMemory(item.memoryBytes)}</strong></span>{item.exitCode != null && <span>Exit code <strong>{item.exitCode}</strong></span>}{item.terminationSignal > 0 && <span>Signal <strong>{signalNames[item.terminationSignal] || item.terminationSignal}</strong></span>}</div>
        {item.feedback && <div className="evaluation-output-grid"><OutputBlock label="Test input" value={item.feedback.input} truncated={item.feedback.inputTruncated}/><OutputBlock label="Expected output" value={item.feedback.expected} truncated={item.feedback.expectedTruncated}/><OutputBlock label="Your output" value={item.feedback.actual} truncated={item.feedback.actualTruncated} className={item.verdict === "WA" ? "output-mismatch" : ""}/></div>}
        {item.runtimeFeedback && <div className="runtime-feedback"><OutputBlock label="Program standard error (stderr)" value={item.runtimeFeedback} truncated={item.runtimeFeedbackTruncated}/></div>}
        {item.verdict === "RE" && <p className="muted">The judge reports the exit code, signal and any available stderr. A runtime source line is not recorded by this execution mode.</p>}
        {item.verdict === "TLE" && <p className="muted">The judge stopped this execution after a time limit was exceeded.</p>}
      </>}
    </details>;
  })}</div>;
}

function parseDiagnostics(feedback) {
  return typeof feedback === "string" ? feedback.split("\n").filter(Boolean).map(text => {
    const match = /^Line (\d+)(?::(\d+))?:\s*(.*)$/.exec(text);
    return { text, line: match ? Number(match[1]) : null, column: match?.[2] ? Number(match[2]) : null };
  }) : [];
}

// A read-only snapshot, not the current editor draft. Pagination bounds DOM
// size for large submissions while retaining every line and diagnostic jump.
export function SubmittedCode({ sourceCode, feedback, compilationFailed = false }) {
  const lines = typeof sourceCode === "string" ? sourceCode.split(/\r?\n/) : [];
  const diagnostics = parseDiagnostics(feedback);
  const errorLines = new Set(diagnostics.map(d => d.line).filter(n => Number.isSafeInteger(n) && n >= 1 && n <= lines.length));
  const [page, setPage] = useState(() => errorLines.size ? Math.floor((Math.min(...errorLines) - 1) / LINES_PER_PAGE) : 0);
  const [selectedLine, setSelectedLine] = useState(null);
  const selectedRef = useRef(null);
  const pageCount = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
  const activePage = Math.min(page, pageCount - 1);

  useEffect(() => {
    if (selectedLine !== null && selectedRef.current) {
      selectedRef.current.focus({ preventScroll: true });
      selectedRef.current.scrollIntoView?.({ block: "nearest" });
    }
  }, [selectedLine, activePage]);

  function jumpTo(line) {
    setPage(Math.floor((line - 1) / LINES_PER_PAGE));
    setSelectedLine(line);
  }
  function changePage(next) {
    setSelectedLine(null);
    setPage(next);
  }

  return <div className="evaluation-code-review">
    {compilationFailed && <section className="evaluation-compiler" aria-labelledby="compiler-heading">
      <h3 id="compiler-heading">Compiler feedback</h3>
      {!diagnostics.length ? <p>The compiler did not provide a safely displayable source-line error. Review the submitted code; no location was recorded.</p> :
        <><p className="muted">The compiler reports these locations; an earlier missing token can cause an error on a later line. Select a location to inspect the submitted code.</p><ul className="compiler-diagnostics">
          {diagnostics.map((d, i) => <li key={i}>{errorLines.has(d.line) ? <button type="button" className="diagnostic-jump" onClick={() => jumpTo(d.line)}>{d.text}</button> : <span>{d.text}</span>}</li>)}
        </ul><small className="muted">Up to eight source-line errors are shown. Other compiler output and internal paths are filtered.</small></>}
    </section>}
    <section className="submitted-source" aria-labelledby="submitted-source-heading">
      <div className="section-heading"><h3 id="submitted-source-heading">Submitted source code</h3><span className="language-tag">C++17</span></div>
      {lines.length ? <>
        <div className="source-snapshot" role="region" aria-label="Read-only submitted code" tabIndex={0}><pre><code>{lines.slice(activePage * LINES_PER_PAGE, (activePage + 1) * LINES_PER_PAGE).map((line, i) => {
          const number = activePage * LINES_PER_PAGE + i + 1;
          return <span key={number} data-line={number} className={`source-line${errorLines.has(number) ? " source-line-error" : ""}${selectedLine === number ? " source-line-selected" : ""}`} ref={selectedLine === number ? selectedRef : null} tabIndex={selectedLine === number ? -1 : undefined}><span className="source-line-number" aria-label={`Line ${number}`}>{number}</span><span className="source-line-text">{line || " "}</span></span>;
        })}</code></pre></div>
        <div className="source-footer"><span>{lines.length} {lines.length === 1 ? "line" : "lines"} · Read-only snapshot</span>{pageCount > 1 && <div><button type="button" className="button button-secondary" disabled={activePage === 0} onClick={() => changePage(activePage - 1)}>Previous lines</button><span>Page {activePage + 1}/{pageCount}</span><button type="button" className="button button-secondary" disabled={activePage === pageCount - 1} onClick={() => changePage(activePage + 1)}>Next lines</button></div>}</div>
      </> : <p className="muted">Submitted source code is unavailable in this response.</p>}
    </section>
  </div>;
}

export default function EvaluationResult({ result, instructor = false }) {
  if (!result || result.pending) return null;
  const verdict = result.submission?.verdict;
  const details = VERDICTS[verdict];
  const summary = result.summary;
  const tests = Array.isArray(result.testResults) ? result.testResults : [];
  const passed = summary?.passedTests;
  const total = summary?.totalTests;
  const visiblePassed = tests.filter(t => t.verdict === "AC").length;
  const hiddenTotal = Number.isInteger(total) ? Math.max(0, total - tests.length) : null;
  const hiddenPassed = Number.isInteger(passed) ? Math.max(0, passed - visiblePassed) : null;
  const feedback = result.compilationFeedback || result.submission?.compilationFeedback || tests.find(t => typeof t.compilationFeedback === "string")?.compilationFeedback;
  return <section className={`result-card evaluation-card evaluation-${String(verdict || "pending").toLowerCase()}`} aria-labelledby="result-heading">
    <div className="section-heading"><div><p className="eyebrow">Final evaluation</p><h2 id="result-heading">{details ? details[0] : "Result"}</h2></div>{verdict && <span className={`verdict-pill verdict-${verdict.toLowerCase()}`} aria-label={`Verdict ${verdict}`}>{verdict}</span>}</div>
    {details ? <p className="muted">{details[1]}</p> : <p className="muted">The backend has not returned a final verdict.</p>}
    {summary && <><div className="metrics-grid">
      <div className="metric"><span>Tests passed</span><strong>{passed ?? "Unavailable"} / {total ?? "Unavailable"}</strong></div>
      <div className="metric"><span>{instructor ? "Max execution time" : "Max public execution time"}</span><strong>{measure(summary.maxExecutionTimeMs, "ms")}</strong></div>
      <div className="metric"><span>{instructor ? "Peak memory" : "Peak public memory"}</span><strong>{formatMemory(summary.maxMemoryBytes)}</strong></div>
    </div>
    {total > 0 && Number.isInteger(passed) && <div className="test-pass-progress" role="progressbar" aria-label="Tests passed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={passed}><span style={{ width: `${Math.min(100, Math.max(0, passed / total * 100))}%` }}/></div>}
    {!instructor && hiddenTotal > 0 && <div className="hidden-results"><span><strong>Public results:</strong> {verdict === "CE" ? `0/${tests.length} executed` : `${visiblePassed}/${tests.length} passed`}</span><span><strong>Hidden results:</strong> {verdict === "CE" ? `0/${hiddenTotal} executed` : hiddenPassed == null ? "Unavailable" : `${hiddenPassed}/${hiddenTotal} passed`}</span></div>}
    </>}
    <SubmittedCode sourceCode={result.submission?.sourceCode} feedback={feedback} compilationFailed={verdict === "CE"}/>
    <div className="public-tests"><h3>{instructor ? "Test case breakdown" : "Public test case breakdown"}</h3>{!instructor && <p className="privacy-note">Hidden test inputs, outputs and execution diagnostics are never displayed to students. Public cases show recorded input, expected output and your output.</p>}<TestEvidence tests={tests} instructor={instructor} compilationFailed={verdict === "CE"}/></div>
  </section>;
}
