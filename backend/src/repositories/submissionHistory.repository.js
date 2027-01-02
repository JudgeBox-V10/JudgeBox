function createSubmissionHistoryRepository(pool) {
 return {
  async listForUser({userId,problemId,verdict,sort,limit,offset}) {
   const values=[userId],where=["s.user_id = $1"];
   if(problemId){values.push(problemId);where.push(`s.problem_id = $${values.length}`);}
   if(verdict){values.push(verdict);where.push(`s.verdict = $${values.length}`);}
   values.push(limit,offset);const order=sort==="oldest"?"ASC":"DESC";
   const {rows}=await pool.query(`SELECT s.id,s.problem_id AS "problemId",p.title AS "problemTitle",s.status,s.verdict,s.created_at AS "submittedAt",s.completed_at AS "completedAt"
    FROM submissions s JOIN problems p ON p.id=s.problem_id WHERE ${where.join(" AND ")}
    ORDER BY s.created_at ${order},s.id ${order} LIMIT $${values.length-1} OFFSET $${values.length}`,values);
   return rows;
  },
  async countForUser({userId,problemId,verdict}) {
   const values=[userId],where=["user_id=$1"];
   if(problemId){values.push(problemId);where.push(`problem_id=$${values.length}`);}
   if(verdict){values.push(verdict);where.push(`verdict=$${values.length}`);}
   const {rows}=await pool.query(`SELECT COUNT(*)::int AS total FROM submissions WHERE ${where.join(" AND ")}`,values);return rows[0]?.total||0;
  },
  async getOwnedDetails(id,userId) {
   const {rows}=await pool.query(`SELECT s.id,s.user_id,p.id AS "problemId",p.title AS "problemTitle",s.source_code AS "sourceCode",s.language,s.status,s.verdict,s.created_at AS "submittedAt",s.completed_at AS "completedAt",s.passed_test_count,s.failed_test_count,
    CASE WHEN s.verdict = 'CE' THEN (
      SELECT er.compiler_diagnostics FROM evaluation_results er
      WHERE er.submission_id=s.id AND er.problem_id=s.problem_id AND er.verdict='CE' AND er.compiler_diagnostics IS NOT NULL
      ORDER BY er.created_at,er.id LIMIT 1
    ) END AS compiler_feedback
    FROM submissions s JOIN problems p ON p.id=s.problem_id WHERE s.id=$1 AND s.user_id=$2`,[id,userId]);return rows[0]||null;
  },
  async listTestResultsForOwnedSubmission(id,userId) {
   const {rows}=await pool.query(`SELECT COALESCE(stc.position,tc.position) AS position,er.verdict,er.execution_time_ms AS "executionTimeMs",er.memory_bytes AS "memoryBytes",
    er.cpu_time_ms, er.exit_code, er.termination_signal,
    LEFT(stc.input,4096) AS public_input, LEFT(stc.expected_output,4096) AS public_expected,
    char_length(stc.input)>4096 AS public_input_truncated, char_length(stc.expected_output)>4096 AS public_expected_truncated,
    CASE WHEN er.stdout_preview_truncated IS NOT NULL THEN LEFT(er.actual_output,4096) END AS public_actual,
    CASE WHEN er.stdout_preview_truncated IS NOT NULL THEN er.stdout_preview_truncated OR char_length(er.actual_output)>4096 END AS public_actual_truncated,
        CASE WHEN er.stderr_preview_truncated IS NOT NULL THEN LEFT(er.runtime_diagnostics,4096) END AS public_runtime_feedback,
        CASE WHEN er.stderr_preview_truncated IS NOT NULL THEN er.stderr_preview_truncated OR char_length(er.runtime_diagnostics)>4096 END AS public_runtime_truncated,
    CASE WHEN er.verdict='CE' THEN er.compiler_diagnostics END AS public_compiler_feedback
    FROM evaluation_results er JOIN test_cases tc ON tc.id=er.test_case_id AND tc.problem_id=er.problem_id
    JOIN submissions s ON s.id=er.submission_id
    LEFT JOIN submission_test_cases stc ON stc.submission_id=s.id AND stc.test_case_id=er.test_case_id
    WHERE er.submission_id=$1 AND s.user_id=$2 AND tc.is_hidden=FALSE AND COALESCE(stc.is_hidden,tc.is_hidden)=FALSE
    ORDER BY COALESCE(stc.position,tc.position) ASC,er.created_at ASC,er.id ASC`,[id,userId]);return rows;
  }
 };
}
module.exports={createSubmissionHistoryRepository};
