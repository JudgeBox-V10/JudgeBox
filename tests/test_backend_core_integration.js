// No Express/database dependency: exercise Node's net client against the
// production headless daemon. The backend's TECH-29 client is tested separately.
"use strict";
const assert = require("node:assert/strict");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");
const { createProbe, waitForResult } = require("../scripts/judge-core-probe");

async function verify(probe) {
  assert.equal((await probe.request("HEALTH_REQUEST")).payload.ready, true);
  const id = "node-smoke";
  const submission = { language: "cpp", source_code: "#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout << a+b;}", test_input: "4 6", expected_output: "10" };
  assert.equal((await probe.request("SUBMIT_REQUEST", id, submission)).status, "ACCEPTED");
  assert.equal((await probe.request("STATUS_REQUEST", id)).type, "STATUS_RESPONSE");
  const result = await waitForResult(probe,id);
  assert.equal(result.submission_id, id);
  assert.equal(result.type, "RESULT_RESPONSE");
  assert.equal(result.payload.verdict, "AC");
  assert.equal(result.payload.actual_output, "10");
  assert.equal((await probe.request("SUBMIT_REQUEST", id, submission)).error.code, "DUPLICATE_SUBMISSION");
  assert.equal((await probe.request("STATUS_REQUEST","unknown")).error.code,"SUBMISSION_NOT_FOUND");
}

async function inherited(fd) {
  const probe = createProbe(new net.Socket({fd,readable:true,writable:true}));
  try { await verify(probe); console.log("Node.js to real JudgeBox worker via socketpair passed."); }
  finally { probe.close(); }
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "judgebox-node-"));
  const socketPath = path.join(root, "judge.sock");
  const config = path.join(root, "judgebox.conf");
  fs.writeFileSync(config, `workspaceRoot=${root}/workspaces\nworkerCount=2\n`);
  const child = spawn("./judgebox", ["--config", config, "--socket", socketPath],
    { stdio: ["ignore", "inherit", "inherit"] });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  let socket;
  try {
    const startup = Date.now() + 5000;
    while (!socket && Date.now() < startup) {
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error("Daemon exited before accepting connections.");
      try {
        socket = await new Promise((resolve, reject) => {
          const s = net.createConnection(socketPath);
          s.once("connect", () => resolve(s));
          s.once("error", reject);
        });
      } catch (err) {
        if (err.code !== "ENOENT" && err.code !== "ECONNREFUSED") throw err;
        await sleep(25);
      }
    }
    assert.ok(socket, "daemon listening on Unix socket");
    const probe = createProbe(socket);
    try { await verify(probe); } finally { probe.close(); }
    child.kill("SIGTERM");
    const status = await exited;
    assert.equal(status.code, 0);
    assert.ok(!fs.existsSync(socketPath), "socket cleanup");
    console.log("Node.js to real JudgeBox daemon smoke test passed.");
  } finally {
    if (socket) socket.destroy();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await Promise.race([exited, sleep(5000)]);
      if (child.exitCode === null && child.signalCode === null) {
        // Keep the daemon's own evaluation cleanup preferred; fail loudly.
        child.kill("SIGKILL");
        await exited;
      }
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}
(process.argv[2] === "--fd" ? inherited(Number(process.argv[3])) : main()).catch(error => { console.error(error); process.exitCode = 1; });
