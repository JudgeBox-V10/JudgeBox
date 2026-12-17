
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const backendDir = path.resolve(__dirname, "..");
const serverPath = path.join(backendDir, "src", "server.js");

function getAvailablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();

    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close((error) => {
        if (error) reject(error);
        else resolve(port);
      });
    });

    server.on("error", reject);
  });
}

test("TC-TECH28-01: Backend starts with valid configuration", async () => {
  const port = await getAvailablePort();

  const child = spawn(process.execPath, [serverPath], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      CORS_ORIGIN: "http://localhost:3000",
      BODY_LIMIT: "100kb",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";

  child.stdout.on("data", (data) => {
    output += data.toString();
  });

  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Backend startup timed out."));
      }, 5000);

      child.stdout.on("data", (data) => {
        if (output.includes("JudgeBox backend running")) {
          clearTimeout(timeout);
          resolve();
        }
      });

      child.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });

      child.once("exit", (code) => {
        if (!output.includes("JudgeBox backend running")) {
          clearTimeout(timeout);
          reject(new Error(`Backend exited unexpectedly: ${code}`));
        }
      });
    });

    assert.match(output, /JudgeBox backend running/);
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
    }
  }
});

test("TC-TECH28-02: Missing required configuration prevents startup", () => {
  const result = spawnSync(
    process.execPath,
    ["-e", 'require("./src/config/env.js")'],
    {
      cwd: backendDir,
      encoding: "utf8",
      env: {
        ...process.env,
        NODE_ENV: "",
        PORT: "",
        CORS_ORIGIN: "",
        BODY_LIMIT: "",
      },
    }
  );

  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Missing required environment variable/
  );
});
