const { publicTestResult } = require("../services/evaluationFeedback");
const ALLOWED_VERDICTS = new Set(["AC", "WA", "CE", "TLE", "RE", "IE"]);
function safeInteger(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}
function boundedText(value, maxBytes) {
  if (typeof value !== "string") return null;
  // PostgreSQL text cannot contain NUL; preserve its presence as an explicit
  // printable escape. Otherwise arbitrary program output could trap a job
  // in repeated persistence failures.
  value = value.replace(/\u0000/g, "\\0");
  if (Buffer.byteLength(value, "utf8") <= maxBytes) return value;
  return Buffer.from(value, "utf8").subarray(0, maxBytes).toString("utf8");
}
function createResultRepository(pool) {
  return {
    async persistFinal(submissionId, problemId, result) {
      if (!result || !ALLOWED_VERDICTS.has(result.verdict)) throw new Error("Evaluation service returned an unsupported verdict.");
      const testResults = Array.isArray(result.testResults) ? result.testResults : [];
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query("SELECT id, status FROM submissions WHERE id = $1 AND problem_id = $2 FOR UPDATE", [submissionId, problemId]);
        if (!rows.length) throw new Error("Submission no longer exists.");
        if (["COMPLETED", "FAILED"].includes(rows[0].status)) { await client.query("COMMIT"); return { duplicate: true }; }
        for (const item of testResults) {
          if (!item.testCaseId || !ALLOWED_VERDICTS.has(item.verdict || result.verdict)) throw new Error("Evaluation service returned an invalid test result.");
          await client.query(`INSERT INTO evaluation_results
            (submission_id, test_case_id, problem_id, verdict, execution_time_ms, memory_bytes, exit_code, termination_signal, actual_output, compiler_diagnostics, runtime_diagnostics, cpu_time_ms, stdout_preview_truncated, stderr_preview_truncated)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
            ON CONFLICT (submission_id, test_case_id) DO NOTHING`, [
            submissionId, item.testCaseId, problemId, item.verdict || result.verdict,
            safeInteger(item.executionTimeMs), safeInteger(item.memoryBytes),
            Number.isInteger(item.exitCode) ? item.exitCode : null,
            Number.isInteger(item.terminationSignal) && item.terminationSignal > 0 ? item.terminationSignal : null,
            boundedText(item.actualOutput, 1024 * 1024), boundedText(item.compilerDiagnostics, 64 * 1024), boundedText(item.runtimeDiagnostics, 64 * 1024), safeInteger(item.cpuTimeMs),
            typeof item.stdoutPreviewTruncated === "boolean" ? item.stdoutPreviewTruncated : null,
            typeof item.stderrPreviewTruncated === "boolean" ? item.stderrPreviewTruncated : null,
          ]);
        }
        const terminalStatus = result.internalFailure || result.verdict === "IE" ? "FAILED" : "COMPLETED";
        await client.query(`UPDATE submissions SET verdict = $2, status = $3, completed_at = NOW(),
          passed_test_count = $4, failed_test_count = $5 WHERE id = $1 AND status NOT IN ('COMPLETED', 'FAILED')`,
          [submissionId, result.verdict, terminalStatus,
            testResults.filter(item => item.verdict === "AC").length,
            testResults.filter(item => item.verdict !== "AC").length]);
        await client.query("COMMIT"); return { duplicate: false };
      } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
      finally { client.release(); }
    },
    async listPublicForOwnedSubmission(submissionId, userId) {
      const { rows } = await pool.query(`SELECT COALESCE(stc.position, tc.position) AS position, er.verdict, er.execution_time_ms, er.memory_bytes,
        er.cpu_time_ms, er.exit_code, er.termination_signal,
        LEFT(stc.input,4096) AS public_input, LEFT(stc.expected_output,4096) AS public_expected,
        char_length(stc.input)>4096 AS public_input_truncated, char_length(stc.expected_output)>4096 AS public_expected_truncated,
        CASE WHEN er.stdout_preview_truncated IS NOT NULL THEN LEFT(er.actual_output,4096) END AS public_actual,
        CASE WHEN er.stdout_preview_truncated IS NOT NULL THEN er.stdout_preview_truncated OR char_length(er.actual_output)>4096 END AS public_actual_truncated,
        CASE WHEN er.stderr_preview_truncated IS NOT NULL THEN LEFT(er.runtime_diagnostics,4096) END AS public_runtime_feedback,
        CASE WHEN er.stderr_preview_truncated IS NOT NULL THEN er.stderr_preview_truncated OR char_length(er.runtime_diagnostics)>4096 END AS public_runtime_truncated,
        CASE WHEN er.verdict='CE' THEN er.compiler_diagnostics END AS public_compiler_feedback
        FROM submissions s
        JOIN evaluation_results er ON er.submission_id = s.id AND er.problem_id = s.problem_id
        JOIN test_cases tc ON tc.id = er.test_case_id AND tc.problem_id = s.problem_id
        LEFT JOIN submission_test_cases stc ON stc.submission_id = s.id AND stc.test_case_id = er.test_case_id
        WHERE s.id = $1 AND s.user_id = $2 AND tc.is_hidden = FALSE AND COALESCE(stc.is_hidden, tc.is_hidden) = FALSE
        ORDER BY COALESCE(stc.position, tc.position) ASC`, [submissionId, userId]);
      return rows.map(row => publicTestResult({
        ...row, test: safeInteger(row.position),
        verdict: ALLOWED_VERDICTS.has(row.verdict) ? row.verdict : "IE",
        executionTimeMs: safeInteger(row.execution_time_ms),
        memoryBytes: safeInteger(row.memory_bytes),
      }));
    },
  };
}
module.exports = { createResultRepository, ALLOWED_VERDICTS };
