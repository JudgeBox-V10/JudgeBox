#include "job.hpp"
#include "limits.hpp"

#include <atomic>
#include <cerrno>
#include <chrono>
#include <filesystem>
#include <system_error>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <utility>
#include <set>

namespace judgebox {

std::string generateJobId() {
    static std::atomic<std::uint64_t> nextId{0};
    return "job-" + std::to_string(::getpid()) + "-" +
           std::to_string(nextId.fetch_add(1, std::memory_order_relaxed) + 1);
}

std::uint64_t currentTimestampMs() {
    const auto now = std::chrono::system_clock::now().time_since_epoch();
    return static_cast<std::uint64_t>(
        std::chrono::duration_cast<std::chrono::milliseconds>(now).count());
}

Job makeDefaultJob(const JudgeConfig& config) {
    Job job;
    job.limits = config.defaultLimits;
    return job;
}

bool validateJob(const Job& job, const JudgeConfig& config,
                 std::string& errorMessage) {
    errorMessage.clear();
    auto fail = [&](const std::string& message) {
        errorMessage = message;
        return false;
    };

    if (job.id.empty())
        return fail("Submission ID is missing.");
    if (job.language != "cpp")
        return fail("Unsupported programming language: " + job.language);
    if (job.sourcePath.empty() || job.sourcePath.find('\0') != std::string::npos)
        return fail("Invalid source file path.");
    const bool multiTest = !job.testCases.empty();
    if (!multiTest && !job.expectedOutput.has_value())
        return fail("Expected output is missing.");
    if (config.maxSourceBytes == 0 || config.maxInputBytes == 0 ||
        config.maxExpectedOutputBytes == 0)
        return fail("Invalid submission size configuration.");
    if (!multiTest) {
        if (job.input.size() > config.maxInputBytes)
            return fail("Test input exceeds the configured size limit.");
        if (job.expectedOutput->size() > config.maxExpectedOutputBytes)
            return fail("Expected output exceeds the configured size limit.");
    } else {
        if (config.maxTestCases == 0 || job.testCases.size() > config.maxTestCases)
            return fail("Test case count exceeds the configured limit.");
        for (const auto& test : job.testCases) {
            if (!test.expectedOutput)
                return fail("A test case is missing expected output.");
            if (test.input.size() > config.maxInputBytes)
                return fail("Test input exceeds the configured size limit.");
            if (test.expectedOutput->size() > config.maxExpectedOutputBytes)
                return fail("Expected output exceeds the configured size limit.");
        }
    }

    if (job.compileTimeoutMs && (!*job.compileTimeoutMs || *job.compileTimeoutMs > config.compileTimeoutMs))
        return fail("Invalid per-job compilation timeout.");
    if (!validateLimits(job.limits, errorMessage))
        return false;
    if (job.limits.maxStdoutBytes > config.maxIpcMessageBytes ||
        job.limits.maxStderrBytes > config.maxIpcMessageBytes)
        return fail("Submission output limit exceeds maxIpcMessageBytes.");

    // Check the type before opening, then confirm the opened file is regular.
    // O_NONBLOCK avoids waiting forever if a path changes into a FIFO.
    std::error_code ec;
    const auto fileStatus = std::filesystem::status(job.sourcePath, ec);
    if (ec || !std::filesystem::exists(fileStatus))
        return fail("Source file unavailable: " + job.sourcePath +
                    (ec ? " (" + ec.message() + ")" : ""));
    if (!std::filesystem::is_regular_file(fileStatus))
        return fail("Source path is not a regular file.");

    int fd;
    do {
        fd = ::open(job.sourcePath.c_str(), O_RDONLY | O_CLOEXEC | O_NONBLOCK);
    } while (fd == -1 && errno == EINTR);
    if (fd == -1)
        return fail("Unable to open source file: " +
                    std::error_code(errno, std::generic_category()).message());

    struct stat information {};
    int result;
    do {
        result = ::fstat(fd, &information);
    } while (result == -1 && errno == EINTR);
    const int statError = errno;
    const int closeResult = ::close(fd);
    const int closeError = errno;
    if (result == -1)
        return fail("Unable to inspect source file: " +
                    std::error_code(statError, std::generic_category()).message());
    if (closeResult == -1)
        return fail("Unable to close source file: " +
                    std::error_code(closeError, std::generic_category()).message());
    if (!S_ISREG(information.st_mode) || information.st_size < 0)
        return fail("Source path is not a regular file.");
    if (static_cast<std::uint64_t>(information.st_size) > config.maxSourceBytes)
        return fail("Source file exceeds the configured size limit.");

    return true;
}

std::optional<Job> createJob(Job submission, const JudgeConfig& config,
                             std::string& errorMessage) {
    // A new submission always has a daemon-generated ID.
    // Reject caller-provided IDs instead of silently replacing them.
    if (!submission.id.empty()) {
        errorMessage = "New submissions must not supply a job ID.";
        return std::nullopt;
    }
    submission.id = generateJobId();
    submission.status = JobStatus::QUEUED;
    submission.submittedAtMs = currentTimestampMs();

    if (!validateJob(submission, config, errorMessage))
        return std::nullopt;

    // Store an absolute path so workers do not depend on the caller's cwd.
    std::error_code ec;
    auto path = std::filesystem::absolute(submission.sourcePath, ec);
    if (ec) {
        errorMessage = "Unable to resolve source path: " + ec.message();
        return std::nullopt;
    }
    submission.sourcePath = path.string();
    return submission;
}

} // namespace judgebox
