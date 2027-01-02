import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const api = vi.hoisted(() => ({
  getOverview: vi.fn(), getVerdicts: vi.fn(), getActivity: vi.fn(), getStudents: vi.fn(), getProblems: vi.fn(), getExecution: vi.fn(),
}));
vi.mock("../src/api/analytics.js", () => ({ analyticsApi: api }));
import AnalyticsPage from "../src/pages/AnalyticsPage.jsx";

const overview = { overview: { totalStudents: 12, totalProblems: 4, totalSubmissions: 31, acceptanceRatePercent: 64.5 } };
const verdicts = { verdicts: { total: 7, verdicts: ["AC", "WA", "CE", "TLE", "RE", "IE"].map((verdict, index) => ({ verdict, count: index + 1, percentage: (index + 1) * 4 })) } };
const activity = { activity: { timezone: "UTC", groupedBy: "day", days: [{ date: "2026-01-12", count: 3 }] } };
const students = { students: [{ studentId: "s-1", name: "Ada Student", totalAttempts: 5, acceptedSubmissions: 2, unsuccessfulSubmissions: 3, acceptanceRatePercent: 40, problemsSolved: 2, lastSubmissionAt: "2026-01-12T12:00:00.000Z" }], pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } };
const problems = { problems: [{ problemId: "p-1", title: "First Problem", difficulty: "Easy", totalAttempts: 0, acceptedSubmissions: 0, unsuccessfulSubmissions: 0, acceptanceRatePercent: 0, distinctStudentsAttempted: 0, distinctStudentsSolved: 0, solveRatePercent: 0 }] };
const execution = { execution: { measurementScope: "Completed evaluations", reachedExecutionSubmissions: 0, timeLimitExceededSubmissions: 0, runtimeErrorSubmissions: 0, compilationErrorSubmissions: 0, timeoutRatePercent: 0, evaluationRecordCount: 0, executionTimeMeasurementCount: 0, executionDurationSubmissionCount: 0, averageExecutionTimeMs: null, maximumExecutionTimeMs: null, memoryMeasurementCount: 0, averageMemoryBytes: null, maximumMemoryBytes: null, cpuTimeMeasurementCount: 0, averageCpuTimeMs: null, maximumCpuTimeMs: null } };
const responseByMethod = { getOverview: overview, getVerdicts: verdicts, getActivity: activity, getStudents: students, getProblems: problems, getExecution: execution };

function renderPage() { return render(<MemoryRouter><AnalyticsPage /></MemoryRouter>); }
function resolveAll() { for (const [key, value] of Object.entries(responseByMethod)) api[key].mockResolvedValue(value); }

describe("Instructor analytics dashboard", () => {
  beforeEach(() => { vi.clearAllMocks(); resolveAll(); });

  it("renders overview, all final verdict categories, UTC activity and performance tables", async () => {
    renderPage();
    expect(await screen.findByText("64.5%")).toBeTruthy();
    for (const label of ["Accepted", "Wrong Answer", "Compilation Error", "Time Limit Exceeded", "Runtime Error", "Internal Error"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByText("2026-01-12")).toBeTruthy();
    expect(screen.getByRole("row", { name: /Ada Student/ })).toBeTruthy();
    expect(screen.getByRole("row", { name: /First Problem/ })).toBeTruthy();
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    expect(api.getOverview).toHaveBeenCalledWith({ studentId: "", problemId: "", verdict: "", from: "", to: "" }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("keeps null measurements unavailable and zero counts as zero", async () => {
    renderPage();
    expect(await screen.findByText("Average execution duration")).toBeTruthy();
    const executionPanel = screen.getByRole("region", { name: "Execution statistics" });
    expect(within(executionPanel).getAllByText("Not available").length).toBeGreaterThan(0);
    expect(within(executionPanel).getByText("Timed out submissions").parentElement.textContent).toContain("0");
  });

  it("announces initial loading and renders empty states for activity, students and problems", async () => {
    let resolveOverview;
    api.getOverview.mockReturnValueOnce(new Promise(resolve => { resolveOverview = resolve; }));
    api.getActivity.mockResolvedValueOnce({ activity: { timezone: "UTC", groupedBy: "day", days: [] } });
    api.getStudents.mockResolvedValueOnce({ students: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
    api.getProblems.mockResolvedValueOnce({ problems: [] });
    renderPage();
    expect(screen.getByText(/Loading overview/)).toBeTruthy();
    resolveOverview(overview);
    expect(await screen.findByText("No submission activity")).toBeTruthy();
    expect(screen.getByText("No student results")).toBeTruthy();
    expect(screen.getByText("No problem results")).toBeTruthy();
  });

  it("resets student pagination on filter changes and sends the shared filters to all endpoints", async () => {
    api.getStudents.mockResolvedValueOnce({ ...students, pagination: { ...students.pagination, page: 2, totalPages: 2, total: 21 } }).mockResolvedValue(students);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(api.getStudents).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, pageSize: 20 }), expect.anything()));
    expect(api.getStudents).toHaveBeenCalledTimes(2);
    for (const method of [api.getOverview, api.getVerdicts, api.getActivity, api.getProblems, api.getExecution]) {
      expect(method).toHaveBeenCalledTimes(1);
    }
    fireEvent.change(screen.getByLabelText("Verdict"), { target: { value: "TLE" } });
    await waitFor(() => expect(api.getStudents).toHaveBeenLastCalledWith(expect.objectContaining({ verdict: "TLE", page: 1, pageSize: 20 }), expect.anything()));
    for (const method of Object.values(api)) expect(method).toHaveBeenLastCalledWith(expect.objectContaining({ verdict: "TLE" }), expect.anything());
  });

  it("explains that student filter choices are populated from browsed eligible result pages", async () => {
    renderPage();
    expect(await screen.findByText(/Student choices come from eligible result pages/)).toBeTruthy();
  });

  it("shows a per-section failure while retaining data and retries it", async () => {
    api.getActivity.mockRejectedValueOnce(new Error("Activity service unavailable")).mockResolvedValue(activity);
    renderPage();
    expect(await screen.findByText("Activity service unavailable")).toBeTruthy();
    expect(screen.getByText("64.5%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry submission activity" }));
    expect(await screen.findByText("2026-01-12")).toBeTruthy();
    expect(api.getActivity).toHaveBeenCalledTimes(2);
  });

  it("rejects an invalid date range without requesting stale filter results", async () => {
    renderPage();
    await screen.findByRole("row", { name: /Ada Student/ });
    const callCount = api.getOverview.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-02-10" } });
    fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2026-02-01" } });
    expect((await screen.findByRole("alert")).textContent).toContain("Start date must be on or before end date");
    expect(api.getOverview).toHaveBeenCalledTimes(callCount + 1);
  });

  it("ignores late responses after filter changes", async () => {
    let resolveOld;
    api.getOverview.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue({ overview: { ...overview.overview, totalSubmissions: 99 } });
    renderPage();
    fireEvent.change(screen.getByLabelText("Verdict"), { target: { value: "AC" } });
    expect(await screen.findByText("99")).toBeTruthy();
    resolveOld({ overview: { ...overview.overview, totalSubmissions: 777 } });
    await waitFor(() => expect(screen.queryByText("777")).toBeNull());
  });
});
