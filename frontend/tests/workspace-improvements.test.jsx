import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../src/App.jsx";
import TestCaseManager from "../src/components/TestCaseManager.jsx";
import { readDraft } from "../src/utils/drafts.js";

const auth = vi.hoisted(() => ({ user: { id: "student-1", role: "student", name: "Student" }, loading: false }));
const problems = vi.hoisted(() => ({ list: vi.fn() }));
const cases = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock("../src/context/AuthContext.jsx", () => ({ AuthProvider: ({ children }) => children, useAuth: () => ({ ...auth, logout: vi.fn() }) }));
vi.mock("../src/api/problems.js", () => ({ problemsApi: problems }));
vi.mock("../src/api/testCases.js", () => ({ testCasesApi: cases }));

const a = { id: "11111111-1111-4111-8111-111111111111", title: "Addition", description: "Add integers.", difficulty: "Easy", inputSpecification: "Two integers", outputSpecification: "Their sum", status: "DRAFT" };
const b = { id: "22222222-2222-4222-8222-222222222222", title: "Graph paths", description: "Find a path.", difficulty: "Hard", status: "PUBLISHED" };
const sample = { id: "sample", position: 1, input: "1 2", expected_output: "3", is_hidden: false };
const hidden = { id: "hidden", position: 2, input: "2 3", expected_output: "5", is_hidden: true };

const mount = url => render(<MemoryRouter initialEntries={[url]}><AppRoutes /></MemoryRouter>);
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  auth.user = { id: "student-1", role: "student", name: "Student" };
  problems.list.mockResolvedValue({ problems: [a,b] });
  cases.list.mockResolvedValue({ testCases: [sample,hidden] });
  cases.create.mockResolvedValue({});
  cases.update.mockResolvedValue({});
  cases.remove.mockResolvedValue(null);
  vi.stubGlobal("confirm", vi.fn(() => true));
});

describe("role-aware workspace", () => {
  it("shows search and difficulty filtering on real problem data", async () => {
    mount("/");
    await screen.findByRole("link", { name: "Solve Addition" });
    fireEvent.change(screen.getByLabelText("Search problems"), { target: { value: "graph" } });
    expect(screen.queryByRole("link", { name: "Solve Addition" })).toBeNull();
    expect(screen.getByRole("link", { name: "Solve Graph paths" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Difficulty"), { target: { value: "Easy" } });
    expect(screen.getByText("No matching problems")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("link", { name: "Solve Addition" })).toBeTruthy();
  });
  it("loads instructor-owned problems and blocks student submission routes", async () => {
    auth.user = { id: "instructor-1", role: "instructor", name: "Instructor" };
    mount("/submissions/new");
    expect(await screen.findByRole("heading", { name: "Manage your classroom" })).toBeTruthy();
    await waitFor(() => expect(problems.list).toHaveBeenCalledWith({ management: true }, expect.anything()));
    expect(screen.queryByRole("button", { name: "Submit solution" })).toBeNull();
    expect(within(screen.getByRole("navigation", { name: "Instructor navigation" })).getByRole("link", { name: "Problem management" })).toBeTruthy();
  });
  it("shows input and output specifications and independently saves each problem draft", async () => {
    mount(`/submissions/new?problem=${a.id}`);
    const editor = await screen.findByLabelText("C++ source code");
    expect(screen.getByText("Two integers")).toBeTruthy();
    expect(screen.getByText("Their sum")).toBeTruthy();
    fireEvent.change(editor, { target: { value: "int main(){return 42;}" } });
    fireEvent.change(screen.getByLabelText("Problem"), { target: { value: b.id } });
    expect(screen.getByLabelText("C++ source code").value).not.toContain("return 42");
    fireEvent.change(screen.getByLabelText("Problem"), { target: { value: a.id } });
    expect(screen.getByLabelText("C++ source code").value).toContain("return 42");
    expect(readDraft("another-user", a.id, "fallback")).toBe("fallback");
  });
  it("does not silently change an unavailable problem to another problem", async () => {
    mount("/submissions/new?problem=missing");
    expect(await screen.findByRole("heading", { name: "Problem unavailable" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit solution" })).toBeNull();
  });
});

describe("instructor test case manager", () => {
  it("creates hidden cases using the server field names", async () => {
    render(<TestCaseManager problem={a}/>);
    fireEvent.click(await screen.findByRole("button", { name: "Add test case" }));
    expect(screen.getByLabelText("Position").value).toBe("3");
    fireEvent.change(screen.getByLabelText("Test input"), { target: { value: "7 8" } });
    fireEvent.change(screen.getByLabelText("Expected output"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Save test case" }));
    await waitFor(() => expect(cases.create).toHaveBeenCalledWith(a.id, {position:3,input:"7 8",expected_output:"15",is_hidden:true}));
    expect(await screen.findByText("Test case saved.")).toBeTruthy();
  });
  it("edits or deletes evaluation cases but protects the sample position", async () => {
    render(<TestCaseManager problem={a}/>);
    fireEvent.click(await screen.findByRole("button", { name: "Edit case 2" }));
    expect(screen.queryByRole("button", { name: "Edit case 1" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Expected output"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save test case" }));
    await waitFor(() => expect(cases.update).toHaveBeenCalledWith(hidden.id, expect.objectContaining({ expected_output:"6", position:2 })));
    fireEvent.click(await screen.findByRole("button", { name: "Delete case 2" }));
    await waitFor(() => expect(cases.remove).toHaveBeenCalledWith(hidden.id));
  });
  it("makes published test cases read-only", async () => {
    render(<TestCaseManager problem={b}/>);
    await screen.findByText("1 hidden");
    expect(screen.queryByRole("button", {name:"Add test case"})).toBeNull();
    expect(screen.queryByRole("button", {name:"Edit case 2"})).toBeNull();
  });
});
