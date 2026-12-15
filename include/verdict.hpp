#pragma once

#include <optional>
#include <string>

enum class VerdictCode {
    AC,  // Accepted
    WA,  // Wrong Answer
    CE,  // Compilation Error
    TLE, // Time Limit Exceeded
    RE,  // Runtime Error
    IE   // Internal Error
};

enum class ProcessTermination {
    Exited,
    Signaled,
    Unavailable,
    Unknown
};

enum class OutputComparison {
    Match,
    Mismatch,
    Truncated
};

// Standalone input structure for testing.
// Align this with the shared compilation result interface before integration.
struct CompilationResult {
    bool succeeded = false;
    bool timed_out = false;
    bool internal_error = false;
    std::string diagnostics;
};

// Standalone input structure for testing.
// Align this with the shared process result interface before integration.
struct ExecutionResult {
    bool timed_out = false;
    bool internal_error = false;

    ProcessTermination termination = ProcessTermination::Unavailable;
    std::optional<int> exit_code;
    std::optional<int> signal_number;

    std::optional<double> duration_ms;
    std::string resource_failure_details;
};

// Empty strings are valid output. nullopt means output data is unavailable.
struct VerdictInput {
    std::string submission_id;

    bool internal_error = false;
    std::string internal_error_details;

    std::optional<CompilationResult> compilation;
    std::optional<ExecutionResult> execution;

    std::optional<std::string> actual_output;
    std::optional<std::string> expected_output;
    std::optional<OutputComparison> comparison;
};

struct EvaluationResult {
    std::string submission_id;
    VerdictCode verdict = VerdictCode::IE;
    std::string description;

    std::string compiler_diagnostics;
    std::optional<double> execution_duration_ms;
    std::optional<int> exit_code;
    std::optional<int> termination_signal;

    std::string resource_failure_details;
    std::string internal_error_details;
};

EvaluationResult generate_verdict(const VerdictInput& input);
