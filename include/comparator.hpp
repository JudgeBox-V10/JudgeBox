#pragma once

#include <optional>
#include <string>

namespace judgebox {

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

// Original architecture interfaces
std::string normalizeOutput(const std::string& output);

bool compareOutput(
    const std::string& expected,
    const std::string& actual
);

// Extended comparison interface
ComparisonResult compare_output(
    const std::string& actual_output,
    const std::optional<std::string>& expected_output,
    bool actual_output_truncated = false
);

} // namespace judgebox
