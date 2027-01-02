import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { status, result } = vi.hoisted(() => ({ status: vi.fn(), result: vi.fn() }));
vi.mock("../src/api/submissions.js", () => ({ submissionsApi: { status, result, create: vi.fn() } }));
import { useSubmissionPolling } from "../src/hooks/useSubmissionPolling.js";

const id = "a2222222-2222-4222-8222-222222222222";
const reply = (state) => ({ submission: { id, problemId: "11111111-1111-4111-8111-111111111111", status: state, verdict: null } });
const finalResult = { pending: false, submission: { id, status: "COMPLETED", verdict: "AC" }, summary: { totalTests: 1, passedTests: 1, maxExecutionTimeMs: 2, maxMemoryBytes: 20 }, testResults: [] };
describe("submission status polling", () => {
  beforeEach(() => { status.mockReset(); result.mockReset(); });

  it("follows QUEUED, COMPILING, RUNNING, and COMPLETED before loading the final result", async () => {
    status.mockResolvedValueOnce(reply("QUEUED")).mockResolvedValueOnce(reply("COMPILING")).mockResolvedValueOnce(reply("RUNNING")).mockResolvedValueOnce(reply("COMPLETED"));
    result.mockResolvedValue({ result: finalResult });
    const { result: hook } = renderHook(() => useSubmissionPolling(id, 250));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(hook.current.status?.status).toBe("QUEUED"));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(hook.current.status?.status).toBe("COMPILING"));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(hook.current.status?.status).toBe("RUNNING"));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(hook.current.status?.status).toBe("COMPLETED"));
    await waitFor(() => expect(hook.current.result).toEqual(finalResult));
    expect(status).toHaveBeenCalledTimes(4);
    expect(result).toHaveBeenCalledTimes(1);
    expect(hook.current.polling).toBe(false);
  });

  it("retries a pending final result without polling terminal status again", async () => {
    status.mockResolvedValue(reply("COMPLETED"));
    result.mockResolvedValueOnce({ result: { pending: true } }).mockResolvedValueOnce({ result: finalResult });
    const { result: hook } = renderHook(() => useSubmissionPolling(id, 10));
    await waitFor(() => expect(hook.current.result).toEqual(finalResult));
    expect(status).toHaveBeenCalledTimes(1);
    expect(result).toHaveBeenCalledTimes(2);
    expect(hook.current.polling).toBe(false);
  });

  it("treats FAILED as terminal and loads its public result once", async () => {
    status.mockResolvedValue(reply("FAILED"));
    result.mockResolvedValue({ result: { ...finalResult, submission: { ...finalResult.submission, status: "FAILED", verdict: "CE" } } });
    const { result: hook } = renderHook(() => useSubmissionPolling(id, 1));
    await waitFor(() => expect(hook.current.status?.status).toBe("FAILED"));
    await waitFor(() => expect(hook.current.result?.submission.verdict).toBe("CE"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(status).toHaveBeenCalledTimes(1);
    expect(result).toHaveBeenCalledTimes(1);
    expect(hook.current.polling).toBe(false);
  });

  it("retries transient failures with sequential requests and stops after the retry bound", async () => {
    status.mockRejectedValue({ status: 503, message: "unavailable" });
    const { result: hook } = renderHook(() => useSubmissionPolling(id, 1));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(4));
    expect(hook.current.polling).toBe(false);
    expect(hook.current.error).toMatch(/could not refresh/i);
  });

  it("does not overlap requests while one status response is pending", async () => {
    let release;
    status.mockReturnValueOnce(new Promise((resolve) => { release = resolve; })).mockResolvedValueOnce(reply("RUNNING"));
    const { result: hook } = renderHook(() => useSubmissionPolling(id, 20));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(status).toHaveBeenCalledTimes(1);
    await act(async () => { release(reply("COMPILING")); await Promise.resolve(); });
    expect(hook.current.status?.status).toBe("COMPILING");
    await new Promise((resolve) => setTimeout(resolve, 30));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(2));
  });

  it("aborts an in-flight status request and clears scheduled polling on unmount", async () => {
    let signal;
    status.mockImplementationOnce((_id, options) => {
      signal = options.signal;
      return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true }));
    });
    const { unmount } = renderHook(() => useSubmissionPolling(id, 10));
    await waitFor(() => expect(status).toHaveBeenCalledTimes(1));
    unmount();
    expect(signal.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(status).toHaveBeenCalledTimes(1);
  });
});

it("accepts an uppercase UUID and rejects a mismatched final result", async()=>{
  status.mockResolvedValue(reply("COMPLETED"));
  result.mockResolvedValueOnce({result:{...finalResult,submission:{...finalResult.submission,id:"11111111-1111-4111-8111-111111111111"}}})
    .mockResolvedValueOnce({result:finalResult});
  const {result:hook}=renderHook(()=>useSubmissionPolling(id.toUpperCase(),10));
  await waitFor(()=>expect(hook.current.result).toEqual(finalResult));
  expect(result).toHaveBeenCalledTimes(2);
});
