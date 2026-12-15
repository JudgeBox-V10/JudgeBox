
#include "compiler.hpp"
#include <thread>
#include <vector>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <cstdlib>
#include <sys/wait.h>

namespace fs = std::filesystem;
using namespace judgebox;

int main() {

    const fs::path projectRoot = fs::current_path();
    const fs::path testsDir = projectRoot / "tests";
    const fs::path workspacesDir = projectRoot / "workspaces";

    fs::create_directories(testsDir);
    fs::create_directories(workspacesDir);
    // Create a valid C++ submission
    {
       std::ofstream file(testsDir / "valid.cpp");
        file << "#include <iostream>\n"
             << "int main() {\n"
             << "    std::cout << \"Hello JudgeBox!\";\n"
             << "    return 0;\n"
             << "}\n";
    }

    // Create an invalid C++ submission
    {
        std::ofstream file("/app/tests/invalid.cpp");
        file << "int main() {\n"
             << "    this is invalid code;\n"
             << "}\n";
    }

    JudgeConfig config;
    config.compilerPath = "/usr/bin/g++";

    // TEST 1: Successful compilation
    std::cout << "\nTEST 1: Successful Compilation\n";

    Job job1;
    job1.id = "TEST-001";
    job1.sourcePath = "/app/tests/valid.cpp";
    job1.workspacePath = "/app/workspaces";

    CompilationResult result1 = compile(job1, config);

    std::cout << "Status: "
              << (result1.status == CompilationStatus::SUCCESS
                      ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Diagnostics: "
              << result1.diagnostics << "\n";

    // TEST 2: Invalid C++ code
    std::cout << "\nTEST 2: Invalid C++ Code\n";

    Job job2;
    job2.id = "TEST-002";
    job2.sourcePath = "/app/tests/invalid.cpp";
    job2.workspacePath = "/app/workspaces";

    CompilationResult result2 = compile(job2, config);

    std::cout << "Status: "
              << (result2.status == CompilationStatus::COMPILE_ERROR
                      ? "PASSED" : "FAILED")
              << "\n";

    // TEST 3: Missing source file
    std::cout << "\nTEST 3: Missing Source File\n";

    Job job3;
    job3.id = "TEST-003";
    job3.sourcePath = "/app/tests/missing.cpp";
    job3.workspacePath = "/app/workspaces";

    CompilationResult result3 = compile(job3, config);

    std::cout << "Status: "
              << (result3.status == CompilationStatus::INTERNAL_ERROR
                      ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Error: "
              << result3.errorMessage << "\n";

    // TEST 4: Compilation timeout
    std::cout << "\nTEST 4: Compilation Timeout\n";

    Job job4;
    job4.id = "TEST-004";
    job4.sourcePath = "/app/tests/valid.cpp";
    job4.workspacePath = "/app/workspaces";

    JudgeConfig timeoutConfig = config;
    timeoutConfig.compileTimeoutMs = 1;

    CompilationResult result4 = compile(job4, timeoutConfig);

    std::cout << "Status: "
              << (result4.status == CompilationStatus::TIMEOUT
                      ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "\nAll compiler tests completed.\n";
        // TEST 5: Compiler invocation failure
    std::cout << "\nTEST 5: Compiler Invocation Failure\n";

    Job job5;
    job5.id = "TEST-005";
    job5.sourcePath = "/app/tests/valid.cpp";
    job5.workspacePath = "/app/workspaces";

    JudgeConfig badCompilerConfig = config;
    badCompilerConfig.compilerPath = "/usr/bin/nonexistent-compiler";

    CompilationResult result5 = compile(job5, badCompilerConfig);

    std::cout << "Status: "
              << (result5.status == CompilationStatus::INTERNAL_ERROR
                      ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Error: "
              << result5.errorMessage << "\n";
        // TEST 6: Large Compiler Diagnostics
    std::cout << "\nTEST 6: Large Compiler Diagnostics\n";

    {
        std::ofstream file("/app/tests/noisy.cpp");

        for (int i = 0; i < 1000; i++) {
            file << "this is invalid C++ code;\n";
        }
    }

    Job job6;
    job6.id = "TEST-006";
    job6.sourcePath = "/app/tests/noisy.cpp";
    job6.workspacePath = "/app/workspaces";

    JudgeConfig diagnosticConfig = config;
    diagnosticConfig.maxCompilerOutputBytes = 1024;

    CompilationResult result6 = compile(job6, diagnosticConfig);

    bool test6Passed =
        result6.status == CompilationStatus::COMPILE_ERROR &&
        result6.diagnosticsTruncated;

    std::cout << "Status: "
              << (test6Passed ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Diagnostics truncated: "
              << (result6.diagnosticsTruncated ? "YES" : "NO")
              << "\n";
                  // TEST 7: Concurrent Compilation
    std::cout << "\nTEST 7: Concurrent Compilation\n";

    const int jobCount = 5;
    std::vector<CompilationResult> results(jobCount);
    std::vector<std::thread> workers;

    for (int i = 0; i < jobCount; i++) {
        Job job;
        job.id = "CONCURRENT-" + std::to_string(i);

        job.sourcePath = "/app/tests/valid.cpp";
        job.workspacePath =
            "/app/workspaces/concurrent_" + std::to_string(i);

        fs::create_directories(job.workspacePath);

        workers.emplace_back([&, i, job]() {
            results[i] = compile(job, config);
        });
    }

    for (auto& worker : workers) {
        worker.join();
    }

    bool allPassed = true;

    for (const auto& result : results) {
        if (result.status != CompilationStatus::SUCCESS) {
            allPassed = false;
        }
    }

    std::cout << "Status: "
              << (allPassed ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 8: 50 Sequential Compilations
    std::cout << "\nTEST 8: 50 Sequential Compilations\n";

    int successfulJobs = 0;

    for (int i = 0; i < 50; i++) {
        Job job;

        job.id = "SEQUENTIAL-" + std::to_string(i);
        job.sourcePath = "/app/tests/valid.cpp";
        job.workspacePath =
            "/app/workspaces/sequential_" + std::to_string(i);

        fs::create_directories(job.workspacePath);

        CompilationResult result = compile(job, config);

        if (result.status == CompilationStatus::SUCCESS) {
            successfulJobs++;
        }
    }

    std::cout << "Successful jobs: "
              << successfulJobs << "/50\n";

    std::cout << "Status: "
              << (successfulJobs == 50 ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 9: Recovery After Compilation Failure
    std::cout << "\nTEST 9: Recovery After Failure\n";

    fs::create_directories("/app/workspaces/recovery");

    Job failedJob;
    failedJob.id = "TEST-009-A";
    failedJob.sourcePath = "/app/tests/invalid.cpp";
    failedJob.workspacePath = "/app/workspaces/recovery";

    CompilationResult failedResult = compile(failedJob, config);

    Job recoveryJob;
    recoveryJob.id = "TEST-009-B";
    recoveryJob.sourcePath = "/app/tests/valid.cpp";
    recoveryJob.workspacePath = "/app/workspaces/recovery";

    CompilationResult recoveryResult = compile(recoveryJob, config);

    bool test9Passed =
        failedResult.status == CompilationStatus::COMPILE_ERROR &&
        recoveryResult.status == CompilationStatus::SUCCESS;

    std::cout << "Status: "
              << (test9Passed ? "PASSED" : "FAILED")
              << "\n";
        // TEST 10: Executable Integration
    std::cout << "\nTEST 10: Executable Integration\n";

    fs::create_directories("/app/workspaces/integration");

    Job job10;
    job10.id = "TEST-010";
    job10.sourcePath = "/app/tests/valid.cpp";
    job10.workspacePath = "/app/workspaces/integration";

    CompilationResult result10 = compile(job10, config);

    bool executionPassed = false;

    if (result10.status == CompilationStatus::SUCCESS) {
        int exitStatus = std::system(
            "/app/workspaces/integration/judgebox_submission"
        );

        executionPassed =
            exitStatus != -1 &&
            WIFEXITED(exitStatus) &&
            WEXITSTATUS(exitStatus) == 0;
    }

    std::cout << "Status: "
              << (executionPassed ? "PASSED" : "FAILED")
              << "\n";
     
         // TEST 11: Warnings Captured While Compilation Succeeds
    std::cout << "\nTEST 11: Compiler Warnings\n";

    {
        std::ofstream file("/app/tests/warning.cpp");

        file << "#warning This is a test warning\n"
             << "int main() { return 0; }\n";
    }

    fs::create_directories("/app/workspaces/warnings");

    Job job11;
    job11.id = "TEST-011";
    job11.sourcePath = "/app/tests/warning.cpp";
    job11.workspacePath = "/app/workspaces/warnings";

    CompilationResult result11 = compile(job11, config);

    bool test11Passed =
        result11.status == CompilationStatus::SUCCESS &&
        result11.diagnostics.find("warning") != std::string::npos;

    std::cout << "Status: "
              << (test11Passed ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Warning captured: "
              << (result11.diagnostics.find("warning") != std::string::npos
                      ? "YES" : "NO")
              << "\n";
        // TEST 12: Invalid Workspace
    std::cout << "\nTEST 12: Invalid Workspace\n";

    {
        std::ofstream file("/app/tests/not_a_workspace.txt");
        file << "This is not a directory.";
    }

    Job job12;
    job12.id = "TEST-012";
    job12.sourcePath = "/app/tests/valid.cpp";
    job12.workspacePath = "/app/tests/not_a_workspace.txt";

    CompilationResult result12 = compile(job12, config);

    bool test12Passed =
        result12.status == CompilationStatus::INTERNAL_ERROR;

    std::cout << "Status: "
              << (test12Passed ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 13: Partial Executable Cleanup
    std::cout << "\nTEST 13: Partial Executable Cleanup\n";

    fs::create_directories("/app/workspaces/cleanup");

    Job job13;
    job13.id = "TEST-013";
    job13.sourcePath = "/app/tests/invalid.cpp";
    job13.workspacePath = "/app/workspaces/cleanup";

    CompilationResult result13 = compile(job13, config);

    bool executableExists13 =
        fs::exists("/app/workspaces/cleanup/judgebox_submission");

    bool test13Passed =
        result13.status == CompilationStatus::COMPILE_ERROR &&
        !executableExists13;

    std::cout << "Status: "
              << (test13Passed ? "PASSED" : "FAILED")
              << "\n";    // TEST 14: Compilation Duration
    std::cout << "\nTEST 14: Compilation Duration\n";

    fs::create_directories("/app/workspaces/duration");

    Job job14;
    job14.id = "TEST-014";
    job14.sourcePath = "/app/tests/valid.cpp";
    job14.workspacePath = "/app/workspaces/duration";

    CompilationResult result14 = compile(job14, config);

    bool test14Passed =
        result14.status == CompilationStatus::SUCCESS &&
        result14.durationMs > 0;

    std::cout << "Duration: "
              << result14.durationMs << " ms\n";

    std::cout << "Status: "
              << (test14Passed ? "PASSED" : "FAILED")
              << "\n";    // TEST 15: Invalid Compilation Timeout
    std::cout << "\nTEST 15: Invalid Compilation Timeout\n";

    Job job15;
    job15.id = "TEST-015";
    job15.sourcePath = "/app/tests/valid.cpp";
    job15.workspacePath = "/app/workspaces";

    JudgeConfig invalidTimeoutConfig = config;
    invalidTimeoutConfig.compileTimeoutMs = 0;

    CompilationResult result15 =
        compile(job15, invalidTimeoutConfig);

    bool test15Passed =
        result15.status == CompilationStatus::INTERNAL_ERROR;

    std::cout << "Status: "
              << (test15Passed ? "PASSED" : "FAILED")
              << "\n";    // TEST 16: Workspace Isolation
    std::cout << "\nTEST 16: Workspace Isolation\n";

    fs::create_directories("/app/workspaces/isolation_A");
    fs::create_directories("/app/workspaces/isolation_B");

    Job job16A;
    job16A.id = "TEST-016-A";
    job16A.sourcePath = "/app/tests/valid.cpp";
    job16A.workspacePath = "/app/workspaces/isolation_A";

    Job job16B;
    job16B.id = "TEST-016-B";
    job16B.sourcePath = "/app/tests/valid.cpp";
    job16B.workspacePath = "/app/workspaces/isolation_B";

    CompilationResult result16A = compile(job16A, config);
    CompilationResult result16B = compile(job16B, config);

    bool executableAExists =
        fs::exists("/app/workspaces/isolation_A/judgebox_submission");

    bool executableBExists =
        fs::exists("/app/workspaces/isolation_B/judgebox_submission");

    bool test16Passed =
        result16A.status == CompilationStatus::SUCCESS &&
        result16B.status == CompilationStatus::SUCCESS &&
        executableAExists &&
        executableBExists &&
        result16A.executablePath != result16B.executablePath;

    std::cout << "Status: "
              << (test16Passed ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 17: Arguments With Spaces And Special Characters
    std::cout << "\nTEST 17: Arguments With Spaces And Special Characters\n";

    fs::create_directories("/app/tests/special files");
    fs::create_directories("/app/workspaces/work space ; test");

    {
        std::ofstream file(
            "/app/tests/special files/program ; test.cpp"
        );

        file << "#include <iostream>\n"
             << "int main() { std::cout << \"Special path works\"; }\n";
    }

    Job job17;
    job17.id = "TEST-017";
    job17.sourcePath =
        "/app/tests/special files/program ; test.cpp";
    job17.workspacePath =
        "/app/workspaces/work space ; test";

    CompilationResult result17 = compile(job17, config);

    bool test17Passed =
        result17.status == CompilationStatus::SUCCESS &&
        fs::exists(result17.executablePath);

    std::cout << "Status: "
              << (test17Passed ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 18: Execution Prevention
    std::cout << "\nTEST 18: Execution Prevention\n";

    fs::create_directories("/app/workspaces/prevention");

    Job job18;
    job18.id = "TEST-018";
    job18.sourcePath = "/app/tests/invalid.cpp";
    job18.workspacePath = "/app/workspaces/prevention";

    CompilationResult result18 = compile(job18, config);

    bool executionAllowed =
        result18.status == CompilationStatus::SUCCESS;

    bool executableExists18 =
        fs::exists("/app/workspaces/prevention/judgebox_submission");

    bool test18Passed =
        result18.status == CompilationStatus::COMPILE_ERROR &&
        !executionAllowed &&
        !executableExists18;

    std::cout << "Status: "
              << (test18Passed ? "PASSED" : "FAILED")
              << "\n";

    std::cout << "Execution allowed: "
              << (executionAllowed ? "YES" : "NO")
              << "\n";
                  // TEST 19: File Descriptor Cleanup
    std::cout << "\nTEST 19: File Descriptor Cleanup\n";

    auto countOpenDescriptors = []() -> int {
        int count = 0;

        for (const auto& entry :
             fs::directory_iterator("/proc/self/fd")) {
            (void)entry;
            count++;
        }

        return count;
    };

    int descriptorsBefore = countOpenDescriptors();

    for (int i = 0; i < 10; i++) {
        Job job;

        job.id = "FD-TEST-" + std::to_string(i);
        job.sourcePath = "/app/tests/valid.cpp";
        job.workspacePath = "/app/workspaces";

        CompilationResult result = compile(job, config);

        if (result.status != CompilationStatus::SUCCESS) {
            break;
        }
    }

    int descriptorsAfter = countOpenDescriptors();

    bool test19Passed =
        descriptorsBefore == descriptorsAfter;

    std::cout << "Descriptors before: "
              << descriptorsBefore << "\n";

    std::cout << "Descriptors after: "
              << descriptorsAfter << "\n";

    std::cout << "Status: "
              << (test19Passed ? "PASSED" : "FAILED")
              << "\n";
                  // TEST 20: Docker Compatibility
    std::cout << "\nTEST 20: Docker Compatibility\n";

    fs::create_directories("/app/workspaces/docker");

    Job job20;
    job20.id = "TEST-020";
    job20.sourcePath = "/app/tests/valid.cpp";
    job20.workspacePath = "/app/workspaces/docker";

    CompilationResult result20 = compile(job20, config);

    bool dockerPassed = false;

    if (result20.status == CompilationStatus::SUCCESS) {

        int executionStatus = std::system(
            "/app/workspaces/docker/judgebox_submission "
            "> /app/workspaces/docker/output.txt"
        );

        if (executionStatus != -1 &&
            WIFEXITED(executionStatus) &&
            WEXITSTATUS(executionStatus) == 0) {

            std::ifstream output(
                "/app/workspaces/docker/output.txt"
            );

            std::string outputText;
            std::getline(output, outputText);

            dockerPassed = outputText == "Hello JudgeBox!";
        }
    }

    std::cout << "Status: "
              << (dockerPassed ? "PASSED" : "FAILED")
              << "\n";         
    return 0;
}
