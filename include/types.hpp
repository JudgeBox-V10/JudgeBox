
#ifndef JUDGEBOX_TYPES_HPP
#define JUDGEBOX_TYPES_HPP

#include <string>
#include <vector>
#include <cstdint>

enum class Verdict {
    PENDING, AC, WA, CE, TLE, RE, IE
};

enum class JobStatus {
    QUEUED, COMPILING, RUNNING, COMPLETED, FAILED
};

enum class WorkerStatus {
    IDLE, BUSY, STOPPED
};

enum class CompilationStatus {
    SUCCESS, FAILED
};

enum class ExecutionStatus {
    SUCCESS, TIME_LIMIT, RUNTIME_ERROR
};

struct ResourceLimits {
    int timeLimitMs = 2000;
    int memoryLimitMb = 256;
};

struct Job {
    std::string id;
    std::string sourcePath;
    std::string language = "cpp";
    std::string input;
    std::string expectedOutput;
    std::string workspacePath;
    ResourceLimits limits;
    JobStatus status = JobStatus::QUEUED;
    int64_t submittedAtMs = 0;
};

struct CompilationResult {
    bool success = false;
    std::string diagnostics;
    std::string executablePath;
};

struct ExecutionResult {
    ExecutionStatus status = ExecutionStatus::SUCCESS;
    std::string output;
    std::string error;
    int durationMs = 0;
    int exitCode = 0;
};

struct EvaluationResult {
    std::string jobId;
    Verdict verdict = Verdict::PENDING;
    std::string compileOutput;
    std::string runtimeOutput;
    std::string errorMessage;
    int durationMs = 0;
};

struct WorkerInfo {
    int id = 0;
    WorkerStatus status = WorkerStatus::IDLE;
    std::string jobId;
};

struct JudgeConfig {
    std::string compiler = "g++";
    std::string standard = "c++17";
    int workerCount = 2;
};

#endif
