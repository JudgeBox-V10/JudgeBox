export const MAX_SOURCE_BYTES = 256 * 1024;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function sourceByteLength(source) {
  return new TextEncoder().encode(source).byteLength;
}

export function validateSubmission({ problemId, sourceCode, availableProblemIds = [] }) {
  if (typeof problemId !== "string" || !UUID_PATTERN.test(problemId) || !availableProblemIds.includes(problemId)) {
    return "Choose an available problem before submitting.";
  }
  if (typeof sourceCode !== "string" || !sourceCode.trim()) return "Add some C++ source code before submitting.";
  if (sourceByteLength(sourceCode) > MAX_SOURCE_BYTES) return "Source code must be 256 KiB or smaller.";
  return "";
}

export function createIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
