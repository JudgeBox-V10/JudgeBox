import { describe, expect, it, vi } from "vitest";
import { submissionsApi } from "../src/api/submissions.js";

describe("TECH-34 and TECH-35 submission API contract", () => {
  it("posts the documented source payload and idempotency header", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202, json: async () => ({ submission: { id: "s1", problemId: "p1", status: "QUEUED", verdict: null, createdAt: "now" }, duplicate: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const response = await submissionsApi.create({ problemId: "p1", sourceCode: "int main(){}", idempotencyKey: "key-1" });
    expect(fetchMock).toHaveBeenCalledWith("/api/submissions", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "Idempotency-Key": "key-1", "Content-Type": "application/json" }),
      body: JSON.stringify({ problemId: "p1", language: "cpp", sourceCode: "int main(){}" }),
      credentials: "include",
    }));
    expect(response.submission).toMatchObject({ id: "s1", problemId: "p1", status: "QUEUED" });
  });

  it("reads the documented status and safe public result routes", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ submission: { id: "s1", status: "RUNNING", verdict: null } }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ result: { pending: false, submission: { id: "s1", status: "COMPLETED", verdict: "AC" }, summary: { totalTests: 1, passedTests: 1 }, testResults: [] } }) });
    vi.stubGlobal("fetch", fetchMock);
    expect((await submissionsApi.status("s1")).submission.status).toBe("RUNNING");
    expect((await submissionsApi.result("s1")).result.submission.verdict).toBe("AC");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/submissions/s1/status", "/api/submissions/s1/result"]);
  });
});
