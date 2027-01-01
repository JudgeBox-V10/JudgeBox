import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import EvaluationResult from "../src/components/EvaluationResult.jsx";

describe("safe evaluation result rendering", () => {
  for (const [verdict, label] of [["AC", "Accepted"], ["WA", "Wrong Answer"], ["CE", "Compilation Error"], ["TLE", "Time Limit Exceeded"], ["RE", "Runtime Error"], ["IE", "Internal Error"]]) {
    it(`renders the public ${verdict} verdict`, () => {
      render(<EvaluationResult result={{ pending: false, submission: { verdict }, summary: { totalTests: 2, passedTests: 1, maxExecutionTimeMs: null, maxMemoryBytes: null }, testResults: [{ test: 1, verdict, executionTimeMs: null, memoryBytes: null }] }} />);
      expect(screen.getByRole("heading", { name: label })).toBeTruthy();
      expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
    });
  }

  it("does not render diagnostics or internal path fields if supplied unexpectedly", () => {
    render(<EvaluationResult result={{ pending: false, submission: { verdict: "CE", diagnostics: "secret", internalPath: "/srv/private" }, compilerDiagnostics: "secret", summary: {}, testResults: [] }} />);
    expect(screen.queryByText(/secret|\/srv\/private/)).toBeNull();
  });
});

it("shows actual public output, hidden pass count and real measurements", () => {
  render(<EvaluationResult result={{pending:false,submission:{verdict:"WA"},summary:{totalTests:5,passedTests:3,maxExecutionTimeMs:21,maxMemoryBytes:4096},testResults:[{test:1,verdict:"WA",executionTimeMs:21,cpuTimeMs:2,memoryBytes:4096,feedback:{input:"2 3",expected:"5",actual:"6"}}]}}/>);
  expect(screen.getByText("3 / 5")).toBeTruthy();
  expect(screen.getByText("3/4 passed")).toBeTruthy();
  expect(screen.getByText("Your output")).toBeTruthy();
  expect(screen.getByText("6")).toBeTruthy();
  expect(screen.getByText("2 ms")).toBeTruthy();
});

it("shows sanitized compiler feedback rather than fake execution results", () => {
  render(<EvaluationResult result={{pending:false,submission:{verdict:"CE"},summary:{totalTests:1,passedTests:0},testResults:[{test:1,verdict:"CE",compilationFeedback:"Line 2: expected semicolon"}]}}/>);
  expect(screen.getByText("Line 2: expected semicolon")).toBeTruthy();
  expect(screen.getByText("Not executed")).toBeTruthy();
});

it("shows the exact submitted code and highlights a real compiler line on the receipt", () => {
  render(<EvaluationResult result={{pending:false,submission:{verdict:"CE",sourceCode:"int main() {\n  missing_name;\n}"},compilationFeedback:"Line 2:3: missing_name was not declared",summary:{totalTests:5,passedTests:0},testResults:[]}}/>);
  expect(screen.getByRole("heading",{name:"Submitted source code"})).toBeTruthy();
  const line = screen.getByText("missing_name;").closest("[data-line]");
  expect(line.dataset.line).toBe("2");
  expect(line.classList.contains("source-line-error")).toBe(true);
  expect(screen.getByRole("button",{name:"Line 2:3: missing_name was not declared"})).toBeTruthy();
  expect(screen.getByText("No tests executed.")).toBeTruthy();
});

it("opens the first accepted case and failed cases by default and shows public stderr", () => {
  render(<EvaluationResult result={{pending:false,submission:{verdict:"RE",sourceCode:"int main(){}"},summary:{totalTests:3,passedTests:1},testResults:[
    {test:1,verdict:"AC",feedback:{input:"2 3",expected:"5",actual:"5"}},
    {test:2,verdict:"RE",terminationSignal:11,runtimeFeedback:"invalid index",feedback:{input:"1 0",expected:"1",actual:""}}
  ]}}/>);
  expect(screen.getByText("Visible test 1").closest("details").open).toBe(true);
  expect(screen.getByText("Visible test 2").closest("details").open).toBe(true);
  expect(screen.getByText("SIGSEGV (invalid memory access)")).toBeTruthy();
  expect(screen.getByText("invalid index")).toBeTruthy();
  expect(screen.getByText(/runtime source line is not recorded/)).toBeTruthy();
});

it("allows jumping to a compiler error beyond the first page of submitted source", async () => {
  const { fireEvent } = await import("@testing-library/react");
  const sourceCode = Array.from({length:205},(_,i)=>`line_${i+1}`).join("\n");
  render(<EvaluationResult result={{pending:false,submission:{verdict:"CE",sourceCode},compilationFeedback:"Line 1:1: first error\nLine 204:1: later error",testResults:[]}}/>);
  expect(screen.queryByText("line_204")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Line 204:1: later error"}));
  expect(screen.getByText("line_204").closest("[data-line]").classList.contains("source-line-selected")).toBe(true);
  expect(screen.getByText("Page 2/2")).toBeTruthy();
});
