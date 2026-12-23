#include "multi_test_evaluator.hpp"

#include "executor.hpp"
#include "verdict.hpp"

#include <algorithm>
#include <set>

namespace judgebox {

MultiTestResult evaluateTestCases(
    const Job& job,
    const CompilationResult& compilation,
    const std::vector<TestCase>& testCases,
    const JudgeConfig& config
) {
    MultiTestResult result;

    result.verdict = Verdict::IE;

    // Validate the submission.
    if (job.id.empty()) {
        result.errorMessage = "Missing job ID.";
        return result;
    }

    // Handle compilation failure.
    if (compilation.status != CompilationStatus::SUCCESS) {
        result.verdict = generateVerdict(
            job,
            compilation,
            ExecutionResult{}
        );

        return result;
    }

    // A multi-test evaluation requires cases.
    if (testCases.empty()) {
        result.errorMessage = "No test cases provided.";
        return result;
    }

    std::set<std::string> ids;
    std::set<int> positions;

    for (const auto& tc : testCases) {

        if (tc.id.empty() ||
            tc.position <= 0 ||
            tc.input.size() > config.maxInputBytes ||
            tc.expectedOutput.size() >
                config.maxExpectedOutputBytes ||
            !ids.insert(tc.id).second ||
            !positions.insert(tc.position).second) {

            result.errorMessage = "Invalid test case.";
            return result;
        }
    }

    // Execute in the configured order.
    auto orderedCases = testCases;

    std::sort(
        orderedCases.begin(),
        orderedCases.end(),
        [](const TestCase& a, const TestCase& b) {
            return a.position < b.position;
        }
    );

    result.verdict = Verdict::AC;

    for (const auto& tc : orderedCases) {

        // Create a separate job description for this input.
        Job currentJob = job;

        currentJob.input = tc.input;
        currentJob.expectedOutput = tc.expectedOutput;

        // Existing executor creates the child process
        // and applies the job's resource limits.
        ExecutionResult execution = execute(
            currentJob,
            compilation,
            config
        );

        // Reuse the existing verdict implementation.
        Verdict verdict = generateVerdict(
            currentJob,
            compilation,
            execution
        );

        TestCaseResult caseResult;

        caseResult.testCaseId = tc.id;
        caseResult.verdict = verdict;
        caseResult.execution = std::move(execution);

        result.results.push_back(
            std::move(caseResult)
        );

        if (verdict == Verdict::AC) {
            ++result.passed;
        } else {
            ++result.failed;

            // Example policy: keep the first failure.
            if (result.verdict == Verdict::AC) {
                result.verdict = verdict;
            }
        }
    }

    return result;
}

}