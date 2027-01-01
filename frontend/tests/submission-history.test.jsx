import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { AppRoutes } from "../src/App.jsx";
import { authApi } from "../src/api/auth.js";
import { submissionHistoryApi } from "../src/api/submissionHistory.js";

vi.mock("../src/api/auth.js", () => ({ authApi: { me: vi.fn(), logout: vi.fn() } }));
vi.mock("../src/api/submissionHistory.js", () => ({ submissionHistoryApi: { list: vi.fn(), detail: vi.fn() } }));
vi.mock("../src/pages/DashboardPage.jsx", () => ({ default: () => <h1>Workspace dashboard</h1> }));
const id = "f1e1b4d2-2f0b-4a5e-8b1a-5b2a0f5f8e01";
function mount(role, url) {
  authApi.me.mockResolvedValue({ user: { id: "u1", name: "Ada", role } });
  return render(<AuthProvider><MemoryRouter initialEntries={[url]}><AppRoutes /></MemoryRouter></AuthProvider>);
}
beforeEach(() => {
  vi.clearAllMocks();
  submissionHistoryApi.list.mockResolvedValue({ submissions: [{ id, problemTitle: "Addition", verdict: "WA", status: "COMPLETED" }], pagination: { page: 1, totalPages: 1 } });
  submissionHistoryApi.detail.mockResolvedValue({ submission: { id, problemTitle: "Addition", verdict: "WA", status: "COMPLETED", sourceCode: "int main(){}", summary: { passedTests: 1, totalTests: 2, maxExecutionTimeMs: 12, maxMemoryBytes: 1024 }, testResults: [{ test: 1, verdict: "AC", executionTimeMs: 12, memoryBytes: 1024 }], runtimeDiagnostics: "internal secret" } });
});
describe("student submission history", () => {
  it("loads the student history through the shared routes", async () => {
    mount("student", "/history");
    expect(await screen.findByRole("heading", { name: "Addition" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Submission history" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Leaderboard" })).toBeTruthy();
    expect(submissionHistoryApi.list).toHaveBeenCalled();
  });
  it("redirects instructors and does not call student APIs", async () => {
    mount("instructor", "/history");
    expect(await screen.findByRole("heading", { name: "Workspace dashboard" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Submission history" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Leaderboard" })).toBeNull();
    expect(submissionHistoryApi.list).not.toHaveBeenCalled();
  });
  it("uses aggregate counts and exposes only safe public results", async () => {
    mount("student", `/submissions/${id}/details`);
    expect(await screen.findByRole("heading", { name: "Public test case breakdown" })).toBeTruthy();
    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(screen.getByText("int main(){}")).toBeTruthy();
    expect(screen.queryByText("internal secret")).toBeNull();
    await waitFor(() => expect(submissionHistoryApi.detail).toHaveBeenCalledWith(id, expect.any(Object)));
  });
});
