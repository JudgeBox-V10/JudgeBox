const net = require("node:net");
const { randomUUID } = require("node:crypto");
const { FrameDecoder, encodeFrame, validateResponse } = require("./messageProtocol");

class JudgeCommunicationError extends Error {
  constructor(message, code = "COMMUNICATION_FAILURE", options = {}) {
    super(message, options);
    this.name = "JudgeCommunicationError";
    this.code = code;
    this.uncertain = Boolean(options.uncertain);
  }
}

class JudgeClient {
  constructor({ socketPath, timeoutMs = 5000, connectTimeoutMs = 1000, connectRetries = 2, retryDelayMs = 100 } = {}) {
    if (!socketPath) throw new TypeError("A judge Unix socket path is required.");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || !Number.isInteger(connectTimeoutMs) || connectTimeoutMs < 1 || !Number.isInteger(connectRetries) || connectRetries < 0) {
      throw new TypeError("Invalid judge client timeout or retry configuration.");
    }
    this.socketPath = socketPath;
    this.timeoutMs = timeoutMs;
    this.connectTimeoutMs = connectTimeoutMs;
    this.connectRetries = connectRetries;
    this.retryDelayMs = retryDelayMs;
    this.socket = null;
    this.connecting = null;
    this.decoder = new FrameDecoder();
    this.pending = new Map();
    this.retiredRequestIds = new Set();
    this.closed = false;
  }

  async connect() {
    if (this.closed) throw new JudgeCommunicationError("Judge client is closed.");
    if (this.socket && !this.socket.destroyed) return this.socket;
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve, reject) => {
      const socket = net.createConnection(this.socketPath);
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        reject(error);
      };
      const timer = setTimeout(() => fail(new JudgeCommunicationError("Timed out connecting to judge daemon.", "CONNECTION_TIMEOUT")), this.connectTimeoutMs);
      const onError = (error) => {
        fail(new JudgeCommunicationError(`Could not connect to judge daemon: ${error.message}`, "DAEMON_UNAVAILABLE", { cause: error }));
      };
      socket.once("error", onError);
      socket.once("connect", () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.removeListener("error", onError);
        this.socket = socket;
        this.decoder = new FrameDecoder();
        socket.on("data", (chunk) => this.onData(chunk));
        socket.on("error", (error) => this.onDisconnect(new JudgeCommunicationError(error.message)));
        socket.on("close", () => this.onDisconnect(new JudgeCommunicationError("Judge daemon disconnected.")));
        resolve(socket);
      });
    }).finally(() => { this.connecting = null; });
    return this.connecting;
  }

  onData(chunk) {
    try {
      for (const message of this.decoder.push(chunk)) {
        const pending = this.pending.get(message?.request_id);
        if (!pending) {
          if (this.retiredRequestIds.delete(message?.request_id)) continue;
          const socket = this.socket;
          this.onDisconnect(new JudgeCommunicationError("Judge daemon returned an unknown request_id.", "INVALID_DAEMON_RESPONSE"));
          socket?.destroy();
          return;
        }
        try {
          const response = validateResponse(message, pending.requestId, pending.submissionId);
          clearTimeout(pending.timer);
          this.pending.delete(pending.requestId);
          pending.resolve(response);
        } catch (error) {
          clearTimeout(pending.timer);
          this.pending.delete(pending.requestId);
          pending.reject(error.daemonError ? error : new JudgeCommunicationError(error.message, "INVALID_DAEMON_RESPONSE", { cause: error }));
        }
      }
    } catch (error) {
      const socket = this.socket;
      this.onDisconnect(new JudgeCommunicationError(`Invalid response from judge daemon: ${error.message}`, "INVALID_DAEMON_RESPONSE", { cause: error }));
      socket?.destroy();
    }
  }

  onDisconnect(error) {
    if (this.socket) this.socket = null;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new JudgeCommunicationError(error.message, error.code, { uncertain: pending.written }));
    }
    this.pending.clear();
  }

  async request(type, submissionId = null, payload = {}, { retrySafe = false } = {}) {
    const request = { version: 1, type, request_id: randomUUID(), submission_id: submissionId, payload };
    const frame = encodeFrame(request);
    let attempt = 0;
    while (true) {
      let socket;
      try {
        socket = await this.connect();
      } catch (error) {
        if (attempt++ < this.connectRetries) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
          continue;
        }
        throw error;
      }
      try {
        return await new Promise((resolve, reject) => {
          const pending = { requestId: request.request_id, submissionId, resolve, reject, written: false };
          pending.timer = setTimeout(() => {
            this.pending.delete(pending.requestId);
            this.retiredRequestIds.add(pending.requestId);
            if (this.retiredRequestIds.size > 256) this.retiredRequestIds.delete(this.retiredRequestIds.values().next().value);
            reject(new JudgeCommunicationError("Judge daemon request timed out.", "REQUEST_TIMEOUT", { uncertain: pending.written }));
          }, this.timeoutMs);
          this.pending.set(pending.requestId, pending);
          socket.write(frame, (error) => {
            if (error) {
              clearTimeout(pending.timer);
              this.pending.delete(pending.requestId);
              reject(new JudgeCommunicationError(`Could not write to judge daemon: ${error.message}`, "COMMUNICATION_FAILURE", { uncertain: true, cause: error }));
            } else pending.written = true;
          });
        });
      } catch (error) {
        if (retrySafe && !error.uncertain && attempt++ < this.connectRetries) continue;
        throw error;
      }
    }
  }

  health() { return this.request("HEALTH_REQUEST", null, {}, { retrySafe: true }); }

  submit({ submissionId, sourceCode, language = "cpp", testInput = "", expectedOutput, testCases, limits }) {
    const testPayload = Array.isArray(testCases)
      ? { test_cases: testCases.map(({ input, expectedOutput: expected }) => ({ input, expected_output: expected })) }
      : { test_input: testInput, expected_output: expectedOutput };
    return this.request("SUBMIT_REQUEST", submissionId, { language, source_code: sourceCode, ...testPayload, ...(limits ? { limits } : {}) });
  }
  }

  getStatus(submissionId) { return this.request("STATUS_REQUEST", submissionId, {}, { retrySafe: true }); }
  getResult(submissionId) { return this.request("RESULT_REQUEST", submissionId, {}, { retrySafe: true }); }

  close() {
    this.closed = true;
    const socket = this.socket;
    this.onDisconnect(new JudgeCommunicationError("Judge client is shutting down."));
    socket?.end();
    socket?.destroy();
    this.socket = null;
  }
}

module.exports = { JudgeClient, JudgeCommunicationError };
