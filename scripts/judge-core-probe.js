// Development/reference client for TECH-27. Production backend policy and
// service implementation belong to TECH-29.
"use strict";
const net = require("node:net");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { TextDecoder } = require("node:util");
const { setTimeout: sleep } = require("node:timers/promises");
const MAX_FRAME = 8 * 1024 * 1024;
const RESPONSE_TYPES = {
  HEALTH_REQUEST: "HEALTH_RESPONSE", SUBMIT_REQUEST: "SUBMIT_ACK",
  STATUS_REQUEST: "STATUS_RESPONSE", RESULT_REQUEST: "RESULT_RESPONSE",
};
function encodeFrame(message) {
  const bytes = Buffer.from(JSON.stringify(message), "utf8");
  if (!bytes.length || bytes.length > MAX_FRAME) throw new Error("Invalid frame length");
  const header = Buffer.alloc(4);
  header.writeUInt32BE(bytes.length);
  return Buffer.concat([header, bytes]);
}
// Sequential development requests only. A failed connection is never retried
// automatically; after an uncertain submission, look up its original ID.
function createProbe(socket, timeoutMs = 5000) {
  let pending = null, failed = false, buffer = Buffer.alloc(0);
  function fail(error) {
    if (failed) return;
    failed = true;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      pending = null;
    }
    socket.destroy();
  }
  socket.on("error", fail);
  socket.on("close", () => fail(new Error("Judge connection closed")));
  socket.on("data", chunk => {
    if (failed) return;
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const size = buffer.readUInt32BE(0);
      if (!size || size > MAX_FRAME) return fail(new Error("Invalid response frame length"));
      if (buffer.length < size + 4) return;
      let response;
      try {
        response = JSON.parse(new TextDecoder("utf-8", { fatal: true })
          .decode(buffer.subarray(4, size + 4)));
      } catch { return fail(new Error("Malformed response JSON or UTF-8")); }
      buffer = buffer.subarray(size + 4);
      if (!pending || !response || response.version !== 1 ||
          response.request_id !== pending.requestId ||
          response.submission_id !== pending.submissionId ||
          (response.type !== pending.responseType && response.type !== "ERROR_RESPONSE"))
        return fail(new Error("Unexpected response identity, type or version"));
      if (response.type === "ERROR_RESPONSE"
        ? response.status !== "ERROR" || typeof response.error?.code !== "string"
        : response.status !== pending.expectedStatus || !response.payload ||
          typeof response.payload !== "object" || Array.isArray(response.payload))
        return fail(new Error("Malformed response envelope"));
      const active = pending;
      pending = null;
      clearTimeout(active.timer);
      active.resolve(response);
    }
  });
  return {
    request(type, submissionId = null, payload = {}) {
      if (failed || socket.destroyed || pending)
        return Promise.reject(new Error("Connection closed or request already in flight"));
      const responseType = RESPONSE_TYPES[type];
      if (!responseType) return Promise.reject(new Error("Unsupported probe request"));
      const requestId = crypto.randomUUID();
      let frame;
      try { frame = encodeFrame({ version: 1, type, request_id: requestId,
        submission_id: submissionId, payload }); }
      catch (error) { return Promise.reject(error); }
      return new Promise((resolve, reject) => {
        pending = { requestId, submissionId, responseType, resolve, reject,
          expectedStatus: type === "SUBMIT_REQUEST" ? "ACCEPTED" : "SUCCESS",
          timer: setTimeout(() => fail(new Error("Judge request timed out")), timeoutMs) };
        socket.write(frame, error => { if (error) fail(error); });
      });
    },
    close() { fail(new Error("Probe closed")); },
  };
}
async function connectProbe(socketPath, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    const timer = setTimeout(() => socket.destroy(new Error("Judge connection timed out")), timeoutMs);
    const onError = error => { clearTimeout(timer); reject(error); };
    socket.once("error", onError);
    socket.once("connect", () => {
      clearTimeout(timer);
      socket.removeListener("error", onError);
      resolve(createProbe(socket, timeoutMs));
    });
  });
}
async function waitForResult(probe, id, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const response = await probe.request("RESULT_REQUEST", id);
    if (response.type !== "ERROR_RESPONSE" || response.error.code !== "RESULT_NOT_READY")
      return response;
    await sleep(100);
  }
  throw new Error("Evaluation is still pending; retrieve the existing ID later.");
}
function usage() {
  console.error("Usage: JUDGE_SOCKET_PATH=/absolute/path node scripts/judge-core-probe.js health");
  console.error("       node scripts/judge-core-probe.js submit|evaluate ID source.cpp input.txt expected.txt");
  console.error("       node scripts/judge-core-probe.js status|result ID");
}
async function main() {
  const [command, id, source, input, expected, ...extra] = process.argv.slice(2);
  if (extra.length || !["health", "submit", "evaluate", "status", "result"].includes(command) ||
      (command === "health" ? id !== undefined : !id) ||
      (["submit", "evaluate"].includes(command) ? !source || !input || !expected : source !== undefined)) {
    usage(); process.exitCode = 2; return;
  }
  let payload;
  if (["submit", "evaluate"].includes(command)) {
    const read = file => {
      if (fs.statSync(file).size > MAX_FRAME) throw new Error("Fixture exceeds frame limit");
      return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
    };
    payload = { language: "cpp", source_code: read(source),
      test_input: read(input), expected_output: read(expected) };
  }
  const probe = await connectProbe(process.env.JUDGE_SOCKET_PATH || "/tmp/judgebox-run/judge.sock");
  try {
    let response;
    if (command === "health") response = await probe.request("HEALTH_REQUEST");
    else if (command === "status") response = await probe.request("STATUS_REQUEST", id);
    else if (command === "result") response = await probe.request("RESULT_REQUEST", id);
    else {
      response = await probe.request("SUBMIT_REQUEST", id, payload);
      if (command === "evaluate" && response.type === "SUBMIT_ACK") {
        console.error("Accepted submission:", id);
        response = await waitForResult(probe, id);
      }
    }
    console.log(JSON.stringify(response, null, 2));
    if (response.type === "ERROR_RESPONSE") process.exitCode = 1;
  } finally { probe.close(); }
}
module.exports = { encodeFrame, createProbe, connectProbe, waitForResult };
if (require.main === module) main().catch(error => {
  console.error(error.message); process.exitCode = 1;
});
