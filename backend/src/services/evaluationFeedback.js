// Only rows selected by a visibility-checked repository may contain these
// explicit aliases. Never serialize arbitrary evaluator output or hidden cases.
function metric(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
function redactPaths(text) {
  return text.replace(/(?:[A-Za-z]:)?\/(?:[^\s'"`<>:]+\/)*[^\s'"`<>:]*/g, "[path]");
}
function compilerFeedback(text) {
  if (typeof text !== "string") return null;
  // GCC's source.cpp error lines provide actionable line/column feedback.
  // Drop all other files, include traces, environment paths and raw diagnostics.
  const messages = [];
  for (const line of text.slice(0, 65536).split(/\r?\n/)) {
    const match = line.match(/(?:^|\/)source\.cpp:(\d+)(?::(\d+))?:\s*(?:fatal )?error:\s*(.*)$/);
    if (!match) continue;
    const clean = redactPaths(match[3]).slice(0, 300);
    messages.push(`Line ${match[1]}${match[2] ? ":" + match[2] : ""}: ${clean}`);
    if (messages.length === 8) break;
  }
  return messages.length ? messages.join("\n") : null;
}
function publicTestResult(row) {
  const test = { test: metric(row.test ?? row.position), verdict: row.verdict,
    executionTimeMs: metric(row.executionTimeMs ?? row.execution_time_ms),
    memoryBytes: metric(row.memoryBytes ?? row.memory_bytes) };
  if (Object.prototype.hasOwnProperty.call(row, "cpu_time_ms")) test.cpuTimeMs = metric(row.cpu_time_ms);
  if (Object.prototype.hasOwnProperty.call(row, "exit_code")) test.exitCode = Number.isInteger(row.exit_code) ? row.exit_code : null;
  if (Object.prototype.hasOwnProperty.call(row, "termination_signal")) test.terminationSignal = metric(row.termination_signal);
  if (typeof row.public_input === "string" && typeof row.public_expected === "string") {
    test.feedback = {
      input: row.public_input.slice(0,4096), expected: row.public_expected.slice(0,4096),
      actual: typeof row.public_actual === "string" && typeof row.public_actual_truncated === "boolean" ? row.public_actual.slice(0,4096) : null,
      inputTruncated: row.public_input_truncated === true,
      expectedTruncated: row.public_expected_truncated === true,
      actualTruncated: row.public_actual_truncated === true,
    };
  }
  // This is a bounded preview of stderr, not a trusted stack trace.
  // Only the repository-selected public (or instructor-owned) row can supply it.
  if (typeof row.public_runtime_feedback === "string" && row.public_runtime_feedback.length &&
      typeof row.public_runtime_truncated === "boolean") {
    test.runtimeFeedback = redactPaths(row.public_runtime_feedback.slice(0,4096))
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
    test.runtimeFeedbackTruncated = row.public_runtime_truncated || row.public_runtime_feedback.length > 4096;
  }
  const diagnostic = row.verdict === "CE" ? compilerFeedback(row.public_compiler_feedback) : null;
  if (diagnostic) test.compilationFeedback = diagnostic;
  return test;
}
module.exports = { publicTestResult, compilerFeedback, metric };
