<<<<<<< HEAD
#include "verdict.hpp"

namespace judgebox {

Verdict generateVerdict(
    const Job& job,
    const CompilationResult& compilation,
    const ExecutionResult& execution
) {
    (void)job;

    if (compilation.status == CompilationStatus::COMPILE_ERROR)
        return Verdict::CE;

    if (compilation.status != CompilationStatus::SUCCESS)
        return Verdict::IE;

    if (execution.status == ExecutionStatus::TIME_LIMIT_EXCEEDED)
        return Verdict::TLE;

    if (execution.status == ExecutionStatus::RUNTIME_ERROR)
        return Verdict::RE;

    if (execution.status != ExecutionStatus::SUCCESS)
        return Verdict::IE;

    return Verdict::AC;
}

} // namespace judgebox
=======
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

    // Confirmed execution timeout
    if (execution.status == ExecutionStatus::TIME_LIMIT_EXCEEDED ||
        execution.wallTimeExceeded ||
        execution.cpuTimeExceeded ||
        execution.terminationSignal == SIGXCPU) {
        return Verdict::TLE;
    }

    // Runtime or output limit failure
    if (execution.status == ExecutionStatus::RUNTIME_ERROR ||
        execution.status == ExecutionStatus::OUTPUT_LIMIT_EXCEEDED ||
        execution.stdoutTruncated) {
        return Verdict::RE;
    }

    // Signal-based termination
    if (execution.terminationSignal.has_value()) {
        return Verdict::RE;
    }

    // Missing exit status
    if (!execution.exitCode.has_value()) {
        return Verdict::IE;
    }

    // Abnormal exit
    if (*execution.exitCode != 0) {
        return Verdict::RE;
    }

    if (execution.status != ExecutionStatus::SUCCESS) {
        return Verdict::IE;
    }

    // Use the existing TECH-14 comparator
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
>>>>>>> origin/develop
