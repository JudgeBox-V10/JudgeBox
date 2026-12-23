
const express = require("express");
const judge = require("../services/judge.service");

const router = express.Router();

router.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "JudgeBox backend is running",
    timestamp: new Date().toISOString(),
  });
});

router.get("/judge", async (req, res) => {
  const daemon = await judge.health();
  res.status(daemon.ready ? 200 : 503).json({ success: daemon.ready, service: "judge-daemon", ...daemon, timestamp: new Date().toISOString() });
});

module.exports = router;
