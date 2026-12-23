#pragma once

#include "types.hpp"

#include <cstddef>
#include <string>
#include <vector>

namespace judgebox {

struct MultiTestResult {
    std::vector<TestCaseResult> results;
      
    Verdict verdict = Verdict::PENDING;

    std::size_t passed = 0;
    std::size_t failed = 0;

    std::string errorMessage;
};

}