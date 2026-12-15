#include "verdict.hpp"

#include <csignal>
#include <cstdlib>
#include <iostream>
#include <optional>
#include <string>

static VerdictInput successful_input() {
    VerdictInput input;
    input.submission_id = "submission-123";

    CompilationResult compilation;
    compilation.succeeded = true;
    input.compilation = compilation;

    ExecutionResult execution;
    execution.termination = ProcessTermination::Exited;
    execution.exit_code = 0;
    execution.duration_ms = 25.5;
    input.execution = execution;

    input.actual_output = "10\n";
    input.expected_output = "10\n";
    input.comparison = OutputComparison::Match;

    return input;
}

static void expect_verdict(
    const std::string& test_name,
    const VerdictInput& input,
    VerdictCode expected
) {
    const EvaluationResult result = generate_verdict(input);

    if (result.verdict != expected) {
        std::cerr << "FAILED: " << test_name << '\n';
        std::exit(EXIT_FAILURE);
    }

    std::cout << "PASSED: " << test_name << '\n';
}

int main() {
    VerdictInput input = successful_input();
    expect_verdict("matching output is Accepted", input, VerdictCode::AC);

    input = successful_input();
    input.comparison = OutputComparison::Mismatch;
    expect_verdict("different output is Wrong Answer", input, VerdictCode::WA);

    input = successful_input();
    input.compilation->succeeded = false;
    input.compilation->diagnostics = "syntax error";
    expect_verdict("compilation failure is CE", input, VerdictCode::CE);

    input = successful_input();
    input.compilation->timed_out = true;
    expect_verdict("compilation timeout is CE", input, VerdictCode::CE);

    input = successful_input();
    input.execution->timed_out = true;
    input.execution->termination = ProcessTermination::Signaled;
    input.execution->signal_number = SIGKILL;
    expect_verdict("confirmed execution timeout is TLE", input, VerdictCode::TLE);

    input = successful_input();
    input.execution->termination = ProcessTermination::Exited;
    input.execution->exit_code = 7;
    expect_verdict("non-zero exit status is RE", input, VerdictCode::RE);

    input = successful_input();
    input.execution->termination = ProcessTermination::Signaled;
    input.execution->signal_number = SIGKILL;
    input.execution->timed_out = false;
    expect_verdict("SIGKILL without timeout evidence is RE", input, VerdictCode::RE);

    input = successful_input();
    input.execution->termination = ProcessTermination::Signaled;
    input.execution->signal_number = SIGSEGV;
    expect_verdict("segmentation fault is RE", input, VerdictCode::RE);

    input = successful_input();
    input.execution->resource_failure_details = "memory limit was reported";
    expect_verdict("reported resource failure is recorded as RE",
                   input, VerdictCode::RE);

    input = successful_input();
    input.comparison = OutputComparison::Truncated;
    expect_verdict("truncated output cannot be Accepted",
                   input, VerdictCode::RE);

    input = successful_input();
    input.expected_output = std::nullopt;
    expect_verdict("missing expected output is IE", input, VerdictCode::IE);

    input = successful_input();
    input.actual_output = "";
    input.expected_output = "";
    input.comparison = OutputComparison::Match;
    expect_verdict("empty matching output is Accepted", input, VerdictCode::AC);

    input = successful_input();
    input.internal_error = true;
    input.internal_error_details = "worker communication failed";
    expect_verdict("internal failure is IE", input, VerdictCode::IE);

    input = successful_input();
    input.execution->termination = ProcessTermination::Unavailable;
    expect_verdict("unavailable process status is IE", input, VerdictCode::IE);

    input = successful_input();
    const EvaluationResult first = generate_verdict(input);
    const EvaluationResult second = generate_verdict(input);
    if (first.verdict != second.verdict ||
        first.description != second.description ||
        first.submission_id != second.submission_id) {
        std::cerr << "FAILED: identical inputs produce identical results\n";
        return EXIT_FAILURE;
    }
    std::cout << "PASSED: identical inputs produce identical results\n";

    if (first.submission_id != "submission-123" ||
        first.execution_duration_ms != std::optional<double>(25.5) ||
        first.exit_code != std::optional<int>(0)) {
        std::cerr << "FAILED: evaluation details are preserved\n";
        return EXIT_FAILURE;
    }
    std::cout << "PASSED: evaluation details are preserved\n";

    std::cout << "All verdict tests passed.\n";
    return EXIT_SUCCESS;
}
