const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs/promises");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { JudgeClient } = require("../src/socket/judgeClient");
const { FrameDecoder, encodeFrame } = require("../src/socket/messageProtocol");
const { createEvaluationService } = require("../src/services/judgeEvaluation.service");

async function mockServer(handler, existing = null) {
  const dir = existing?.dir || await fs.mkdtemp(path.join(os.tmpdir(), "judgebox-test-"));
  const socketPath = existing?.socketPath || path.join(dir, "judge.sock");
  const clients = new Set();
  const server = net.createServer((socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    const decoder = new FrameDecoder();
    socket.on("data", (chunk) => {
      for (const request of decoder.push(chunk)) handler(request, socket);
    });
  });
  await new Promise((resolve, reject) => server.listen(socketPath, resolve).once("error", reject));
  let stopped = false;
  return {
    socketPath, dir,
    async stop() {
      if (stopped) return;
      stopped = true;
      for (const socket of clients) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(socketPath, { force: true });
    },
    async close() { await this.stop(); await fs.rm(dir, { recursive: true, force: true }); },
  };
}

const unixSocketOnly = { skip: process.platform === "win32" ? "Unix domain sockets require Linux in this project" : false };

test("evaluator forwards execution limits through the JudgeClient v1 socket frame", async () => {
  const originalCreateConnection = net.createConnection;
  const received = [];
  net.createConnection = () => {
    const { EventEmitter } = require("node:events");
    const socket = new EventEmitter();
    socket.destroyed = false;
    socket.destroy = () => { socket.destroyed = true; };
    socket.end = () => {};
    socket.write = (frame, callback) => {
      const request = new FrameDecoder().push(frame)[0];
      received.push(request);
      callback?.(null);
      queueMicrotask(() => socket.emit("data", encodeFrame({
        version: 1,
        type: "SUBMIT_ACK",
        request_id: request.request_id,
        submission_id: request.submission_id,
        status: "ACCEPTED",
        payload: { job_state: "QUEUED" },
      })));
      return true;
    };
    queueMicrotask(() => socket.emit("connect"));
    return socket;
  };

  const client = new JudgeClient({ socketPath: "mock-judge-socket", connectRetries: 0 });
  const evaluator = createEvaluationService(client);
  const request = {
    submissionId: "wire-limits",
    sourceCode: "int main(){}",
    testCases: [{ input: "1", expectedOutput: "1" }],
    limits: { wall_time_ms: 725, memory_mib: 32 },
  };
  try {
    await evaluator.submit(request);
    assert.equal(received.length, 1);
    assert.deepEqual(Object.keys(received[0]).sort(), ["payload", "request_id", "submission_id", "type", "version"]);
    assert.equal(received[0].version, 1);
    assert.equal(received[0].type, "SUBMIT_REQUEST");
    assert.equal(received[0].submission_id, "wire-limits");
    assert.deepEqual(received[0].payload.limits, { wall_time_ms: 725, memory_mib: 32 });
    assert.deepEqual(received[0].payload.test_cases, [{ input: "1", expected_output: "1" }]);
    assert.equal(Object.hasOwn(received[0].payload, "cpu_time_seconds"), false);

    await assert.rejects(evaluator.submit({ ...request, limits: { wall_time_ms: 5001, memory_mib: 32 } }), /daemon-supported bounds/);
    assert.equal(received.length, 1, "unsupported limits are rejected before another socket frame is sent");
  } finally {
    client.close();
    net.createConnection = originalCreateConnection;
  }
});

