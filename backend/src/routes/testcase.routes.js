const express = require("express");
const { getPool } = require("../config/database");
const { requireAuth, requireRole } = require("../auth");
const repo = require("../repositories/testcase.repository");
const { uuidSchema, testCaseSchema, updateTestCaseSchema } = require("../validation/testcase.validation");

const router = express.Router();
const pool = {
  query: (...args) => getPool().query(...args),
  connect: (...args) => getPool().connect(...args),
};
const authenticated = requireAuth(pool);
const instructor = requireRole("instructor");

function sendValidationError(res, parsed) {
  return res.status(400).json({
    error: {
      code: "INVALID_INPUT",
      message: "Check the submitted test-case fields.",
      fields: parsed.error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })),
    },
  });
}

async function loadProblem(req, res, next) {
  try {
    const parsed = uuidSchema.safeParse(req.params.id);
    if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_ID", message: "Problem ID must be a UUID." } });
    const { rows } = await pool.query(
      "SELECT id, creator_id, status FROM problems WHERE id = $1",
      [parsed.data]
    );
    const problem = rows[0];
    if (!problem) return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
    const owns = req.user.role === "instructor" && problem.creator_id === req.user.id;
    if (problem.status !== "PUBLISHED" && !owns) {
      return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
    }
    req.problem = problem;
    req.ownsProblem = owns;
    return next();
  } catch (error) { return next(error); }
}

async function loadTestCase(req, res, next) {
  try {
    const parsed = uuidSchema.safeParse(req.params.testCaseId);
    if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_ID", message: "Test-case ID must be a UUID." } });
    const testCase = await repo.getTestCase(parsed.data);
    if (!testCase) return res.status(404).json({ error: { code: "TEST_CASE_NOT_FOUND", message: "Test case not found." } });
    const { rows } = await pool.query("SELECT id, creator_id FROM problems WHERE id = $1", [testCase.problem_id]);
    const problem = rows[0];
    if (!problem || problem.creator_id !== req.user.id) {
      return res.status(404).json({ error: { code: "TEST_CASE_NOT_FOUND", message: "Test case not found." } });
    }
    req.testCase = testCase;
    return next();
  } catch (error) { return next(error); }
}

router.get("/problems/:id/testcases", authenticated, loadProblem, async (req, res, next) => {
  try {
    const testCases = await repo.listTestCases(req.problem.id, req.ownsProblem);
    return res.status(200).json({ testCases });
  } catch (error) { return next(error); }
});

router.post("/problems/:id/testcases", authenticated, instructor, loadProblem, async (req, res, next) => {
  try {
    if (!req.ownsProblem) return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
    const parsed = testCaseSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed);
    const testCase = await repo.createTestCase(req.problem.id, parsed.data);
    return res.status(201).json({ testCase });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: { code: "TEST_CASE_POSITION_EXISTS", message: "A test case already exists at that position." } });
    return next(error);
  }
});

router.patch("/testcases/:testCaseId", authenticated, instructor, loadTestCase, async (req, res, next) => {
  try {
    const parsed = updateTestCaseSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed);
    const testCase = await repo.updateTestCase(req.testCase.id, parsed.data);
    return res.status(200).json({ testCase });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: { code: "TEST_CASE_POSITION_EXISTS", message: "A test case already exists at that position." } });
    return next(error);
  }
});

router.delete("/testcases/:testCaseId", authenticated, instructor, loadTestCase, async (req, res, next) => {
  try {
    await repo.deleteTestCase(req.testCase.id);
    return res.status(204).end();
  } catch (error) { return next(error); }
});

module.exports = { router };
