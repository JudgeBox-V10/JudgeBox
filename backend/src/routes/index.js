const express = require("express");
const healthRoutes = require("./health.routes");
const { router: testcaseRoutes } = require("./testcase.routes");

const router = express.Router();
router.use("/health", healthRoutes);
router.use(testcaseRoutes);

module.exports = router;
