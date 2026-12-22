import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSubmission } from "../src/hooks/useSubmission.js";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("../src/api/submissions.js", () => ({ submissionsApi: { create } }));

const problemId = "11111111-1111-4111-8111-111111111111";
const sourceCode = "int main() { return 0; }";
const args = { problemId, sourceCode, availableProblemIds: [problemId] };
const accepted = { submission: { id: "22222222-2222-4222-8222-222222222222", problemId, status: "QUEUED", verdict: null, createdAt: "2026-01-01T00:00:00Z" }, duplicate: false };

describe("submission creation flow", () => {
  beforeEach(() => create.mockReset());

  it("accepts a successful request and retains the confirmed submission ID", async () => {
    create.mockResolvedValue(accepted);
    const { result } = renderHook(() => useSubmission());
    let submission;
    await act(async () => { submission = await result.current.submit(args); });
    expect(submission).toMatchObject({ id: accepted.submission.id, problemId, status: "QUEUED" });
    expect(result.current.lastSubmissionId).toBe(accepted.submission.id);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ problemId, sourceCode, idempotencyKey: expect.any(String) }));
  });

  it("blocks same-tick duplicate calls with a synchronous ref lock", async () => {
    let release;
    create.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const { result } = renderHook(() => useSubmission());
    let first;
    let second;
    act(() => { first = result.current.submit(args); second = result.current.submit(args); });
    expect(create).toHaveBeenCalledTimes(1);
    await act(async () => { release(accepted); await first; await second; });
    expect(result.current.lastSubmissionId).toBe(accepted.submission.id);
  });

  it("shows backend validation errors and clears their invalid key", async () => {
    create.mockRejectedValueOnce({ status: 400, message: "Check the submitted fields." }).mockResolvedValueOnce(accepted);
    const { result } = renderHook(() => useSubmission());
    await act(async () => { await result.current.submit(args); });
    expect(result.current.error).toBe("Check the submitted fields.");
    await act(async () => { await result.current.submit(args); });
    expect(create.mock.calls[0][0].idempotencyKey).not.toBe(create.mock.calls[1][0].idempotencyKey);
  });

  it("keeps one idempotency key for same-payload safe retry after network failure", async () => {
    create.mockRejectedValueOnce({ code: "NETWORK_ERROR", message: "offline" }).mockResolvedValueOnce(accepted);
    const { result } = renderHook(() => useSubmission());
    await act(async () => { await result.current.submit(args); });
    const firstKey = create.mock.calls[0][0].idempotencyKey;
    expect(result.current.error).toBe("offline");
    await act(async () => { await result.current.submit(args); });
    expect(create.mock.calls[1][0].idempotencyKey).toBe(firstKey);
    expect(result.current.lastSubmissionId).toBe(accepted.submission.id);
  });

  it("does not reuse a retry key after the payload changes", async () => {
    create.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(accepted);
    const { result } = renderHook(() => useSubmission());
    await act(async () => { await result.current.submit(args); });
    const previousKey = create.mock.calls[0][0].idempotencyKey;
    await act(async () => { await result.current.submit({ ...args, sourceCode: `${sourceCode}\n` }); });
    expect(create.mock.calls[1][0].idempotencyKey).not.toBe(previousKey);
  });
});
