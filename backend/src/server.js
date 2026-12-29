const app = require("./app");
const env = require("./config/env");
const judge = require("./services/judge.service");
const { closePool } = require("./config/database");
const { getResultCollector } = require("./services/resultCollector.runtime");

const collector = getResultCollector();
collector.start();
const server = app.listen(env.port, () => {
  console.log(`JudgeBox backend running in ${env.nodeEnv} mode on port ${env.port}`);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received. Shutting down server...`);
  try {
    // Stop accepting requests before draining background work and closing dependencies.
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await collector.stop();
    judge.close();
    await closePool();
  } catch (error) {
    judge.close();
    console.error("Error during backend shutdown:", error.code || error.name);
    process.exitCode = 1;
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
module.exports = server;
