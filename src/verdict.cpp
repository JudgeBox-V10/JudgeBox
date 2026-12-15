#include "verdict.hpp"

#include <string>

EvaluationResult generate_verdict(const VerdictInput& input) {
    EvaluationResult result;
    result.submission_id = input.submission_id;

    if (input.compilation) {
        result.compiler_diagnostics = input.compilation->diagnostics;
    }

    if (input.execution) {
        result.execution_duration_ms = input.execution->duration_ms;
        result.resource_failure_details =
            input.execution->resource_failure_details;
        result.exit_code = input.execution->exit_code;
        result.termination_signal = input.execution->signal_number;
    }

    const auto finish = [&result](VerdictCode code, std::string description) {
        result.verdict = code;
        result.description = std::move(description);
        return result;
    };

    if (input.submission_id.empty()) {
        result.internal_error_details = "Submission ID is missing.";
        return finish(VerdictCode::IE, "Invalid submission ID.");
    }

    if (input.internal_error) {
        result.internal_error_details = input.internal_error_details;
        if (result.internal_error_details.empty()) {
            result.internal_error_details =
                "An internal JudgeBox failure occurred.";
        }
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (!input.compilation) {
        result.internal_error_details = "Compilation result is unavailable.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (input.compilation->internal_error) {
        result.internal_error_details = "Compilation infrastructure failed.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (input.compilation->timed_out) {
        return finish(
            VerdictCode::CE,
            "Compilation timed out. " + input.compilation->diagnostics
        );
    }

    if (!input.compilation->succeeded) {
        return finish(
            VerdictCode::CE,
            "Compilation failed. " + input.compilation->diagnostics
        );
    }

    if (!input.execution) {
        result.internal_error_details =
            "Execution result is missing after successful compilation.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (input.execution->internal_error) {
        result.internal_error_details = "Execution infrastructure failed.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    // A confirmed timeout takes precedence over the signal used to stop the
    // process. SIGKILL alone does not prove that a timeout occurred.
    if (input.execution->timed_out) {
        return finish(
            VerdictCode::TLE,
            "Execution exceeded its time limit."
        );
    }

    if (input.execution->termination == ProcessTermination::Unavailable ||
        input.execution->termination == ProcessTermination::Unknown) {
        result.internal_error_details =
            "Process termination status is unavailable or invalid.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (input.execution->termination == ProcessTermination::Signaled) {
        if (!input.execution->signal_number) {
            result.internal_error_details =
                "The terminating signal number is unavailable.";
            return finish(VerdictCode::IE, result.internal_error_details);
        }

        return finish(
            VerdictCode::RE,
            "Execution terminated by signal " +
                std::to_string(*input.execution->signal_number) + "."
        );
    }

    if (input.execution->termination == ProcessTermination::Exited) {
        if (!input.execution->exit_code) {
            result.internal_error_details =
                "The normal exit code is unavailable.";
            return finish(VerdictCode::IE, result.internal_error_details);
        }

        if (*input.execution->exit_code != 0) {
            return finish(
                VerdictCode::RE,
                "Execution exited with status " +
                    std::to_string(*input.execution->exit_code) + "."
            );
        }
    }

    // Record a reported resource failure without inventing an MLE/OLE verdict.
    // A generic runtime error is used because those verdicts are not supported.
    if (!input.execution->resource_failure_details.empty()) {
        return finish(
            VerdictCode::RE,
            "Execution failed: " + input.execution->resource_failure_details
        );
    }

    if (!input.actual_output) {
        result.internal_error_details = "Actual output is unavailable.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (!input.expected_output) {
        result.internal_error_details = "Expected output is unavailable.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (!input.comparison) {
        result.internal_error_details = "Output comparison result is missing.";
        return finish(VerdictCode::IE, result.internal_error_details);
    }

    if (*input.comparison == OutputComparison::Truncated) {
        result.resource_failure_details =
            "Output capture was truncated; exact comparison was not possible.";
        return finish(VerdictCode::RE, result.resource_failure_details);
    }

    if (*input.comparison == OutputComparison::Mismatch) {
        return finish(
            VerdictCode::WA,
            "Program output does not match the expected output."
        );
    }

    return finish(
        VerdictCode::AC,
        "Execution completed successfully and output matched."
    );
}
