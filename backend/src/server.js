
const app = require("./app");
const env = require("./config/env");
const judge = require("./services/judge.service");

const server = app.listen(env.port, () => {
  console.log(
    `JudgeBox backend running in ${env.nodeEnv} mode on port ${env.port}`
  );
});

// Graceful shutdown
function shutdown(signal) {
  console.log(`${signal} received. Shutting down server...`);

  server.close((error) => {
    judge.close();
    if (error) {
      console.error("Error during server shutdown:", error);
      process.exitCode = 1;
    }

    process.exit();
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

module.exports = server;
