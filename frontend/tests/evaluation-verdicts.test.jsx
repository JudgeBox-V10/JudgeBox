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
