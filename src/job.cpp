
#include "job.hpp"

#include <atomic>
#include <chrono>
#include <filesystem>
#include <fstream>

namespace judgebox {

namespace {

constexpr std::size_t MAX_INPUT_SIZE = 1024 * 1024;

std::atomic<std::uint64_t> jobIdCounter{0};

bool validLimits(const ResourceLimits& limits)
{
    return limits.cpuSoftSeconds > 0 &&
           limits.cpuHardSeconds > 0 &&
           limits.cpuSoftSeconds <= limits.cpuHardSeconds &&
           limits.wallTimeMs > 0 &&
           limits.memoryBytes > 0 &&
           limits.fileSizeBytes > 0 &&
           limits.maxOpenFiles > 0 &&
           limits.maxStdoutBytes > 0 &&
           limits.maxStderrBytes > 0;
}

} // namespace

bool validateJob(
    const Job& job,
    const JudgeConfig& config,
    std::string& errorMessage
) {
    errorMessage.clear();

    if (job.id.empty()) {
        errorMessage = "Submission ID is missing.";
        return false;
    }

    if (job.sourcePath.empty()) {
        errorMessage = "Source file path is missing.";
        return false;
    }

    std::error_code ec;

    if (!std::filesystem::exists(job.sourcePath, ec) || ec) {
        errorMessage = "Source file does not exist.";
        return false;
    }

    if (!std::filesystem::is_regular_file(job.sourcePath, ec) || ec) {
        errorMessage = "Source path is not a regular file.";
        return false;
    }

    std::ifstream source(job.sourcePath);

    if (!source.is_open()) {
        errorMessage = "Source file cannot be opened.";
        return false;
    }

    if (job.language != "cpp") {
        errorMessage = "Unsupported language. Only C++ is supported.";
        return false;
    }

    if (job.input.size() > MAX_INPUT_SIZE) {
        errorMessage = "Test input exceeds the maximum allowed size.";
        return false;
    }

    if (!job.expectedOutput.has_value()) {
        errorMessage = "Expected output is missing.";
        return false;
    }

    if (!validLimits(job.limits)) {
        errorMessage = "Invalid job resource limits.";
        return false;
    }

    if (!validLimits(config.defaultLimits)) {
        errorMessage = "Invalid default resource limits in configuration.";
        return false;
    }

    return true;
}

std::string generateJobId()
{
    const auto timestamp = currentTimestampMs();
    const auto counter = jobIdCounter.fetch_add(1);

    return "JOB-" + std::to_string(timestamp) +
           "-" + std::to_string(counter);
}

std::uint64_t currentTimestampMs()
{
    const auto now = std::chrono::system_clock::now();

    return static_cast<std::uint64_t>(
        std::chrono::duration_cast<std::chrono::milliseconds>(
            now.time_since_epoch()
        ).count()
    );
}

} // namespace judgebox