test("frames fragmented responses and correlates concurrent requests", unixSocketOnly, async () => {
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

test("does not retry a submission after a response timeout", unixSocketOnly, async () => {
  let count = 0;
  const server = await mockServer(() => { count++; });
  const client = new JudgeClient({ socketPath: server.socketPath, timeoutMs: 30, connectRetries: 3 });
  try {
    await assert.rejects(client.submit({ submissionId: "stable-id", sourceCode: "int main(){}", expectedOutput: "", testInput: "" }), (error) => error.code === "REQUEST_TIMEOUT" && error.uncertain);
    assert.equal(count, 1);
  } finally { client.close(); await server.close(); }
});

test("rejects malformed daemon JSON and mismatched request/submission identifiers", unixSocketOnly, async () => {
  const malformed = await mockServer((_request, socket) => {
    const header = Buffer.alloc(4); header.writeUInt32BE(1);
    socket.write(Buffer.concat([header, Buffer.from("{")]));
  });
  const malformedClient = new JudgeClient({ socketPath: malformed.socketPath, timeoutMs: 500 });
  try {
    await assert.rejects(malformedClient.health(), (error) => error.code === "INVALID_DAEMON_RESPONSE");
  } finally { malformedClient.close(); await malformed.close(); }

  const wrongRequest = await mockServer((request, socket) => {
    socket.write(encodeFrame({ version: 1, type: "HEALTH_RESPONSE", request_id: "not-the-request", submission_id: null, status: "SUCCESS", payload: { ready: true } }));
  });
  const wrongRequestClient = new JudgeClient({ socketPath: wrongRequest.socketPath, timeoutMs: 500 });
  try {
    await assert.rejects(wrongRequestClient.health(), (error) => error.code === "INVALID_DAEMON_RESPONSE");
  } finally { wrongRequestClient.close(); await wrongRequest.close(); }

  const wrongSubmission = await mockServer((request, socket) => {
    socket.write(encodeFrame({ version: 1, type: "STATUS_RESPONSE", request_id: request.request_id, submission_id: "wrong-id", status: "SUCCESS", payload: { job_state: "QUEUED" } }));
  });
  const wrongSubmissionClient = new JudgeClient({ socketPath: wrongSubmission.socketPath, timeoutMs: 500 });
  try {
    await assert.rejects(wrongSubmissionClient.getStatus("expected-id"), (error) => error.code === "INVALID_DAEMON_RESPONSE");
  } finally { wrongSubmissionClient.close(); await wrongSubmission.close(); }
});

test("rejects all pending requests when the daemon disconnects", unixSocketOnly, async () => {
  let requestCount = 0;
  let receivedResolve;
  const received = new Promise((resolve) => { receivedResolve = resolve; });
  const server = await mockServer((_request, socket) => {
    if (++requestCount === 2) receivedResolve(socket);
  });
  const client = new JudgeClient({ socketPath: server.socketPath, timeoutMs: 1000 });
  try {
    const pending = [client.health(), client.health()];
    const socket = await received;
    socket.destroy();
    const settled = await Promise.allSettled(pending);
    assert.ok(settled.every((entry) => entry.status === "rejected"));
    assert.ok(settled.every((entry) => ["COMMUNICATION_FAILURE", "CONNECTION_TIMEOUT"].includes(entry.reason.code)));
  } finally { client.close(); await server.close(); }
});

test("bounds connection establishment and destroys timed-out sockets", async () => {
  const original = net.createConnection;
  let fakeSocket;
  net.createConnection = () => {
    const { EventEmitter } = require("node:events");
    fakeSocket = new EventEmitter();
    fakeSocket.destroyed = false;
    fakeSocket.destroy = () => { fakeSocket.destroyed = true; };
    return fakeSocket;
  };
  const client = new JudgeClient({ socketPath: "unused", connectTimeoutMs: 20, connectRetries: 0 });
  try {
    await assert.rejects(client.health(), (error) => error.code === "CONNECTION_TIMEOUT");
    assert.equal(fakeSocket.destroyed, true);
  } finally { client.close(); net.createConnection = original; }
});

test("reconnects after the daemon restarts", unixSocketOnly, async () => {
  const first = await mockServer((request, socket) => {
    socket.write(encodeFrame({ version: 1, type: "HEALTH_RESPONSE", request_id: request.request_id, submission_id: null, status: "SUCCESS", payload: { ready: true } }));
  });
  const client = new JudgeClient({ socketPath: first.socketPath, timeoutMs: 500, connectRetries: 0 });
  let second;
  try {
    assert.equal((await client.health()).payload.ready, true);
    await first.stop();
    second = await mockServer((request, socket) => {
      socket.write(encodeFrame({ version: 1, type: "HEALTH_RESPONSE", request_id: request.request_id, submission_id: null, status: "SUCCESS", payload: { ready: true } }));
    }, first);
    assert.equal((await client.health()).payload.ready, true);
  } finally { client.close(); if (second) await second.close(); else await first.close(); }
});

test("closes partial decoder state on malformed or oversized responses", () => {
  const decoder = new FrameDecoder(4);
  const header = Buffer.alloc(4); header.writeUInt32BE(5);
  assert.throws(() => decoder.push(header), /oversized/);
  assert.throws(() => decoder.push(Buffer.alloc(0)), /closed/);
});

test("serializes multi-test submissions in the daemon socket protocol", unixSocketOnly, async () => {
  let received;
  const server = await mockServer((request, socket) => {
    received = request;
    socket.write(encodeFrame({
      version: 1, type: "SUBMIT_ACK", request_id: request.request_id,
      submission_id: request.submission_id, status: "ACCEPTED", payload: { job_state: "QUEUED" },
    }));
  });
  const client = new JudgeClient({ socketPath: server.socketPath, timeoutMs: 500 });
  try {
    const ack = await client.submit({
      submissionId: "multi-client",
      sourceCode: "int main(){}",
      testCases: [{ input: "2", expectedOutput: "4" }, { input: "3", expectedOutput: "6" }],
    });
    assert.equal(ack.type, "SUBMIT_ACK");
    assert.deepEqual(received.payload.test_cases, [
      { input: "2", expected_output: "4" },
      { input: "3", expected_output: "6" },
    ]);
    assert.equal(Object.hasOwn(received.payload, "test_input"), false);
  } finally { client.close(); await server.close(); }
});
