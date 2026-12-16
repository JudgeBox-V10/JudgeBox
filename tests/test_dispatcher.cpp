#include "dispatcher.hpp"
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
    JobQueue queue(config);
    Dispatcher dispatcher;
    std::string error;
    std::vector<WorkerInfo> records(3);
    std::vector<WorkerInfo*> workers;
    for (int i = 0; i < 3; ++i) {
        records[i].id = i + 1;
        records[i].pid = 100 + i; // simulated, no real processes
        records[i].status = WorkerStatus::IDLE;
        workers.push_back(&records[i]);
    }
    std::vector<std::string> sent;
    Dispatcher::Sender send = [&](const WorkerInfo& worker, const Job& job,
                                  IPCBuffer&, std::string&) {
        require(worker.status == WorkerStatus::BUSY && worker.currentJobId == job.id,
                "reserve worker before sending");
        sent.push_back(job.id);
        return IPCStatus::SUCCESS;
    };
    auto dispatch = [&]() { return dispatcher.dispatchNextJob(queue, workers, send, error); };
    auto enqueue = [&]() {
        auto job = preparedJob(fixture, config);
        require(queue.enqueue(job, error), "enqueue validated job");
        return job;
    };
    auto completed = [](const Job& job, int workerId) {
        EvaluationResult r;
        r.jobId = job.id;
        r.workerId = workerId;
        r.status = JobStatus::COMPLETED;
        r.verdict = Verdict::AC;
        return r;
    };
    require(dispatch().status == DispatchStatus::QUEUE_EMPTY, "empty queue");
    const auto a = enqueue(), b = enqueue(), c = enqueue(), d = enqueue(), e = enqueue();
    require(dispatch().workerId == 1 && dispatch().workerId == 2 &&
            dispatch().workerId == 3, "three separate assignments");
    require(sent == std::vector<std::string>{a.id, b.id, c.id}, "FIFO order");
    require(queue.size() == 2 && dispatch().status == DispatchStatus::NO_IDLE_WORKER,
            "busy workers preserve waiting jobs");
    std::cout << "PASS: FIFO assignments, concurrent workers and excess jobs\n";
    require(!dispatcher.completeJob(queue, records[0], completed(b, 1), error),
            "reject wrong job ID");
    require(!dispatcher.completeJob(queue, records[1], completed(b, 3), error),
            "reject wrong worker ID");
    auto unfinished = completed(b, 2);
    unfinished.status = JobStatus::RUNNING;
    require(!dispatcher.completeJob(queue, records[1], unfinished, error), "reject nonterminal");
    require(dispatcher.completeJob(queue, records[1], completed(b, 2), error),
            "out-of-order completion");
    require(!dispatcher.completeJob(queue, records[1], completed(b, 2), error),
            "reject duplicate completion");
    require(dispatch().workerId == 2 && sent.back() == d.id, "worker reuse");
    require(dispatcher.completeJob(queue, records[0], completed(a, 1), error), "complete A");
    require(dispatch().workerId == 1 && sent.back() == e.id, "next FIFO assignment");
    std::cout << "PASS: output identity, duplicate rejection and worker reuse\n";

    std::optional<EvaluationResult> failure;
    require(dispatcher.stopWorker(queue, records[2], "worker exited", failure, error) &&
            failure && failure->jobId == c.id && failure->verdict == Verdict::IE &&
            records[2].status == WorkerStatus::STOPPED, "worker exit resolves assignment");
    require(dispatcher.stopWorker(queue, records[2], "duplicate", failure, error) && !failure,
            "duplicate worker exit");
    require(dispatcher.completeJob(queue, records[0], completed(e, 1), error) &&
            dispatcher.completeJob(queue, records[1], completed(d, 2), error), "complete remaining");
    std::cout << "PASS: failed worker produces controlled failure\n";

    const auto f = enqueue(), g = enqueue();
    int calls = 0;
    Dispatcher::Sender partial = [&](const WorkerInfo&, const Job& job, IPCBuffer& buffer,
                                      std::string&) {
        require(job.id == f.id, "pending FIFO job");
        if (++calls == 1) {
            buffer.data = "frame";
            buffer.offset = 2;
            return IPCStatus::WOULD_BLOCK;
        }
        require(buffer.data == "frame" && buffer.offset == 2, "retain partial frame");
        return IPCStatus::SUCCESS;
    };
    require(dispatcher.dispatchNextJob(queue, workers, partial, error).status ==
            DispatchStatus::WOULD_BLOCK && queue.size() == 2 &&
            dispatcher.pendingWorkerId() == 1, "partial write reserves worker and queue");
    require(!dispatcher.completeJob(queue, records[0], completed(f, 1), error),
            "result before full transmission rejected");
    require(dispatcher.dispatchNextJob(queue, workers, partial, error).status ==
            DispatchStatus::DISPATCHED && queue.size() == 1, "resume same frame");
    require(dispatcher.completeJob(queue, records[0], completed(f, 1), error), "complete F");
    std::cout << "PASS: nonblocking partial send resumes without losing FIFO\n";

    auto broken = [](const WorkerInfo&, const Job&, IPCBuffer& buffer, std::string& msg) {
        buffer.offset = 1;
        msg = "broken channel";
        return IPCStatus::CLOSED;
    };
    auto failed = dispatcher.dispatchNextJob(queue, workers, broken, error);
    require(failed.status == DispatchStatus::ERROR && failed.failure &&
            failed.failure->jobId == g.id && failed.failure->status == JobStatus::FAILED &&
            queue.empty() && records[0].status == WorkerStatus::STOPPED,
            "transmission failure explicitly resolved");
    require(!dispatcher.pendingWorkerId(), "failed dispatch clears pending");
    std::cout << "PASS: IPC failure cannot silently lose or redispatch job\n";

    for (int i = 0; i < 100; ++i) {
        const auto job = enqueue();
        require(dispatch().workerId == 2, "only surviving idle worker selected");
        require(dispatcher.completeJob(queue, records[1], completed(job, 2), error),
                "repeat dispatch and completion");
    }
    std::cout << "PASS: 100 repeated assignments; stopped workers excluded\n";
    // Verify termination of a worker while its frame is only partially sent.
    const auto interrupted = enqueue(), preserved = enqueue();
    auto blocked = [](const WorkerInfo&, const Job&, IPCBuffer& buffer, std::string&) {
        buffer.data = "frame";
        buffer.offset = 1;
        return IPCStatus::WOULD_BLOCK;
    };
    require(dispatcher.dispatchNextJob(queue, workers, blocked, error).status ==
            DispatchStatus::WOULD_BLOCK, "pending assignment before exit");
    require(dispatcher.stopWorker(queue, records[1], "exit during send", failure, error) &&
            failure && failure->jobId == interrupted.id && !dispatcher.pendingWorkerId() &&
            queue.size() == 1 && queue.front()->id == preserved.id,
            "partial worker exit resolves only reserved job");
    std::cout << "PASS: worker exit during partial send preserves remaining FIFO jobs\n";

    // Use a new worker record to exercise regular shutdown, independently
    // of the prior stopped pool. Automatic replacement is not implemented.
    records[1].status = WorkerStatus::IDLE;
    records[1].pid = 200;
    require(dispatch().workerId == 2, "dispatch preserved job");
    require(dispatcher.completeJob(queue, records[1], completed(preserved, 2), error),
            "complete preserved job");
    const auto active = enqueue(), waiting = enqueue();
    require(dispatch().workerId == 2, "active assignment");
    const auto cancelled = queue.cancelPending();
    require(cancelled.size() == 1 && cancelled[0].id == waiting.id, "shutdown pending cancellation");
    require(dispatch().status == DispatchStatus::SHUTDOWN, "no dispatch after shutdown");
    require(dispatcher.stopWorker(queue, records[1], "shutdown", failure, error) &&
            failure && failure->jobId == active.id, "resolve active shutdown");
    std::cout << "PASS: controlled shutdown stops dispatch\n";
    std::cout << "All dispatcher tests passed.\n";
}
