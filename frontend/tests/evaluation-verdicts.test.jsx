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
