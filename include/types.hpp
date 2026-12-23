#ifndef JUDGEBOX_TYPES_HPP
#define JUDGEBOX_TYPES_HPP
#include <cstdint>
#include <cstddef>
#include <string>
#include <optional>
#include <sys/types.h>
#include <vector>
<<<<<<< HEAD
#include <cstddef>
=======
>>>>>>> origin/feat/TECH-38-multitest-os-core

namespace judgebox {

    // Final evaluation verdict
    enum class Verdict {
        PENDING,
        AC,
        WA,
        CE,
        TLE,
        RE,
        IE
    };

    // Current submission state
    enum class JobStatus {
        QUEUED,
        COMPILING,
        RUNNING,
        COMPLETED,
        FAILED
    };

    // Current worker state
    enum class WorkerStatus {
        IDLE,
        BUSY,
        STOPPED
    };

// Outcome of the compilation stage
   enum class CompilationStatus {
       NOT_STARTED,
       SUCCESS,
       COMPILE_ERROR,
       TIMEOUT,
       INTERNAL_ERROR
    };
// Outcome of the program execution stage
   enum class ExecutionStatus {
       NOT_STARTED,
        SUCCESS,
        TIME_LIMIT_EXCEEDED,
        RUNTIME_ERROR,
        OUTPUT_LIMIT_EXCEEDED,
        INTERNAL_ERROR
   };


// Resource restrictions for an individual submission
   struct ResourceLimits {

       std::uint64_t cpuSoftSeconds = 2;
       std::uint64_t cpuHardSeconds = 3;
 
       std::uint64_t wallTimeMs = 5000;

       std::uint64_t memoryBytes = 128ULL * 1024 * 1024;

       std::uint64_t fileSizeBytes = 5ULL * 1024 * 1024;

       std::uint64_t maxOpenFiles = 64;

       std::uint64_t maxStdoutBytes = 1024ULL * 1024;

       std::uint64_t maxStderrBytes = 64ULL * 1024;
   };
struct TestCase {
    std::string id;
    std::string input;
    std::string expectedOutput;

    bool isHidden = false;
    int position = 1;
};




// One trusted test input and its expected output. Limits are inherited from the job.
   struct TestCase {
       std::string input;
       std::optional<std::string> expectedOutput;
   };

// Represents an individual programming submission
   struct Job {

       std::string id;

       std::string sourcePath;

       std::string language = "cpp";

       std::string input;

       std::optional<std::string> expectedOutput;

       // Empty preserves the original single-test input/expectedOutput contract.
       std::vector<TestCase> testCases;

       ResourceLimits limits;

       std::string workspacePath;

       JobStatus status = JobStatus::QUEUED;

       std::uint64_t submittedAtMs = 0;

       // Optional trusted per-job ceiling, validated against daemon configuration.
       std::optional<std::uint64_t> compileTimeoutMs;
       std::vector<TestCase> testCases;
   };



// Result produced by the compilation engine
   struct CompilationResult {

       CompilationStatus status =
           CompilationStatus::NOT_STARTED;

       std::string executablePath;

       std::string diagnostics;

       std::optional<int> exitCode;

       std::optional<int> terminationSignal;

       std::uint64_t durationMs = 0;

       bool diagnosticsTruncated = false;

       std::string errorMessage;
    };

// Result produced by the program execution engine
   struct ExecutionResult {

       ExecutionStatus status =
           ExecutionStatus::NOT_STARTED;

       std::string stdoutData;

       std::string stderrData;

       std::optional<int> exitCode;

       std::optional<int> terminationSignal;

       std::optional<std::uint64_t> wallTimeMs;

       std::optional<std::uint64_t> cpuTimeMs;

       std::optional<std::uint64_t> peakMemoryBytes;

       bool wallTimeExceeded = false;

       bool cpuTimeExceeded = false;

       bool stdoutTruncated = false;

       bool stderrTruncated = false;

       std::string errorMessage;
   };
   struct TestCaseResult {
    std::string testCaseId;

    Verdict verdict = Verdict::PENDING;

    ExecutionResult execution;
};


// Per-test execution outcome; compilation is shared by the complete job.
   struct TestCaseResult {
       std::size_t index = 0;
       Verdict verdict = Verdict::PENDING;
       ExecutionResult execution;
   };

// Complete evaluation result of a submission
   struct EvaluationResult {

       std::string jobId;

       Verdict verdict = Verdict::PENDING;

       JobStatus status = JobStatus::QUEUED;

       CompilationResult compilation;

       ExecutionResult execution;

       std::optional<int> workerId;

       std::optional<std::uint64_t> totalTimeMs;

       std::string message;
     

       // Ordered per-test results; execution mirrors the first case for compatibility.
       std::vector<TestCaseResult> testCaseResults;

   };

// Information maintained by the daemon about a workerqq
   struct WorkerInfo {

       int id = 0;

       pid_t pid = -1;

       WorkerStatus status = WorkerStatus::STOPPED;

       std::optional<std::string> currentJobId;

       int jobWriteFd = -1;

       int resultReadFd = -1;
   };

// Global configuration of JudgeBox
   struct JudgeConfig {

       int workerCount = 3;

       int maxQueueSize = 100;

       std::uint64_t compileTimeoutMs = 15000;

       std::uint64_t maxCompilerOutputBytes =
           64ULL * 1024;

       std::uint64_t watchdogIntervalMs = 10;

       std::string compilerPath = "/usr/bin/g++";

       std::string workspaceRoot = "workspaces";

       ResourceLimits defaultLimits;

       // Submission admission limits (bytes).
       std::uint64_t maxSourceBytes = 1024ULL * 1024;
       std::uint64_t maxInputBytes = 1024ULL * 1024;
       std::uint64_t maxExpectedOutputBytes = 1024ULL * 1024;
       std::uint64_t maxTestCases = 100;

       // Maximum encoded worker IPC frame, including framing bytes.
       std::uint64_t maxIpcMessageBytes = 8ULL * 1024 * 1024;
   };

}
#endif
