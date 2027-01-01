const express = require("express");
const { getPool } = require("../config/database");
const { requireAuth, requireRole } = require("../auth");
const { createTestCaseRepository } = require("../repositories/testcase.repository");
const { uuidSchema, testCaseSchema, updateTestCaseSchema } = require("../validation/testcase.validation");

const MAX_TEST_CASE_BODY_BYTES = 13 * 1024 * 1024;

function sendValidationError(res, parsed) {
  return res.status(400).json({ error: { code: "INVALID_INPUT", message: "Check the submitted test-case fields.",
    fields: parsed.error.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })) } });
}

function createTestCaseRouter({ pool, repository, authenticate } = {}) {
  const router = express.Router();
  const db = pool || { query: (...args) => getPool().query(...args), connect: (...args) => getPool().connect(...args) };
  const repo = repository || createTestCaseRepository(db);
  const authenticated = authenticate || requireAuth(db);
  const instructor = requireRole("instructor");
  const parseTestCaseBody = express.json({ limit: MAX_TEST_CASE_BODY_BYTES });

  async function loadProblem(req, res, next) {
    try {
      const parsed = uuidSchema.safeParse(req.params.id);
      if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_ID", message: "Problem ID must be a UUID." } });
      const { rows } = await db.query("SELECT p.id, p.creator_id, p.status, u.demo_role AS owner_demo FROM problems p LEFT JOIN users u ON u.id=p.creator_id WHERE p.id = $1", [parsed.data]);
      const problem = rows[0];
      if (!problem) return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
      const owns = req.user.role === "instructor" && problem.creator_id === req.user.id;
      if ((!owns && Boolean(problem.owner_demo) !== Boolean(req.user.demo)) || (problem.status !== "PUBLISHED" && !owns)) return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
      req.problem = problem; req.ownsProblem = owns; return next();
    } catch (error) { return next(error); }
  }
  function requireEditableProblem(req, res, next) {
    if (!req.ownsProblem) {
      return res.status(404).json({ error: { code: "PROBLEM_NOT_FOUND", message: "Problem not found." } });
    }
    if (req.problem.status === "ARCHIVED") {
      return res.status(409).json({ error: { code: "ARCHIVED_PROBLEM", message: "Archived problems cannot be edited." } });
    }
    return next();
  }
  async function loadTestCase(req, res, next) {
    try {
      const parsed = uuidSchema.safeParse(req.params.testCaseId);
      if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_ID", message: "Test-case ID must be a UUID." } });
      const testCase = await repo.getTestCase(parsed.data);
      if (!testCase) return res.status(404).json({ error: { code: "TEST_CASE_NOT_FOUND", message: "Test case not found." } });
      const { rows } = await db.query("SELECT id, creator_id, status FROM problems WHERE id = $1", [testCase.problem_id]);
      if (!rows[0] || rows[0].creator_id !== req.user.id) return res.status(404).json({ error: { code: "TEST_CASE_NOT_FOUND", message: "Test case not found." } });
      if (rows[0].status === "ARCHIVED") {
        return res.status(409).json({ error: { code: "ARCHIVED_PROBLEM", message: "Archived problems cannot be edited." } });
      }
      req.testCase = testCase; return next();
    } catch (error) { return next(error); }
  }

  router.get("/problems/:id/testcases", authenticated, loadProblem, async (req, res, next) => {
    try { return res.status(200).json({ testCases: await repo.listTestCases(req.problem.id, req.ownsProblem) }); }
    catch (error) { return next(error); }
  });
  router.post("/problems/:id/testcases", authenticated, instructor, loadProblem, requireEditableProblem, parseTestCaseBody, async (req, res, next) => {
    try {
      const parsed = testCaseSchema.safeParse(req.body);
      if (!parsed.success) return sendValidationError(res, parsed);
      return res.status(201).json({ testCase: await repo.createTestCase(req.problem.id, parsed.data) });
    } catch (error) {
      if (error.code === "23505") return res.status(409).json({ error: { code: "TEST_CASE_POSITION_EXISTS", message: "A test case already exists at that position." } });
      return next(error);
    }
  });
  router.patch("/testcases/:testCaseId", authenticated, instructor, loadTestCase, parseTestCaseBody, async (req, res, next) => {
    try {
      const parsed = updateTestCaseSchema.safeParse(req.body);
      if (!parsed.success) return sendValidationError(res, parsed);
      return res.status(200).json({ testCase: await repo.updateTestCase(req.testCase.id, parsed.data) });
    } catch (error) {
      if (error.code === "23505") return res.status(409).json({ error: { code: "TEST_CASE_POSITION_EXISTS", message: "A test case already exists at that position." } });
      return next(error);
    }
  });
  router.delete("/testcases/:testCaseId", authenticated, instructor, loadTestCase, async (req, res, next) => {
    try { await repo.deleteTestCase(req.testCase.id); return res.status(204).end(); }
    catch (error) {
      if (error.code === "23503") return res.status(409).json({ error: { code: "TEST_CASE_IN_USE", message: "This test case is referenced by submission history and cannot be deleted." } });
      return next(error);
    }
  });
  return router;
}

module.exports = { createTestCaseRouter, MAX_TEST_CASE_BODY_BYTES };
