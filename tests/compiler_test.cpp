
#include "compiler.hpp"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <thread>
#include <vector>
#include <chrono>
#include <system_error>

#include <sys/wait.h>
#include <unistd.h>

namespace fs = std::filesystem;
using namespace judgebox;

int main() {

    const fs::path projectRoot = fs::current_path();
    const fs::path testsDir = projectRoot / "build/compiler-tests/tests";
    const fs::path workspacesDir = projectRoot / "build/compiler-tests/workspaces";
    fs::create_directories(testsDir);
    fs::create_directories(workspacesDir);

    int failures = 0;

    auto report = [&](int number, bool passed) {
        std::cout << "Status: "
                  << (passed ? "PASSED" : "FAILED")
                  << "\n";

        if (!passed) {
            ++failures;
            std::cerr << "TEST " << number << " FAILED.\n";
        }
    };

    auto workspace = [&](const std::string& name) {
        fs::path path = workspacesDir / name;
        fs::create_directories(path);
        return path.string();
    };

    auto writeFile = [](const fs::path& path,
                        const std::string& content) {
        std::ofstream file(path);
        if (!file) {
            throw std::runtime_error(
                "Unable to create test file: " + path.string()
            );
        }
        file << content;
    };

    // Create test source files.

    writeFile(
        testsDir / "valid.cpp",
        "#include <iostream>\n"
        "int main() {\n"
        "    std::cout << \"Hello JudgeBox!\";\n"
        "    return 0;\n"
        "}\n"
    );

    writeFile(
        testsDir / "invalid.cpp",
        "int main() {\n"
        "    this is invalid code;\n"
        "}\n"
    );

    JudgeConfig config;
    config.compilerPath = "/usr/bin/g++";

    // TEST 1: Successful Compilation

    std::cout << "\nTEST 1: Successful Compilation\n";

    Job job1;
    job1.id = "TEST-001";
    job1.sourcePath = (testsDir / "valid.cpp").string();
    job1.workspacePath = workspace("test_001");

    CompilationResult result1 = compile(job1, config);

    report(1, result1.status == CompilationStatus::SUCCESS);

    // TEST 2: Invalid C++ Code

    std::cout << "\nTEST 2: Invalid C++ Code\n";

    Job job2;
    job2.id = "TEST-002";
    job2.sourcePath = (testsDir / "invalid.cpp").string();
    job2.workspacePath = workspace("test_002");

    CompilationResult result2 = compile(job2, config);

    report(2, result2.status == CompilationStatus::COMPILE_ERROR);

    // TEST 3: Missing Source File

    std::cout << "\nTEST 3: Missing Source File\n";

    Job job3;
    job3.id = "TEST-003";
    job3.sourcePath = (testsDir / "missing.cpp").string();
    job3.workspacePath = workspace("test_003");

    CompilationResult result3 = compile(job3, config);

    report(3, result3.status == CompilationStatus::INTERNAL_ERROR);

// TEST 4: Compilation Timeout
// TEST 4: Compilation Timeout
std::cout << "\nTEST 4: Compilation Timeout\n";

// Create the temporary script inside Linux's /tmp directory.
// This avoids Windows Docker bind-mount permission problems.
fs::path slowCompiler =
    fs::temp_directory_path() / "judgebox-slow-compiler-TEST-004.sh";

fs::remove(slowCompiler);

writeFile(
    slowCompiler,
    "#!/bin/sh\n"
    "sleep 3\n"
    "exec /usr/bin/g++ \"$@\"\n"
);

fs::permissions(
    slowCompiler,
    fs::perms::owner_read |
    fs::perms::owner_write |
    fs::perms::owner_exec,
    fs::perm_options::replace
);

Job job4;
job4.id = "TEST-004";
job4.sourcePath = (testsDir / "valid.cpp").string();
job4.workspacePath = workspace("test_004");

JudgeConfig timeoutConfig = config;
timeoutConfig.compilerPath = slowCompiler.string();
timeoutConfig.compileTimeoutMs = 500;

CompilationResult result4 = compile(job4, timeoutConfig);

// Remove the temporary script after compilation.
fs::remove(slowCompiler);

report(4, result4.status == CompilationStatus::TIMEOUT);


    // TEST 5: Compiler Invocation Failure

    std::cout << "\nTEST 5: Compiler Invocation Failure\n";

    Job job5;
    job5.id = "TEST-005";
    job5.sourcePath = (testsDir / "valid.cpp").string();
    job5.workspacePath = workspace("test_005");

    JudgeConfig badCompilerConfig = config;
    badCompilerConfig.compilerPath =
        "/usr/bin/nonexistent-compiler";

    CompilationResult result5 = compile(job5, badCompilerConfig);

    report(5, result5.status == CompilationStatus::INTERNAL_ERROR);

    // TEST 6: Large Compiler Diagnostics

    std::cout << "\nTEST 6: Large Compiler Diagnostics\n";

    std::string noisyCode;

    for (int i = 0; i < 1000; i++) {
        noisyCode += "this is invalid C++ code;\n";
    }

    writeFile(testsDir / "noisy.cpp", noisyCode);

    Job job6;
    job6.id = "TEST-006";
    job6.sourcePath = (testsDir / "noisy.cpp").string();
    job6.workspacePath = workspace("test_006");

    JudgeConfig diagnosticConfig = config;
    diagnosticConfig.maxCompilerOutputBytes = 1024;

    CompilationResult result6 = compile(job6, diagnosticConfig);

    bool test6Passed =
        result6.status == CompilationStatus::COMPILE_ERROR &&
        result6.diagnosticsTruncated;

    report(6, test6Passed);

    // TEST 7: Concurrent Compilation

    std::cout << "\nTEST 7: Concurrent Compilation\n";

    const int jobCount = 5;

    std::vector<CompilationResult> results7(jobCount);
    std::vector<std::thread> workers;

    for (int i = 0; i < jobCount; i++) {

        Job job;
        job.id = "CONCURRENT-" + std::to_string(i);
        job.sourcePath = (testsDir / "valid.cpp").string();
        job.workspacePath =
            workspace("concurrent_" + std::to_string(i));

        workers.emplace_back([&, i, job]() {
            results7[i] = compile(job, config);
        });
    }

    for (auto& worker : workers) {
        worker.join();
    }

    bool test7Passed = true;

    for (const auto& result : results7) {
        if (result.status != CompilationStatus::SUCCESS) {
            test7Passed = false;
        }
    }

    report(7, test7Passed);

    // TEST 8: 50 Sequential Compilations

    std::cout << "\nTEST 8: 50 Sequential Compilations\n";

    int successfulJobs = 0;

    for (int i = 0; i < 50; i++) {

        Job job;
        job.id = "SEQUENTIAL-" + std::to_string(i);
        job.sourcePath = (testsDir / "valid.cpp").string();
        job.workspacePath =
            workspace("sequential_" + std::to_string(i));

        CompilationResult result = compile(job, config);

        if (result.status == CompilationStatus::SUCCESS) {
            successfulJobs++;
        }
    }

    std::cout << "Successful jobs: "
              << successfulJobs << "/50\n";

    report(8, successfulJobs == 50);

    // TEST 9: Recovery After Compilation Failure

    std::cout << "\nTEST 9: Recovery After Failure\n";

    std::string recoveryWorkspace = workspace("recovery");

    Job failedJob;
    failedJob.id = "TEST-009-A";
    failedJob.sourcePath = (testsDir / "invalid.cpp").string();
    failedJob.workspacePath = recoveryWorkspace;

    CompilationResult failedResult = compile(failedJob, config);

    Job recoveryJob;
    recoveryJob.id = "TEST-009-B";
    recoveryJob.sourcePath = (testsDir / "valid.cpp").string();
    recoveryJob.workspacePath = recoveryWorkspace;

    CompilationResult recoveryResult = compile(recoveryJob, config);

    bool test9Passed =
        failedResult.status == CompilationStatus::COMPILE_ERROR &&
        recoveryResult.status == CompilationStatus::SUCCESS;

    report(9, test9Passed);

    // TEST 10: Executable Integration

    std::cout << "\nTEST 10: Executable Integration\n";

    Job job10;
    job10.id = "TEST-010";
    job10.sourcePath = (testsDir / "valid.cpp").string();
    job10.workspacePath = workspace("integration");

    CompilationResult result10 = compile(job10, config);

    bool executionPassed = false;

    if (result10.status == CompilationStatus::SUCCESS) {

        int exitStatus = std::system(
            ("\"" + result10.executablePath + "\"").c_str()
        );

        executionPassed =
            exitStatus != -1 &&
            WIFEXITED(exitStatus) &&
            WEXITSTATUS(exitStatus) == 0;
    }

    report(10, executionPassed);

    // TEST 11: Compiler Warnings

    std::cout << "\nTEST 11: Compiler Warnings\n";

    writeFile(
        testsDir / "warning.cpp",
        "#warning This is a test warning\n"
        "int main() { return 0; }\n"
    );

    Job job11;
    job11.id = "TEST-011";
    job11.sourcePath = (testsDir / "warning.cpp").string();
    job11.workspacePath = workspace("warnings");

    CompilationResult result11 = compile(job11, config);

    bool test11Passed =
        result11.status == CompilationStatus::SUCCESS &&
        result11.diagnostics.find("warning") != std::string::npos;

    report(11, test11Passed);

    // TEST 12: Invalid Workspace

    std::cout << "\nTEST 12: Invalid Workspace\n";

    fs::path invalidWorkspace =
        testsDir / "not_a_workspace.txt";

    writeFile(invalidWorkspace, "Not a directory.");

    Job job12;
    job12.id = "TEST-012";
    job12.sourcePath = (testsDir / "valid.cpp").string();
    job12.workspacePath = invalidWorkspace.string();

    CompilationResult result12 = compile(job12, config);

    report(12, result12.status == CompilationStatus::INTERNAL_ERROR);

    // TEST 13: Partial Executable Cleanup

    std::cout << "\nTEST 13: Partial Executable Cleanup\n";

    std::string cleanupWorkspace = workspace("cleanup");

    Job job13;
    job13.id = "TEST-013";
    job13.sourcePath = (testsDir / "invalid.cpp").string();
    job13.workspacePath = cleanupWorkspace;

    CompilationResult result13 = compile(job13, config);

    bool executableExists13 =
        fs::exists(
            fs::path(cleanupWorkspace) / "judgebox_submission"
        );

    bool test13Passed =
        result13.status == CompilationStatus::COMPILE_ERROR &&
        !executableExists13;

    report(13, test13Passed);

    // TEST 14: Compilation Duration

    std::cout << "\nTEST 14: Compilation Duration\n";

    Job job14;
    job14.id = "TEST-014";
    job14.sourcePath = (testsDir / "valid.cpp").string();
    job14.workspacePath = workspace("duration");

    CompilationResult result14 = compile(job14, config);

    bool test14Passed =
        result14.status == CompilationStatus::SUCCESS &&
        result14.durationMs > 0;

    std::cout << "Duration: "
              << result14.durationMs << " ms\n";

    report(14, test14Passed);

    // TEST 15: Invalid Compilation Timeout

    std::cout << "\nTEST 15: Invalid Compilation Timeout\n";

    Job job15;
    job15.id = "TEST-015";
    job15.sourcePath = (testsDir / "valid.cpp").string();
    job15.workspacePath = workspace("test_015");

    JudgeConfig invalidTimeoutConfig = config;
    invalidTimeoutConfig.compileTimeoutMs = 0;

    CompilationResult result15 =
        compile(job15, invalidTimeoutConfig);

    report(
        15,
        result15.status == CompilationStatus::INTERNAL_ERROR
    );

    // TEST 16: Workspace Isolation

    std::cout << "\nTEST 16: Workspace Isolation\n";

    Job job16A;
    job16A.id = "TEST-016-A";
    job16A.sourcePath = (testsDir / "valid.cpp").string();
    job16A.workspacePath = workspace("isolation_A");

    Job job16B;
    job16B.id = "TEST-016-B";
    job16B.sourcePath = (testsDir / "valid.cpp").string();
    job16B.workspacePath = workspace("isolation_B");

    CompilationResult result16A = compile(job16A, config);
    CompilationResult result16B = compile(job16B, config);

    bool test16Passed =
        result16A.status == CompilationStatus::SUCCESS &&
        result16B.status == CompilationStatus::SUCCESS &&
        fs::exists(result16A.executablePath) &&
        fs::exists(result16B.executablePath) &&
        result16A.executablePath != result16B.executablePath;

    report(16, test16Passed);

    // TEST 17: Arguments With Spaces And Special Characters

    std::cout
        << "\nTEST 17: Arguments With Spaces And Special Characters\n";

    fs::path specialDirectory = testsDir / "special files";
    fs::create_directories(specialDirectory);

    fs::path specialSource =
        specialDirectory / "program ; test.cpp";

    writeFile(
        specialSource,
        "#include <iostream>\n"
        "int main() {\n"
        "    std::cout << \"Special path works\";\n"
        "    return 0;\n"
        "}\n"
    );

    Job job17;
    job17.id = "TEST-017";
    job17.sourcePath = specialSource.string();
    job17.workspacePath = workspace("work space ; test");

    CompilationResult result17 = compile(job17, config);

    bool test17Passed =
        result17.status == CompilationStatus::SUCCESS &&
        fs::exists(result17.executablePath);

    report(17, test17Passed);

    // TEST 18: Execution Prevention

    std::cout << "\nTEST 18: Execution Prevention\n";

    std::string preventionWorkspace = workspace("prevention");

    Job job18;
    job18.id = "TEST-018";
    job18.sourcePath = (testsDir / "invalid.cpp").string();
    job18.workspacePath = preventionWorkspace;

    CompilationResult result18 = compile(job18, config);

    bool executionAllowed =
        result18.status == CompilationStatus::SUCCESS;

    bool executableExists18 =
        fs::exists(
            fs::path(preventionWorkspace) / "judgebox_submission"
        );

    bool test18Passed =
        result18.status == CompilationStatus::COMPILE_ERROR &&
        !executionAllowed &&
        !executableExists18;

    report(18, test18Passed);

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

    bool allCompilationsSucceeded = true;

    for (int i = 0; i < 10; i++) {

        Job job;
        job.id = "FD-TEST-" + std::to_string(i);
        job.sourcePath = (testsDir / "valid.cpp").string();
        job.workspacePath = workspace(
            "fd_test_" + std::to_string(i)
        );

        CompilationResult result = compile(job, config);

        if (result.status != CompilationStatus::SUCCESS) {
            allCompilationsSucceeded = false;
            break;
        }
    }

    int descriptorsAfter = countOpenDescriptors();

    bool descriptorsStable =
        descriptorsBefore == descriptorsAfter;

    bool test19Passed =
        allCompilationsSucceeded && descriptorsStable;

    std::cout << "Descriptors before: "
              << descriptorsBefore << "\n";

    std::cout << "Descriptors after: "
              << descriptorsAfter << "\n";

    std::cout << "All compilations successful: "
              << (allCompilationsSucceeded ? "YES" : "NO")
              << "\n";

    report(19, test19Passed);

    // TEST 20: Docker Compatibility

    std::cout << "\nTEST 20: Docker Compatibility\n";

    std::string dockerWorkspace = workspace("docker");

    Job job20;
    job20.id = "TEST-020";
    job20.sourcePath = (testsDir / "valid.cpp").string();
    job20.workspacePath = dockerWorkspace;

    CompilationResult result20 = compile(job20, config);

    bool dockerPassed = false;

    if (result20.status == CompilationStatus::SUCCESS) {

        fs::path outputFile =
            fs::path(dockerWorkspace) / "output.txt";

        std::string command =
            "\"" + result20.executablePath +
            "\" > \"" + outputFile.string() + "\"";

        int executionStatus = std::system(command.c_str());

        if (
            executionStatus != -1 &&
            WIFEXITED(executionStatus) &&
            WEXITSTATUS(executionStatus) == 0
        ) {
            std::ifstream output(outputFile);

            std::string outputText;
            std::getline(output, outputText);

            dockerPassed = outputText == "Hello JudgeBox!";
        }
    }

    report(20, dockerPassed);

    // Final summary

    std::cout << "\n================================\n";
    std::cout << "Compiler tests completed.\n";
    std::cout << "Total tests: 20\n";
    std::cout << "Failed tests: " << failures << "\n";
    std::cout << "Passed tests: " << 20 - failures << "\n";
    std::cout << "================================\n";

    return failures == 0 ? 0 : 1;
}

