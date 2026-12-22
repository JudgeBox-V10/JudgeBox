const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { JudgeClient } = require("../src/socket/judgeClient");
const { FrameDecoder, encodeFrame } = require("../src/socket/messageProtocol");

async function mockServer(handler) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "judgebox-test-"));
  const socketPath = path.join(dir, "judge.sock");
  const server = net.createServer((socket) => {
    const decoder = new FrameDecoder();
    socket.on("data", (chunk) => {
      for (const request of decoder.push(chunk)) handler(request, socket);
    });
  });
  await new Promise((resolve, reject) => server.listen(socketPath, resolve).once("error", reject));
  return { socketPath, async close() { await new Promise((resolve) => server.close(resolve)); await fs.rm(dir, { recursive: true, force: true }); } };
}

test("frames fragmented and coalesced responses and correlates concurrent requests", { skip: process.platform === "win32" ? "Unix domain sockets require Linux in this project" : false }, async () => {
  const server = await mockServer((request, socket) => {
    const response = { version: 1, type: "HEALTH_RESPONSE", request_id: request.request_id, submission_id: null, status: "SUCCESS", payload: { ready: true } };
    const frame = encodeFrame(response);
    socket.responseQueue = (socket.responseQueue || Promise.resolve()).then(() => new Promise((resolve, reject) => {
      socket.write(frame.subarray(0, 3), (error) => error ? reject(error) : socket.write(frame.subarray(3), (nextError) => nextError ? reject(nextError) : resolve()));
    }));
  });
  const client = new JudgeClient({ socketPath: server.socketPath, timeoutMs: 1000 });
  try {
    const values = await Promise.all([client.health(), client.health()]);
    assert.equal(values.length, 2);
    assert.ok(values.every((value) => value.payload.ready));
  } finally { client.close(); await server.close(); }
});

test("rejects unavailable socket with a controlled error", async () => {
  const client = new JudgeClient({ socketPath: path.join(os.tmpdir(), `absent-${process.pid}.sock`), connectRetries: 0, timeoutMs: 100 });
  await assert.rejects(client.health(), (error) => error.code === "DAEMON_UNAVAILABLE");
  client.close();
});

test("does not retry a submission after a response timeout", { skip: process.platform === "win32" ? "Unix domain sockets require Linux in this project" : false }, async () => {
  let count = 0;
  const server = await mockServer(() => { count++; });
  const client = new JudgeClient({ socketPath: server.socketPath, timeoutMs: 30, connectRetries: 3 });
  try {
    await assert.rejects(client.submit({ submissionId: "stable-id", sourceCode: "int main(){}", expectedOutput: "", testInput: "" }), (error) => error.code === "REQUEST_TIMEOUT" && error.uncertain);
    assert.equal(count, 1);
  } finally { client.close(); await server.close(); }
});

test("closes partial decoder state on malformed or oversized responses", () => {
  const decoder = new FrameDecoder(4);
  const header = Buffer.alloc(4); header.writeUInt32BE(5);
  assert.throws(() => decoder.push(header), /oversized/);
  assert.throws(() => decoder.push(Buffer.alloc(0)), /closed/);
});
