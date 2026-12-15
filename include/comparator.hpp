#pragma once

#include <optional>
#include <string>

enum class ComparisonStatus {
    Match,
    Mismatch,
    MissingExpectedOutput,
    TruncatedOutput
};

struct ComparisonResult {
    ComparisonStatus status;

    bool matches() const {
        return status == ComparisonStatus::Match;
    }
};

// A nullopt expected output means the expected output is missing.
// An empty string is a valid expected output.
ComparisonResult compare_output(
    const std::string& actual_output,
    const std::optional<std::string>& expected_output,
    bool actual_output_truncated = false
);
