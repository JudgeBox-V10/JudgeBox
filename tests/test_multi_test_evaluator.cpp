#include "multi_test_evaluator.hpp"
#include "compiler.hpp"
#include "job.hpp"
#include "workspace.hpp"

#include <cassert>
#include <iostream>
#include <string>

using namespace judgebox;

int main() {

    JudgeConfig config;

    Job job = makeDefaultJob(config);

    job.sourcePath =
        "tests/fixtures/multi_addition.cpp";

    job.expectedOutput = "5";

    std::string error;

    auto created = createJob(job, config, error);

    if (!created) {
        std::cerr << error << '\n';
        return 1;
    }

    job = *created;

    if (!initializeWorkspace(job, config, error)) {
        std::cerr << error << '\n';
        return 1;
    }

    auto compilation = compile(job, config);

    std::vector<TestCase> cases = {
        {"case-1", "2 3\n", "5\n", false, 1},
        {"case-2", "-10 5\n", "-5\n", true, 2},
        {"case-3", "0 0\n", "0\n", false, 3}
    };

    auto result = evaluateTestCases(
        job,
        compilation,
        cases,
        config
    );

    assert(result.verdict == Verdict::AC);
    assert(result.passed == 3);
    assert(result.failed == 0);
    assert(result.results.size() == 3);

    // Change one expected output.
    cases[1].expectedOutput = "999\n";

    auto mixed = evaluateTestCases(
        job,
        compilation,
        cases,
        config
    );

    assert(mixed.verdict == Verdict::WA);
    assert(mixed.passed == 2);
    assert(mixed.failed == 1);

    std::cout << "Multi-test checks passed.\n";

    return 0;
}