
#include "verdict.hpp"
#include "comparator.hpp"

#include <csignal>

namespace judgebox {

Verdict generateVerdict(
    const Job& job,
    const CompilationResult& compilation,
    const ExecutionResult& execution
) {
    // Validate submission
    if (job.id.empty()) {
        return Verdict::IE;
    }

    // Compilation result
    switch (compilation.status) {
        case CompilationStatus::INTERNAL_ERROR:
        case CompilationStatus::NOT_STARTED:
            return Verdict::IE;

        case CompilationStatus::COMPILE_ERROR:
        case CompilationStatus::TIMEOUT:
            return Verdict::CE;

        case CompilationStatus::SUCCESS:
            break;
    }

    // Execution infrastructure failure
    if (execution.status == ExecutionStatus::INTERNAL_ERROR ||
        execution.status == ExecutionStatus::NOT_STARTED) {
        return Verdict::IE;
    }

    // Time limit exceeded
    if (execution.status == ExecutionStatus::TIME_LIMIT_EXCEEDED ||
        execution.wallTimeExceeded ||
        execution.cpuTimeExceeded) {
        return Verdict::TLE;
    }

    // Runtime error or output limit exceeded
    if (execution.status == ExecutionStatus::RUNTIME_ERROR ||
        execution.status == ExecutionStatus::OUTPUT_LIMIT_EXCEEDED ||
        execution.stdoutTruncated) {
        return Verdict::RE;
    }

    // Other signal-based termination
    if (execution.terminationSignal.has_value()) {
        return Verdict::RE;
    }

    // Missing exit status
    if (!execution.exitCode.has_value()) {
        return Verdict::IE;
    }

    // Abnormal program exit
    if (*execution.exitCode != 0) {
        return Verdict::RE;
    }

    if (execution.status != ExecutionStatus::SUCCESS) {
        return Verdict::IE;
    }

    // Compare actual output with expected output
    const ComparisonResult comparison = compare_output(
        execution.stdoutData,
        job.expectedOutput,
        execution.stdoutTruncated
    );

    switch (comparison.status) {
        case ComparisonStatus::Match:
            return Verdict::AC;

        case ComparisonStatus::Mismatch:
            return Verdict::WA;

        case ComparisonStatus::TruncatedOutput:
            return Verdict::RE;

        case ComparisonStatus::MissingExpectedOutput:
            return Verdict::IE;
    }

    return Verdict::IE;
}

} // namespace judgebox
