
#include "job.hpp"

#include <cassert>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <string>

using namespace judgebox;

int main()
{
    const std::string sourcePath = "test_sample.cpp";

    {
        std::ofstream file(sourcePath);
        file << "#include <iostream>\n";
        file << "int main() { return 0; }\n";
    }

    Job validJob;
    JudgeConfig config;

    validJob.id = "JOB-001";
    validJob.sourcePath = sourcePath;
    validJob.language = "cpp";
    validJob.input = "5 10";
    validJob.expectedOutput = "15";

    std::string error;

    // Test 1: Valid job
    assert(validateJob(validJob, config, error));
    std::cout << "Test 1 passed: Valid job\n";

    // Test 2: Missing ID
    Job missingId = validJob;
    missingId.id = "";
    assert(!validateJob(missingId, config, error));
    std::cout << "Test 2 passed: Missing ID rejected\n";

    // Test 3: Missing source
    Job missingSource = validJob;
    missingSource.sourcePath = "nonexistent.cpp";
    assert(!validateJob(missingSource, config, error));
    std::cout << "Test 3 passed: Missing source rejected\n";

    // Test 4: Missing expected output
    Job missingOutput = validJob;
    missingOutput.expectedOutput.reset();
    assert(!validateJob(missingOutput, config, error));
    std::cout << "Test 4 passed: Missing expected output rejected\n";

    // Test 5: Empty expected output is valid
    Job emptyOutput = validJob;
    emptyOutput.expectedOutput = std::string("");
    assert(validateJob(emptyOutput, config, error));
    std::cout << "Test 5 passed: Empty expected output accepted\n";

    // Test 6: Invalid CPU limits
    Job invalidCPU = validJob;
    invalidCPU.limits.cpuSoftSeconds = 5;
    invalidCPU.limits.cpuHardSeconds = 2;
    assert(!validateJob(invalidCPU, config, error));
    std::cout << "Test 6 passed: Invalid CPU limits rejected\n";

    // Test 7: Invalid memory limit
    Job invalidMemory = validJob;
    invalidMemory.limits.memoryBytes = 0;
    assert(!validateJob(invalidMemory, config, error));
    std::cout << "Test 7 passed: Invalid memory limit rejected\n";

    // Test 8: Oversized input
    Job largeInput = validJob;
    largeInput.input = std::string(1024 * 1024 + 1, 'x');
    assert(!validateJob(largeInput, config, error));
    std::cout << "Test 8 passed: Oversized input rejected\n";

    // Test 9: Unsupported language
    Job invalidLanguage = validJob;
    invalidLanguage.language = "python";
    assert(!validateJob(invalidLanguage, config, error));
    std::cout << "Test 9 passed: Unsupported language rejected\n";

    // Test 10: Invalid wall-clock limit
    Job invalidTime = validJob;
    invalidTime.limits.wallTimeMs = 0;
    assert(!validateJob(invalidTime, config, error));
    std::cout << "Test 10 passed: Invalid wall-clock limit rejected\n";

    // Test 11: Job ID generation
    const std::string id1 = generateJobId();
    const std::string id2 = generateJobId();

    assert(!id1.empty());
    assert(!id2.empty());
    assert(id1 != id2);
    std::cout << "Test 11 passed: Unique job IDs generated\n";

    // Test 12: Timestamp generation
    assert(currentTimestampMs() > 0);
    std::cout << "Test 12 passed: Timestamp generated\n";

    std::remove(sourcePath.c_str());

    std::cout << "\nAll TECH-19 tests passed successfully!\n";

    return 0;
}
