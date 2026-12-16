#include "job_status.hpp"
#include <cstdlib>
#include <iostream>

using namespace judgebox;

static void require(bool condition, const char* name) {
    if (!condition) {
        std::cerr << "FAIL: " << name << '\n';
        std::exit(EXIT_FAILURE);
    }
}

static Job job(const std::string& id) {
    Job j;
    j.id = id;
    return j;
}

static EvaluationResult result(const std::string& id, Verdict verdict,
                               std::optional<int> worker = std::nullopt) {
    EvaluationResult r;
    r.jobId = id;
    r.verdict = verdict;
    r.status = verdict == Verdict::IE ? JobStatus::FAILED : JobStatus::COMPLETED;
    r.workerId = worker;
    r.message = "evaluation detail";
    return r;
}

int main() {
    JobStatusRegistry registry;
    std::string error;
    require(registry.registerJob(job("a"), error) &&
            registry.getStatus("a") == JobStatus::QUEUED, "queued registration");
    require(!registry.registerJob(job("a"), error), "duplicate registration");
    require(!registry.registerJob(job(""), error), "empty identifier");
    require(!registry.getStatus("missing") && !registry.getResult("missing"), "unknown job");
    require(!registry.recordProgress("missing", 1, JobStatus::COMPILING, error),
            "unknown progress");
    require(!registry.recordResult(result("missing", Verdict::IE), error), "unknown result");
    require(!registry.recordResult(result("a", Verdict::AC, 1), error), "unassigned success");
    require(registry.markDispatched("a", 1, error) &&
            registry.getStatus("a") == JobStatus::QUEUED, "assignment is not progress");
    require(!registry.markDispatched("a", 1, error), "duplicate assignment");
    require(!registry.recordProgress("a", 2, JobStatus::COMPILING, error),
            "wrong worker progress");
    require(!registry.recordProgress("a", 1, JobStatus::RUNNING, error),
            "invalid skipped compilation");
    require(registry.recordProgress("a", 1, JobStatus::COMPILING, error) &&
            registry.getStatus("a") == JobStatus::COMPILING, "confirmed compilation");
    require(registry.recordProgress("a", 1, JobStatus::RUNNING, error) &&
            registry.getStatus("a") == JobStatus::RUNNING, "confirmed execution");
    std::cout << "PASS: registration, assignment, confirmed progress and invalid transitions\n";

    require(!registry.recordResult(result("a", Verdict::AC, 2), error), "wrong result worker");
    auto invalid = result("a", Verdict::CE, 1);
    invalid.status = JobStatus::FAILED;
    require(!registry.recordResult(invalid, error), "student verdict is not internal failure");
    require(registry.recordResult(result("a", Verdict::AC, 1), error) &&
            registry.getStatus("a") == JobStatus::COMPLETED &&
            registry.getResult("a")->verdict == Verdict::AC &&
            registry.getResult("a")->message == "evaluation detail", "accepted verdict retained");
    require(!registry.recordProgress("a", 1, JobStatus::RUNNING, error), "terminal is immutable");
    require(!registry.recordResult(result("a", Verdict::WA, 1), error) &&
            registry.getResult("a")->verdict == Verdict::AC, "duplicate result cannot overwrite");
    std::cout << "PASS: terminal state, result identity and duplicate rejection\n";

    int worker = 2;
    for (auto v : {Verdict::CE, Verdict::WA, Verdict::RE, Verdict::TLE}) {
        const std::string id = "job-" + std::to_string(worker);
        require(registry.registerJob(job(id), error) &&
                registry.markDispatched(id, worker, error), "register student job");
        if (v == Verdict::CE)
            require(registry.recordProgress(id, worker, JobStatus::COMPILING, error),
                    "compilation progress before CE");
        require(registry.recordResult(result(id, v, worker), error) &&
                registry.getStatus(id) == JobStatus::COMPLETED &&
                registry.getResult(id)->verdict == v, "student verdict completed");
        ++worker;
    }
    std::cout << "PASS: CE, WA, RE and TLE remain completed; missing live stages safe\n";

    require(registry.registerJob(job("failure"), error) &&
            registry.markDispatched("failure", 3, error) &&
            registry.recordProgress("failure", 3, JobStatus::COMPILING, error) &&
            registry.recordResult(result("failure", Verdict::IE, 3), error) &&
            registry.getStatus("failure") == JobStatus::FAILED, "internal failure");
    require(registry.registerJob(job("cancelled"), error) &&
            registry.recordResult(result("cancelled", Verdict::IE), error) &&
            registry.getStatus("cancelled") == JobStatus::FAILED, "shutdown cancellation");
    require(registry.registerJob(job("send-failed"), error) &&
            registry.recordResult(result("send-failed", Verdict::IE, 4), error),
            "transmission failure before confirmed assignment");
    require(registry.registerJob(job("provisional"), error) &&
            registry.removeUnassigned("provisional") &&
            !registry.getStatus("provisional"), "queue rejection rollback");
    std::cout << "PASS: internal failures, shutdown and registration rollback\n";

    for (int i = 0; i < 100; ++i)
        require(registry.registerJob(job("parallel-" + std::to_string(i)), error),
                "independent queued records");
    for (int first = 0; first < 100; first += 3) {
        const int count = 100 - first < 3 ? 100 - first : 3;
        for (int offset = 0; offset < count; ++offset) {
            const auto id = "parallel-" + std::to_string(first + offset);
            require(registry.markDispatched(id, offset + 1, error), "independent tracking");
        }
        for (int offset = count - 1; offset >= 0; --offset) {
            const auto id = "parallel-" + std::to_string(first + offset);
            require(registry.recordResult(result(id, Verdict::AC, offset + 1), error) &&
                    registry.getStatus(id) == JobStatus::COMPLETED, "out-of-order result");
        }
    }
    require(jobStatusToString(JobStatus::RUNNING) == "RUNNING", "terminal display");
    auto legacy = job("legacy");
    require(updateJobStatus(legacy, JobStatus::COMPILING, error) &&
            !updateJobStatus(legacy, JobStatus::QUEUED, error), "shared transition interface");
    for (auto terminal : {JobStatus::COMPLETED, JobStatus::FAILED})
        for (auto next : {JobStatus::QUEUED, JobStatus::COMPILING, JobStatus::RUNNING,
                          JobStatus::COMPLETED, JobStatus::FAILED})
            require(!isValidTransition(terminal, next), "all terminal transitions forbidden");
    std::cout << "PASS: 100 independent submissions and out-of-order results\n";
    std::cout << "All job status tests passed.\n";
}
