const express = require('express');
const { requireAuth, requireRole } = require('../auth');
const { getPool } = require('../config/database');
const { loadStarterProblems } = require('../services/starterProblems');
const { summarizeResults } = require('../services/resultSummary');
const { UUID } = require('../services/problem.service');

const VERDICTS = ['AC','WA','CE','TLE','RE','IE'];
const STATUSES = ['QUEUED','COMPILING','RUNNING','COMPLETED','FAILED'];

function createInstructorRouter({ pool, authenticate, starterLoader = loadStarterProblems } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
  router.use(authenticate || requireAuth(db), requireRole('instructor'));

  router.post('/starter-problems', async (req, res, next) => {
    try { return res.json(await starterLoader(db, req.user.id)); }
    catch (error) { return next(error); }
  });

  router.get('/submissions', async (req, res, next) => {
    const { problemId, verdict, status } = req.query;
    const page = req.query.page === undefined ? 1 : Number(req.query.page);
    if ((problemId && (typeof problemId !== 'string' || !UUID.test(problemId))) ||
        (verdict && !VERDICTS.includes(verdict)) || (status && !STATUSES.includes(status)) ||
        !Number.isSafeInteger(page) || page < 1 || page > 1000000)
      return res.status(400).json({ error: { code: 'INVALID_FILTER', message: 'Check the submission review filters.' } });
    const values = [req.user.id];
    const conditions = ['p.creator_id=$1'];
    for (const [column, value] of [['s.problem_id',problemId], ['s.verdict',verdict], ['s.status',status]]) {
      if (value) { values.push(value); conditions.push(`${column}=$${values.length}`); }
    }
    const where = conditions.join(' AND ');
    const join = 'FROM submissions s JOIN problems p ON p.id=s.problem_id JOIN users u ON u.id=s.user_id';
    try {
      const { rows: [count] } = await db.query(`SELECT COUNT(*)::int AS total ${join} WHERE ${where}`, values);
      const pageSize = 20;
      const { rows } = await db.query(`SELECT s.id,p.id AS "problemId",p.title AS "problemTitle",
        u.name AS "studentName",s.status,s.verdict,s.created_at AS "submittedAt",s.completed_at AS "completedAt"
        ${join} WHERE ${where} ORDER BY s.created_at DESC,s.id DESC
        LIMIT $${values.length+1} OFFSET $${values.length+2}`, [...values,pageSize,(page-1)*pageSize]);
      return res.json({ submissions: rows, pagination: { page, pageSize, total:count.total, totalPages:Math.ceil(count.total/pageSize) } });
    } catch (error) { return next(error); }
  });

  router.get('/submissions/:id', async (req, res, next) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: { code:'INVALID_ID', message:'Invalid submission ID.' } });
    try {
      const values = [req.params.id, req.user.id];
      const { rows: [submission] } = await db.query(`SELECT s.id,p.id AS "problemId",p.title AS "problemTitle",
        u.name AS "studentName",s.language,s.source_code AS "sourceCode",s.status,s.verdict,
        s.created_at AS "submittedAt",s.completed_at AS "completedAt",s.passed_test_count,s.failed_test_count
        FROM submissions s JOIN problems p ON p.id=s.problem_id JOIN users u ON u.id=s.user_id
        WHERE s.id=$1 AND p.creator_id=$2`, values);
      if (!submission) return res.status(404).json({ error:{ code:'SUBMISSION_NOT_FOUND',message:'Submission not found.' } });
      // Select an explicit allowlist. No hidden inputs/output or raw evaluator diagnostics.
      const { rows } = await db.query(`SELECT COALESCE(stc.position,tc.position) AS test,
        COALESCE(stc.is_hidden,tc.is_hidden) AS hidden,er.verdict,
        er.execution_time_ms AS "executionTimeMs",er.memory_bytes AS "memoryBytes"
        FROM evaluation_results er JOIN submissions s ON s.id=er.submission_id
        JOIN problems p ON p.id=s.problem_id
        JOIN test_cases tc ON tc.id=er.test_case_id AND tc.problem_id=er.problem_id
        LEFT JOIN submission_test_cases stc ON stc.submission_id=s.id AND stc.test_case_id=er.test_case_id
        WHERE s.id=$1 AND p.creator_id=$2 ORDER BY COALESCE(stc.position,tc.position),er.created_at,er.id`, values);
      const testResults = rows.map(row => ({
        test: Number(row.test), hidden: row.hidden, verdict:row.verdict,
        executionTimeMs: row.executionTimeMs == null ? null : Number(row.executionTimeMs),
        memoryBytes: row.memoryBytes == null ? null : Number(row.memoryBytes),
      }));
      const summary = summarizeResults(submission,testResults);
      const { passed_test_count, failed_test_count, ...publicSubmission } = submission;
      return res.json({ submission: { ...publicSubmission, summary, testResults } });
    } catch (error) { return next(error); }
  });
  return router;
}
module.exports = createInstructorRouter;
