const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

function encodeFrame(message, maxBytes = MAX_MESSAGE_BYTES) {
  const payload = Buffer.from(JSON.stringify(message), "utf8");
  if (!payload.length || payload.length > maxBytes || payload.length > 0xffffffff) {
    throw new Error("Invalid or oversized judge protocol message.");
  }
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(payload.length);
  return Buffer.concat([header, payload]);
}

class FrameDecoder {
  constructor(maxBytes = MAX_MESSAGE_BYTES) {
    this.maxBytes = maxBytes;
    this.buffer = Buffer.alloc(0);
    this.failed = false;
  }

  push(chunk) {
    if (this.failed) throw new Error("Frame decoder is closed.");
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const frames = [];
    try {
      while (this.buffer.length >= 4) {
        const length = this.buffer.readUInt32BE(0);
        if (!length || length > this.maxBytes) throw new Error("Invalid or oversized judge frame.");
        if (this.buffer.length < length + 4) break;
        const bytes = this.buffer.subarray(4, length + 4);
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        frames.push(JSON.parse(text));
        this.buffer = this.buffer.subarray(length + 4);
      }
    } catch (error) {
      this.failed = true;
      throw error;
    }
    return frames;
  }
}

function validateResponse(response, expectedRequestId, expectedSubmissionId) {
  if (!response || typeof response !== "object" || Array.isArray(response) ||
      response.version !== 1 || typeof response.type !== "string" ||
      response.request_id !== expectedRequestId ||
      (response.submission_id ?? null) !== (expectedSubmissionId ?? null) ||
      typeof response.status !== "string") {
    throw new Error("Invalid judge daemon response envelope.");
  }
  if (response.type === "ERROR_RESPONSE" || response.status === "ERROR") {
    const error = response.error;
    const failure = new Error(error?.message || "Judge daemon rejected the request.");
    failure.code = error?.code || "COMMUNICATION_FAILURE";
    failure.daemonError = true;
    throw failure;
  }
  return response;
}

module.exports = { MAX_MESSAGE_BYTES, FrameDecoder, encodeFrame, validateResponse };
