const express = require("express");
const { getPool } = require("../config/database");

const {
  requireAuth,
  requireRole
} = require("../auth");

const repo = require("../repositories/testcase.repository");

const {
  uuidSchema,
  testCaseSchema,
  updateTestCaseSchema
} = require("../validation/testcase.validation");

const router = express.Router();

const pool = {
  query: (...args) => getPool().query(...args),
  connect: (...args) => getPool().connect(...args)
};

const authenticated = requireAuth(pool);
const instructor = requireRole("instructor");

router.get("/problems/:id/testcases",
  authenticated,
  async (req, res, next) => {
    try {
      const id = uuidSchema.parse(req.params.id);

      // Public cases only for this general retrieval route.
      const cases = await repo.listTestCases(id, false);

      res.json({ testCases: cases });
    } catch (error) {
      next(error);
    }
  }
);

module.exports = {
  router,
  authenticated,
  instructor
};