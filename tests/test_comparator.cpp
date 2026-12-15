#include "comparator.hpp"

#include <cstdlib>
#include <iostream>
#include <optional>
#include <string>

static void expect_status(
    const std::string& test_name,
    const std::string& actual,
    const std::optional<std::string>& expected,
    ComparisonStatus wanted,
    bool truncated = false
) {
    const ComparisonResult result =
        compare_output(actual, expected, truncated);

    if (result.status != wanted) {
        std::cerr << "FAILED: " << test_name << '\n';
        std::exit(EXIT_FAILURE);
    }

    std::cout << "PASSED: " << test_name << '\n';
}

int main() {
    expect_status(
        "identical output matches",
        "10",
        std::string("10"),
        ComparisonStatus::Match
    );

    expect_status(
        "different output mismatches",
        "12",
        std::string("10"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "comparison preserves letter case",
        "Hello",
        std::string("hello"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "empty actual matches empty expected",
        "",
        std::string(""),
        ComparisonStatus::Match
    );

    expect_status(
        "missing expected output is distinct from empty output",
        "",
        std::nullopt,
        ComparisonStatus::MissingExpectedOutput
    );

    expect_status(
        "trailing spaces and tabs are ignored",
        "value \t\nnext\t ",
        std::string("value\nnext"),
        ComparisonStatus::Match
    );

    expect_status(
        "CRLF and LF line endings match",
        "first\r\nsecond\r\n",
        std::string("first\nsecond\n"),
        ComparisonStatus::Match
    );

    expect_status(
        "leading whitespace is preserved",
        " value",
        std::string("value"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "internal whitespace is preserved",
        "a  b",
        std::string("a b"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "additional output is detected",
        "10\nextra",
        std::string("10"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "missing output is detected",
        "10",
        std::string("10\nextra"),
        ComparisonStatus::Mismatch
    );

    expect_status(
        "truncated output cannot match",
        "10",
        std::string("10"),
        ComparisonStatus::TruncatedOutput,
        true
    );

    std::cout << "All comparator tests passed.\n";
    return EXIT_SUCCESS;
}
