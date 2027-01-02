import { describe, expect, it } from "vitest";
import { MAX_SOURCE_BYTES, validateSubmission } from "../src/utils/validation.js";

const problemId = "11111111-1111-4111-8111-111111111111";
describe("submission validation", () => {
  it("requires a selected available problem and nonempty code", () => {
    expect(validateSubmission({ problemId: "", sourceCode: "x", availableProblemIds: [problemId] })).toMatch(/available problem/i);
    expect(validateSubmission({ problemId, sourceCode: "  \n", availableProblemIds: [problemId] })).toMatch(/source code/i);
  });
  it("enforces the backend UTF-8 source limit", () => {
    expect(validateSubmission({ problemId, sourceCode: "x".repeat(MAX_SOURCE_BYTES + 1), availableProblemIds: [problemId] })).toMatch(/256/i);
    expect(validateSubmission({ problemId, sourceCode: "int main(){}", availableProblemIds: [problemId] })).toBe("");
  });
});
