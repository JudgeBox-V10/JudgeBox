import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App.jsx";
import { AuthProvider } from "../src/context/AuthContext.jsx";

const { create, status, result, list } = vi.hoisted(() => ({ create: vi.fn(), status: vi.fn(), result: vi.fn(), list: vi.fn() }));
vi.mock("../src/api/submissions.js", () => ({ submissionsApi: { create, status, result } }));
vi.mock("../src/api/problems.js", () => ({ problemsApi: { list } }));

const problemId = "11111111-1111-4111-8111-111111111111";
const submissionId = "22222222-2222-4222-8222-222222222222";
const problem = { id: problemId, title: "Add two numbers", description: "Read two integers and print their sum.", sample: { input: "1 2", output: "3" } };

describe("submission page integration", () => {
  beforeEach(() => {
    create.mockReset(); status.mockReset(); result.mockReset(); list.mockReset();
    list.mockResolvedValue({ problems: [problem] });
    status.mockResolvedValue({ submission: { id: submissionId, problemId, status: "QUEUED", verdict: null } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ user: { id: "student-1", name: "Test Student", role: "student" } }) }));
  });

  it("submits source, retains the returned ID in the route, and polls that confirmed ID", async () => {
    create.mockResolvedValue({ submission: { id: submissionId, problemId, status: "QUEUED" }, duplicate: false });
    render(<AuthProvider><MemoryRouter initialEntries={[`/submissions/new?problem=${problemId}`]}><AppRoutes /></MemoryRouter></AuthProvider>);
    const submit = await screen.findByRole("button", { name: /submit solution/i });
    fireEvent.click(submit);
    expect(await screen.findByRole("heading", { name: /your code is with the judge/i })).toBeTruthy();
    expect(await screen.findByText(submissionId)).toBeTruthy();
    await waitFor(() => expect(status).toHaveBeenCalledWith(submissionId, expect.objectContaining({ signal: expect.any(AbortSignal) })));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ problemId, sourceCode: expect.stringContaining("int main"), idempotencyKey: expect.any(String) }));
  });
  it("shows the submitted code and compiler location directly on the completed guest receipt", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ user: { id: "guest-1", name: "Guest", role: "student", demo: true } }) }));
    status.mockResolvedValue({ submission: { id: submissionId, problemId, status: "COMPLETED", verdict: "CE" } });
    result.mockResolvedValue({ result: { pending: false, submission: { id: submissionId, verdict: "CE", sourceCode: "int main(){\nmissing_name;\n}" }, compilationFeedback: "Line 2:1: missing_name was not declared", summary: { totalTests: 5, passedTests: 0 }, testResults: [] } });
    render(<AuthProvider><MemoryRouter initialEntries={[`/submissions/${submissionId}`]}><AppRoutes /></MemoryRouter></AuthProvider>);
    expect(await screen.findByRole("heading", { name: "Submitted source code" })).toBeTruthy();
    expect(screen.getByText("missing_name;").closest("[data-line]").classList.contains("source-line-error")).toBe(true);
    expect(screen.getByRole("button",{name:"Line 2:1: missing_name was not declared"})).toBeTruthy();
    expect(screen.getByRole("heading",{name:"Compilation Error"})).toBeTruthy();
  });

});
