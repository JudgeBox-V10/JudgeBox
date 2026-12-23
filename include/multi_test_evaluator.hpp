#pragma once

#include "test_case.hpp"

namespace judgebox {

MultiTestResult evaluateTestCases(
    const Job& job,
    const CompilationResult& compilation,
    const std::vector<TestCase>& testCases,
    const JudgeConfig& config
);

}