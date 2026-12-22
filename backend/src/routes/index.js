const express = require("express");
const healthRoutes = require("./health.routes");
const submissionRoutes = require("./submission.routes");

const router = express.Router();
router.use("/health", healthRoutes);
router.use("/submissions", submissionRoutes);
module.exports = router;
