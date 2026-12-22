const express = require("express");
const { getPool } = require("../config/database");
const { createProblemRepository } = require("../repositories/problem.repository");
const { createProblemController } = require("../controllers/problem.controller");

const router = express.Router();
router.get("/", (req, res, next) => createProblemController(createProblemRepository(getPool())).list(req, res, next));
module.exports = router;
