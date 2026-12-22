const express = require("express");
const { requireAuth, requireRole } = require("../auth");
const { getPool } = require("../config/database");
const { createSubmissionRepository } = require("../repositories/submission.repository");
const { createResultRepository } = require("../repositories/result.repository");
const { createSubmissionService } = require("../services/submission.service");
const { createSubmissionStatusService } = require("../services/submissionStatus.service");
const { evaluationService } = require("../services/evaluation.service");
const { createSubmissionController } = require("../controllers/submission.controller");
const { createSubmissionStatusController } = require("../controllers/submissionStatus.controller");

const router = express.Router();
const pool = { query: (...args) => getPool().query(...args), connect: () => getPool().connect() };
const submissionRepository = createSubmissionRepository(pool);
const resultRepository = createResultRepository(pool);
const submissionService = createSubmissionService({ submissionRepository, evaluationService });
const statusService = createSubmissionStatusService({ submissionRepository, resultRepository });
const submissionController = createSubmissionController({ submissionService });
const statusController = createSubmissionStatusController({ submissionStatusService: statusService });

router.post("/", requireAuth(pool), requireRole("student"), submissionController.create);
router.get("/:id/status", requireAuth(pool), requireRole("student"), statusController.status);
router.get("/:id/result", requireAuth(pool), requireRole("student"), statusController.result);

module.exports = router;
