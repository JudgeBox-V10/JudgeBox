
const express = require("express");
const healthRoutes = require("./health.routes");
const problemsRoutes = require("./problems.routes");

const router = express.Router();

router.use("/health", healthRoutes);
router.use("/problems", problemsRoutes);

module.exports = router;
