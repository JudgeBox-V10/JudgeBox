import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const auth = vi.hoisted(() => ({ user: { id: "i-1", role: "instructor", name: "Instructor" }, loading: false }));
const analytics = vi.hoisted(() => ({ getOverview: vi.fn(), getVerdicts: vi.fn(), getActivity: vi.fn(), getStudents: vi.fn(), getProblems: vi.fn(), getExecution: vi.fn() }));
const problems = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("../src/context/AuthContext.jsx", () => ({ AuthProvider: ({ children }) => children, useAuth: () => ({ ...auth, logout: vi.fn() }) }));
vi.mock("../src/api/analytics.js", () => ({ analyticsApi: analytics }));
vi.mock("../src/api/problems.js", () => ({ problemsApi: problems }));
import { AppRoutes } from "../src/App.jsx";

const empty = {
  getOverview: { overview: { totalStudents: 0, totalProblems: 0, totalSubmissions: 0, acceptanceRatePercent: 0 } },
  getVerdicts: { verdicts: { total: 0, verdicts: [] } },
  getActivity: { activity: { days: [] } },
  getStudents: { students: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
  getProblems: { problems: [] },
  getExecution: { execution: {} },
};

describe("analytics route access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const [method, response] of Object.entries(empty)) analytics[method].mockResolvedValue(response);
    problems.list.mockResolvedValue({ problems: [] });
    auth.user = { id: "i-1", role: "instructor", name: "Instructor" };
    auth.loading = false;
  });

  it("lets instructors open the analytics page and shows its navigation link", async () => {
    render(<MemoryRouter initialEntries={["/analytics"]}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Instructor analytics" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Analytics" }).getAttribute("href")).toBe("/analytics");
    expect(within(screen.getByRole("navigation", { name: "Instructor navigation" })).getByRole("link", { name: "Analytics" }).getAttribute("href")).toBe("/analytics");
  });

  it("redirects students to their workspace and hides instructor analytics navigation", async () => {
    auth.user = { id: "s-1", role: "student", name: "Student" };
    render(<MemoryRouter initialEntries={["/analytics"]}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "What will you solve today?" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Analytics" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Instructor navigation" })).toBeNull();
    expect(analytics.getOverview).not.toHaveBeenCalled();
  });

  it("redirects unauthenticated users to the existing login route", async () => {
    auth.user = null;
    render(<MemoryRouter initialEntries={["/analytics"]}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Welcome back." })).toBeTruthy();
    expect(analytics.getOverview).not.toHaveBeenCalled();
  });
});
