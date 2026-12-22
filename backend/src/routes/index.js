
const express = require("express");
const healthRoutes = require("./health.routes");

const router = express.Router();

router.use("/health", healthRoutes);

module.exports = router;

const { router: testcaseRoutes } =
  require("./testcase.routes");

router.use(testcaseRoutes);