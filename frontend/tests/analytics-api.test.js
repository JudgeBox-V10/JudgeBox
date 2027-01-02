import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/api/client.js", () => ({ request: vi.fn() }));
import { request } from "../src/api/client.js";
import { analyticsApi } from "../src/api/analytics.js";

describe("instructor analytics API", () => {
  afterEach(() => vi.clearAllMocks());

  it("sends the same non-empty filters to each analytics endpoint", async () => {
    const signal = new AbortController().signal;
    const filters = { studentId: "student 1", problemId: "problem-2", verdict: "AC", from: "2026-01-01", to: "2026-01-31", empty: "" };
    await analyticsApi.getOverview(filters, { signal });
    await analyticsApi.getVerdicts(filters, { signal });
    await analyticsApi.getActivity(filters, { signal });
    await analyticsApi.getStudents({ ...filters, page: 3, pageSize: 20 }, { signal });
    await analyticsApi.getProblems(filters, { signal });
    await analyticsApi.getExecution(filters, { signal });

    expect(request.mock.calls.map(([path]) => path)).toEqual([
      "/api/analytics/overview?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31",
      "/api/analytics/verdicts?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31",
      "/api/analytics/activity?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31",
      "/api/analytics/students?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31&page=3&pageSize=20",
      "/api/analytics/problems?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31",
      "/api/analytics/execution?studentId=student+1&problemId=problem-2&verdict=AC&from=2026-01-01&to=2026-01-31",
    ]);
    expect(request).toHaveBeenCalledTimes(6);
    for (const [, options] of request.mock.calls) expect(options).toEqual({ signal });
  });

  it("omits empty filters and adds default pagination only for students", async () => {
    await analyticsApi.getOverview({ studentId: "", verdict: "  " });
    await analyticsApi.getStudents({});
    expect(request.mock.calls[0][0]).toBe("/api/analytics/overview");
    expect(request.mock.calls[1][0]).toBe("/api/analytics/students?page=1&pageSize=20");
  });
});
