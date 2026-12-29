#include "job.hpp"

#include <cstdlib>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <limits>
#include <unordered_set>
#include <unistd.h>

using namespace judgebox;
namespace fs = std::filesystem;

namespace {
void require(bool condition, const char* message) {
    if (!condition) {
        std::cerr << "FAIL: " << message << '\n';
        std::exit(EXIT_FAILURE);
    }
}

struct TempDirectory {
    fs::path path;
    TempDirectory() {
        auto pattern = (fs::temp_directory_path() / "judgebox-job-XXXXXX").string();
        char* result = ::mkdtemp(pattern.data());
        require(result != nullptr, "create test directory");
        path = result;
    }
    ~TempDirectory() {
        std::error_code ec;
        fs::remove_all(path, ec);
    }
};
}

int main() {
    TempDirectory temporary;
    const auto file = temporary.path / "valid.cpp";
    {
        std::ofstream out(file);
        out << "int main() { return 0; }\n";
        require(static_cast<bool>(out), "create source fixture");
    }

    JudgeConfig config;
    Job submission;
    submission.sourcePath = file.string();
    submission.input = "4 6\n";
    submission.expectedOutput = "10\n";
    submission.limits = config.defaultLimits;
    std::string error;

    const auto before = currentTimestampMs();
    auto valid = createJob(submission, config, error);
    const auto after = currentTimestampMs();
    require(valid.has_value() && error.empty(), "valid job");
    require(!valid->id.empty() && valid->submittedAtMs > 0 &&
            valid->status == JobStatus::QUEUED, "identity and initial state");
    require(valid->submittedAtMs >= before && valid->submittedAtMs <= after,
            "submission timestamp is within creation interval");
    require(valid->sourcePath == file.string() &&
            valid->input == submission.input &&
            valid->expectedOutput == submission.expectedOutput &&
            valid->limits.memoryBytes == submission.limits.memoryBytes,
            "preserve submission data");
    std::cout << "PASS: valid submission and shared fields\n";

    std::unordered_set<std::string> ids;
    for (int i = 0; i < 100; ++i) {
        auto job = createJob(submission, config, error);
        require(job.has_value() && ids.insert(job->id).second &&
                job->id != valid->id, "unique submission IDs");
    }
    std::cout << "PASS: 100 unique submission IDs\n";

    Job empty = submission;
    empty.input.clear();
    empty.expectedOutput = "";
    auto emptyJob = createJob(empty, config, error);
    require(emptyJob && emptyJob->expectedOutput.has_value() &&
            emptyJob->expectedOutput->empty(), "explicitly empty input/output");
    std::cout << "PASS: empty input and expected output\n";

    auto reject = [&](Job job, JudgeConfig settings, const char* label) {
        require(!createJob(job, settings, error) && !error.empty(), label);
        std::cout << "PASS: " << label << '\n';
    };

    Job bad = submission;
    bad.sourcePath = (temporary.path / "missing.cpp").string();
    reject(bad, config, "missing source");
    bad = submission;
    bad.sourcePath = temporary.path.string();
    reject(bad, config, "directory source");
    bad = submission;
    bad.sourcePath.clear();
    reject(bad, config, "empty source path");
    bad = submission;
    bad.sourcePath += std::string("\0invalid", 8);
    reject(bad, config, "embedded NUL in source path");
    bad = submission;
    bad.language = "python";
    reject(bad, config, "unsupported language");
    bad = submission;
    bad.expectedOutput.reset();
    reject(bad, config, "missing expected output");
    bad = submission;
    bad.limits.cpuSoftSeconds = std::numeric_limits<std::uint64_t>::max();
    reject(bad, config, "invalid CPU limit");
    bad = submission;
    bad.limits.memoryBytes = 0;
    reject(bad, config, "invalid memory limit");
    bad = submission;
    bad.compileTimeoutMs = 0;
    reject(bad, config, "zero per-job compilation timeout");
    bad.compileTimeoutMs = config.compileTimeoutMs + 1;
    reject(bad, config, "per-job compilation timeout exceeds configuration");
    JudgeConfig invalidTimeout = config;
    invalidTimeout.compileTimeoutMs = 0;
    reject(submission, invalidTimeout, "zero configured compilation timeout");
    invalidTimeout.compileTimeoutMs = std::numeric_limits<std::uint64_t>::max();
    reject(submission, invalidTimeout, "configured compilation timeout exceeds clock range");
    JudgeConfig invalidIpc = config;
    invalidIpc.maxIpcMessageBytes = submission.limits.maxStdoutBytes - 1;
    reject(submission, invalidIpc, "output limit exceeds IPC limit");
    bad = submission;
    bad.id = valid->id;
    reject(bad, config, "caller-provided duplicate identifier");

    JudgeConfig restricted = config;
    restricted.maxSourceBytes = 1;
    reject(submission, restricted, "oversized source");
    restricted = config;
    restricted.maxInputBytes = 1;
    reject(submission, restricted, "oversized input");
    restricted = config;
    restricted.maxExpectedOutputBytes = 1;
    reject(submission, restricted, "oversized expected output");

    require(validateJob(*valid, config, error), "revalidate existing job");
    require(ids.count(valid->id) == 0, "ID remains consistent");
    JudgeConfig boundaryConfig = config;

boundaryConfig.maxSourceBytes =
    fs::file_size(file);

require(
    createJob(submission, boundaryConfig, error)
        .has_value(),
    "source exactly at size limit"
);

std::cout << "PASS: source exactly at size limit\n";

boundaryConfig = config;

boundaryConfig.maxInputBytes =
    submission.input.size();

require(
    createJob(submission, boundaryConfig, error)
        .has_value(),
    "input exactly at size limit"
);

std::cout << "PASS: input exactly at size limit\n";

boundaryConfig = config;

boundaryConfig.maxExpectedOutputBytes =
    submission.expectedOutput->size();

require(
    createJob(submission, boundaryConfig, error)
        .has_value(),
    "expected output exactly at size limit"
);

std::cout << "PASS: expected output exactly at size limit\n";

boundaryConfig = config;
boundaryConfig.maxSourceBytes = 0;

reject(
    submission,
    boundaryConfig,
    "invalid source size configuration"
);

boundaryConfig = config;
boundaryConfig.maxInputBytes = 0;

reject(
    submission,
    boundaryConfig,
    "invalid input size configuration"
);

boundaryConfig = config;
boundaryConfig.maxExpectedOutputBytes = 0;

reject(
    submission,
    boundaryConfig,
    "invalid expected output size configuration"
);
// Verify that unreadable source files are rejected.
if (geteuid() != 0) {
    std::error_code ec;

    const auto originalPermissions =
        fs::status(file, ec).permissions();

    require(!ec, "read original file permissions");

    fs::permissions(
        file,
        fs::perms::none,
        fs::perm_options::replace,
        ec
    );

    require(!ec, "remove file permissions");

    auto inaccessibleJob =
        createJob(submission, config, error);

    bool correctlyRejected =
        !inaccessibleJob.has_value() && !error.empty();

    // Restore permissions before checking the result.
    fs::permissions(
        file,
        originalPermissions,
        fs::perm_options::replace,
        ec
    );

    require(!ec, "restore file permissions");

    require(
        correctlyRejected,
        "inaccessible source file"
    );

    std::cout << "PASS: inaccessible source file\n";
} else {
    std::cout << "SKIP: permission test requires non-root user\n";
}
    std::cout << "All job tests passed.\n";
}
