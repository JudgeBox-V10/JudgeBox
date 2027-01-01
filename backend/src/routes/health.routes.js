
const express = require("express");
const judge = require("../services/judge.service");
const { getPool } = require("../config/database");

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

function createReadinessHandler({ pool = getPool, health = judge.health } = {}) {
  return async (_req, res) => {
    const database = Promise.resolve().then(() => pool().query({ text: "SELECT 1", query_timeout: 2000 })).then(() => true, () => false);
    const daemon = Promise.resolve().then(() => health()).then(result => result.ready === true, () => false);
    const [databaseReady, judgeReady] = await Promise.all([database, daemon]);
    const ready = databaseReady && judgeReady;
    res.status(ready ? 200 : 503).json({ success: ready, database: databaseReady, judge: judgeReady });
  };
}
router.get("/ready", createReadinessHandler());
module.exports = router;
module.exports.createReadinessHandler = createReadinessHandler;
