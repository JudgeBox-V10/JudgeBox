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
    const pending = new Map();
    let input = Buffer.alloc(0), next = 0;
    const failAll = (err) => {
      for (const request of pending.values()) request.reject(err);
      pending.clear();
    };
    socket.on("error", failAll);
    socket.on("close", () => failAll(new Error("Socket closed")));
    socket.on("data", chunk => {
      input = Buffer.concat([input, chunk]);
      while (input.length >= 4) {
        const length = input.readUInt32BE(0);
        if (!length || length > 8 * 1024 * 1024) {
          socket.destroy(new Error("Invalid response length")); return;
        }
        if (input.length < length + 4) return;
        let response;
        try { response = JSON.parse(input.subarray(4, length + 4).toString("utf8")); }
        catch (err) { socket.destroy(err); return; }
        input = input.subarray(length + 4);
        const request = pending.get(response.request_id);
        if (!request) { socket.destroy(new Error("Unknown response ID")); return; }
        pending.delete(response.request_id);
        request.resolve(response);
      }
    });
    function call(type, submission_id, payload = {}) {
      const request_id = `node-${++next}`;
      const data = Buffer.from(JSON.stringify({ version: 1, type, request_id, submission_id, payload }));
      const header = Buffer.alloc(4); header.writeUInt32BE(data.length);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(request_id); reject(new Error("Request timeout"));
        }, 3000);
        pending.set(request_id, {
          resolve: value => { clearTimeout(timer); resolve(value); },
          reject: error => { clearTimeout(timer); reject(error); },
        });
        socket.write(header); socket.write(data);
      });
    }
    assert.equal((await call("HEALTH_REQUEST", null)).payload.ready, true);
    const id = "node-smoke";
    const submission = { language: "cpp", source_code: "#include <iostream>\nint main(){std::cout << 10;}", test_input: "", expected_output: "10" };
    assert.equal((await call("SUBMIT_REQUEST", id, submission)).status, "ACCEPTED");
    const deadline = Date.now() + 30000;
    let result;
    while (Date.now() < deadline) {
      const response = await call("RESULT_REQUEST", id);
      assert.equal(response.submission_id, id);
      if (response.type === "RESULT_RESPONSE") { result = response; break; }
      assert.equal(response.error.code, "RESULT_NOT_READY");
      await sleep(25);
    }
    assert.ok(result, "final result");
    assert.equal(result.payload.verdict, "AC");
    assert.equal(result.payload.actual_output, "10");
    assert.equal((await call("SUBMIT_REQUEST", id, submission)).error.code, "DUPLICATE_SUBMISSION");
    socket.end();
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
main().catch(error => { console.error(error); process.exitCode = 1; });
