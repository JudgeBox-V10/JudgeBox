#include "comparator.hpp"
namespace judgebox {

namespace {

// Convert CRLF and lone CR line endings to LF, and remove spaces or tabs
// at the end of each line. Leading and internal whitespace is preserved.
std::string normalize_output(const std::string& input) {
    std::string line_endings_normalized;
    line_endings_normalized.reserve(input.size());

    for (std::size_t i = 0; i < input.size(); ++i) {
        if (input[i] == '\r') {
            if (i + 1 < input.size() && input[i + 1] == '\n') {
                ++i;
            }
            line_endings_normalized.push_back('\n');
        } else {
            line_endings_normalized.push_back(input[i]);
        }
    }

    std::string result;
    result.reserve(line_endings_normalized.size());

    std::size_t line_start = 0;
    while (line_start < line_endings_normalized.size()) {
        const std::size_t newline =
            line_endings_normalized.find('\n', line_start);

        const std::size_t line_end =
            newline == std::string::npos
                ? line_endings_normalized.size()
                : newline;

        std::size_t trimmed_end = line_end;
        while (trimmed_end > line_start &&
               (line_endings_normalized[trimmed_end - 1] == ' ' ||
                line_endings_normalized[trimmed_end - 1] == '\t')) {
            --trimmed_end;
        }

        result.append(line_endings_normalized, line_start,
                      trimmed_end - line_start);

        if (newline == std::string::npos) {
            break;
        }

        result.push_back('\n');
        line_start = newline + 1;
    }

    // Ignore a single optional final newline.  
    if (!result.empty() && result.back() == '\n') {
    result.pop_back();
}

return result;
}

} // namespace

ComparisonResult compare_output(
    const std::string& actual_output,
    const std::optional<std::string>& expected_output,
    bool actual_output_truncated
) {
    if (!expected_output.has_value()) {
        return {ComparisonStatus::MissingExpectedOutput};
    }

    if (actual_output_truncated) {
        return {ComparisonStatus::TruncatedOutput};
    }

    if (normalize_output(actual_output) ==
        normalize_output(*expected_output)) {
        return {ComparisonStatus::Match};
    }

    return {ComparisonStatus::Mismatch};
}

// Compatibility with the original core architecture.
std::string normalizeOutput(const std::string& output) {
    return normalize_output(output);
}

bool compareOutput(
    const std::string& expected,
    const std::string& actual
) {
    return compare_output(
        actual,
        std::optional<std::string>(expected)
    ).matches();
}

} // namespace judgebox

