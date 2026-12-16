#include "job_queue.hpp"
#include "job.hpp"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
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

struct Fixture {
    fs::path directory;
    fs::path source;
    Fixture() {
        auto pattern = (fs::temp_directory_path() / "judgebox-queue-XXXXXX").string();
        const char* name = ::mkdtemp(pattern.data());
        require(name != nullptr, "create fixture directory");
        directory = name;
        source = directory / "valid.cpp";
        std::ofstream out(source);
        out << "int main() { return 0; }\n";
        require(static_cast<bool>(out), "write fixture");
    }
    ~Fixture() {
        std::error_code ec;
        fs::remove_all(directory, ec);
    }
};

Job preparedJob(const Fixture& fixture, const JudgeConfig& config) {
    Job submission;
    submission.sourcePath = fixture.source.string();
    submission.expectedOutput = "";
    submission.limits = config.defaultLimits;
    std::string error;
    auto job = createJob(submission, config, error);
    require(job.has_value(), "prepare valid job");
    return *job;
}
}

int main() {
    Fixture fixture;
    JudgeConfig config;
    config.maxQueueSize = 3;
    std::string error;
    const auto a = preparedJob(fixture, config);
    const auto b = preparedJob(fixture, config);
    const auto c = preparedJob(fixture, config);
    const auto d = preparedJob(fixture, config);

    JobQueue queue(config);
    require(queue.empty() && queue.size() == 0 && !queue.full(), "initial state");
    require(!queue.dequeue() && queue.front() == nullptr, "empty access");
    std::cout << "PASS: empty queue and empty access\n";

    require(queue.enqueue(a, error) && queue.size() == 1, "single insertion");
    require(queue.enqueue(b, error) && queue.enqueue(c, error) && queue.size() == 3,
            "multiple insertions");
    std::cout << "PASS: single and multiple insertions\n";

    require(queue.front() && queue.front()->id == a.id && queue.size() == 3,
            "front does not remove item");
    std::cout << "PASS: front inspection\n";

    require(!queue.enqueue(a, error) && !error.empty(), "duplicate waiting ID");
    require(!queue.enqueue(d, error) && !error.empty() && queue.full(),
            "full queue rejection");
    require(queue.size() == 3 && queue.front()->id == a.id, "rejection preserves queue");
    std::cout << "PASS: duplicate waiting ID and full queue\n";

    for (const Job* expected : {&a, &b, &c}) {
        auto job = queue.dequeue();
        require(job && job->id == expected->id && job->sourcePath == expected->sourcePath &&
                job->expectedOutput == expected->expectedOutput &&
                job->submittedAtMs == expected->submittedAtMs &&
                job->limits.memoryBytes == expected->limits.memoryBytes, "FIFO data preservation");
        require(!queue.enqueue(*job, error), "duplicate in-flight job");
        require(queue.releaseDispatched(job->id, error), "release completed job");
    }
    require(queue.empty(), "queue drained");
    std::cout << "PASS: FIFO retrieval and in-flight duplicate rejection\n";

    Job invalid = d;
    invalid.expectedOutput.reset();
    require(!queue.enqueue(invalid, error) && !error.empty() && queue.empty(),
            "invalid submission");
    invalid = d;
    invalid.status = JobStatus::RUNNING;
    require(!queue.enqueue(invalid, error) && queue.empty(), "invalid status");
    invalid = d;
    invalid.id.clear();
    require(!queue.enqueue(invalid, error), "missing ID");
    invalid = d;
    invalid.sourcePath = (fixture.directory / "missing.cpp").string();
    require(!queue.enqueue(invalid, error), "missing source");
    std::cout << "PASS: invalid submissions and status rejected\n";

    JudgeConfig limited = config;
    limited.maxInputBytes = 1;
    JobQueue limitedQueue(limited);
    invalid = d;
    invalid.input = "12";
    require(!limitedQueue.enqueue(invalid, error), "queue applies configured validation");
    JobQueue zero(0);
    require(zero.full() && !zero.enqueue(a, error), "zero capacity");
    limited.maxQueueSize = -1;
    JobQueue negative(limited);
    require(negative.full() && !negative.enqueue(a, error), "invalid negative capacity");
    std::cout << "PASS: configured validation and capacity\n";

    // Simulate a busy worker and an IPC failure: the dispatcher must inspect
    // the front and NOT confirm it until transmission has succeeded.
    require(queue.enqueue(a, error) && queue.enqueue(b, error), "prepare dispatch");
    const auto firstId = queue.front()->id;
    for (int attempt = 0; attempt < 3; ++attempt)
        require(queue.front()->id == firstId && queue.size() == 2, "busy leaves waiting");
    std::cout << "PASS: simulated busy workers preserve waiting jobs\n";
    require(!queue.confirmDispatch(b.id, error) && queue.size() == 2 &&
            queue.front()->id == a.id, "out-of-order dispatch rejected");
    // Simulated failed transmission: no confirmation, followed by retry.
    require(queue.front()->id == a.id, "failed transmission keeps job");
    require(queue.confirmDispatch(a.id, error) && queue.size() == 1 &&
            queue.front()->id == b.id, "confirmed dispatch removes oldest");
    require(!queue.confirmDispatch(a.id, error) && !queue.enqueue(a, error),
            "cannot dispatch or enqueue active job twice");
    require(!queue.releaseDispatched(b.id, error), "cannot release waiting job");
    std::cout << "PASS: simulated failed dispatch and confirmation protocol\n";

    require(queue.enqueue(c, error) && queue.enqueue(d, error), "prepare shutdown");
    auto cancelled = queue.cancelPending();
    require(queue.isClosed() && queue.empty() && cancelled.size() == 3,
            "cancel all waiting jobs");
    require(cancelled[0].id == b.id && cancelled[1].id == c.id &&
            cancelled[2].id == d.id, "cancellation order and IDs");
    for (const auto& job : cancelled)
        require(job.status == JobStatus::FAILED, "cancelled status");
    require(!queue.enqueue(b, error) && queue.cancelPending().empty(),
            "admission remains closed and cancellation repeatable");
    require(queue.releaseDispatched(a.id, error), "in-flight ID survives cancellation");
    std::cout << "PASS: shutdown cancellation, closed admission and active tracking\n";

    JobQueue repeated(1);
    for (int i = 0; i < 100; ++i) {
        auto job = preparedJob(fixture, config);
        require(repeated.enqueue(job, error), "repeated admission");
        auto item = repeated.dequeue();
        require(item && item->id == job.id && repeated.empty(), "repeated removal");
        require(repeated.releaseDispatched(job.id, error), "repeated release");
    }
    require(repeated.enqueue(a, error) && repeated.dequeue().has_value(), "prepare clear");
    require(repeated.enqueue(b, error), "waiting job before clear");
    repeated.clear();
    require(repeated.empty() && !repeated.isClosed(), "legacy clear");
    require(!repeated.enqueue(a, error) && repeated.enqueue(b, error),
            "clear releases waiting IDs only");
    std::cout << "PASS: 100 repeated operations and legacy clear\n";

    std::cout << "All job queue tests passed.\n";
}
