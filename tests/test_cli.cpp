#include "cli.hpp"
#include "config.hpp"
#include "job_queue.hpp"
#include "job_status.hpp"
#include <chrono>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <thread>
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
bool has(const std::string& value, const std::string& part) {
    return value.find(part) != std::string::npos;
}

// Test double only: real shared queue/status modules are used, but no
// processes are spawned and no program evaluation is claimed.
class TestBackend final : public CliBackend {
public:
    explicit TestBackend(const JudgeConfig& config) : jobs(config), capacity(config.maxQueueSize) {
        for (int i = 1; i <= config.workerCount; ++i) {
            WorkerInfo w;
            w.id = i;
            w.pid = -1; // No real worker processes in this test.
            w.status = WorkerStatus::IDLE;
            records.push_back(w);
        }
    }
    bool available() const override { return true; }
    bool submit(Job job, std::string& error) override {
        if (!statuses.registerJob(job, error)) return false;
        if (!jobs.enqueue(job, error)) {
            statuses.removeUnassigned(job.id);
            return false;
        }
        accepted.push_back(std::move(job));
        return true;
    }
    std::optional<JobStatus> status(const std::string& id) const override {
        return statuses.getStatus(id);
    }
    std::optional<EvaluationResult> result(const std::string& id) const override {
        return statuses.getResult(id);
    }
    QueueSnapshot queue() const override {
        auto* first = jobs.front();
        return {jobs.size(), capacity, first ? std::optional<std::string>(first->id) :
                                               std::nullopt, jobs.isClosed()};
    }
    std::vector<WorkerInfo> workers() const override { return records; }
    bool service(std::string&) override { ++ticks; return true; }
    bool shutdown(std::string& error) override {
        stopped = true;
        for (const auto& pending : jobs.cancelPending()) {
            EvaluationResult r;
            r.jobId = pending.id;
            r.status = JobStatus::FAILED;
            r.verdict = Verdict::IE;
            if (!statuses.recordResult(r, error)) return false;
        }
        return true;
    }
    void assignWaiting() {
        for (auto& worker : records) {
            if (worker.status != WorkerStatus::IDLE || jobs.empty()) continue;
            auto job = jobs.dequeue();
            std::string error;
            require(statuses.markDispatched(job->id, worker.id, error), "simulated assignment");
            worker.status = WorkerStatus::BUSY;
            worker.currentJobId = job->id;
        }
    }
    void finishFirst() {
        auto& worker = records[0];
        EvaluationResult result;
        result.jobId = *worker.currentJobId;
        result.workerId = worker.id;
        result.status = JobStatus::COMPLETED;
        result.verdict = Verdict::AC;
        result.compilation.status = CompilationStatus::SUCCESS;
        result.execution.status = ExecutionStatus::SUCCESS;
        result.execution.stdoutData = "10\n";
        result.execution.exitCode = 0;
        std::string error;
        require(statuses.recordResult(result, error) && jobs.releaseDispatched(result.jobId, error),
                "simulated completion");
        worker.status = WorkerStatus::IDLE;
        worker.currentJobId.reset();
    }
    JobQueue jobs;
    std::size_t capacity;
    JobStatusRegistry statuses;
    std::vector<WorkerInfo> records;
    std::vector<Job> accepted;
    int ticks = 0;
    bool stopped = false;
};

struct Fixture {
    fs::path directory;
    Fixture() {
        auto pattern = (fs::temp_directory_path() / "judgebox-cli-XXXXXX").string();
        const char* name = ::mkdtemp(pattern.data());
        require(name != nullptr, "create test directory");
        directory = name;
    }
    ~Fixture() {
        std::error_code error;
        fs::remove_all(directory, error);
    }
};
}

int main() {
    auto parsed = parseCommand("  submit \"test file.cpp\" 'input data' - ");
    require(parsed.type == CommandType::SUBMIT && parsed.tokens.size() == 3 &&
            parsed.tokens[0] == "test file.cpp" && parsed.tokens[1] == "input data" &&
            parsed.tokens[2] == "-", "quoted paths");
    require(!parseCommand("submit \"unfinished").error.empty(), "unmatched quote rejected");
    require(!parseCommand("invalid").error.empty(), "invalid command");
    std::cout << "PASS: command parsing and quoted arguments\n";

    Fixture fixture;
    const auto source = fixture.directory / "addition file.cpp";
    fs::copy_file("tests/fixtures/addition.cpp", source);
    JudgeConfig config = getDefaultConfig();
    config.maxQueueSize = 5;
    config.defaultLimits.memoryBytes = 64ULL * 1024 * 1024;
    TestBackend backend(config);
    std::ostringstream out, errors;
    auto command = [&](const std::string& text) {
        out.str(""); out.clear(); errors.str(""); errors.clear();
        return handleCommand(text, backend, config, out, errors);
    };
    command("help");
    require(has(out.str(), "submit") && has(out.str(), "workers"), "help");
    command("config");
    require(has(out.str(), "workerCount=3") && has(out.str(), "memoryBytes=67108864"),
            "active config");
    command("submit missing.cpp - -");
    require(has(errors.str(), "Source file unavailable"), "missing source");
    command("submit \"" + source.string() + "\" missing.in -");
    require(has(errors.str(), "Cannot open test data file"), "missing test input");
    command("submit \"" + source.string() + "\" -");
    require(has(errors.str(), "Usage: submit"), "missing expected argument");
    command("status invalid-id");
    require(has(errors.str(), "Unknown submission ID"), "invalid ID");
    command("bad-command");
    require(has(errors.str(), "Unknown command"), "invalid command message");
    const auto regular = "submit \"" + source.string() +
                         "\" tests/fixtures/addition.in tests/fixtures/addition.out";
    for (int i = 0; i < 5; ++i) {
        command(regular);
        require(errors.str().empty() && has(out.str(), "Submission accepted"), "queue submission");
    }
    require(backend.accepted[0].input == "4 6\n" &&
            backend.accepted[0].expectedOutput == std::optional<std::string>("10\n") &&
            backend.accepted[0].limits.memoryBytes == config.defaultLimits.memoryBytes,
            "file data and configured limits preserved");
    command(regular);
    require(has(errors.str(), "full"), "queue capacity error");
    backend.assignWaiting();
    command("queue");
    require(has(out.str(), "2/5") && has(out.str(), backend.accepted[3].id), "queue inspection");
    command("workers");
    require(has(out.str(), "Worker records: 3") && has(out.str(), "BUSY") &&
            !has(out.str(), "PID: -1"), "simulated worker inspection");
    const auto id = backend.accepted[0].id;
    command("status " + id);
    require(has(out.str(), "Status: QUEUED"), "last confirmed status");
    command("result " + id);
    require(has(out.str(), "Result not yet available"), "pending result");
    backend.finishFirst();
    command("result " + id);
    require(has(out.str(), "AC (ACCEPTED)") && !has(out.str(), "Program Output:"),
            "result without output");
    command("result " + id + " --output");
    require(has(out.str(), "Program Output:\n10") &&
            has(out.str(), "Execution Time: unavailable") && has(out.str(), "Exit Code: 0"),
            "show output and unavailable metrics");
    std::cout << "PASS: validated jobs, five queued submissions, three simulated workers, inspection\n";

    command("submit \"" + source.string() + "\" - -");
    require(backend.accepted.back().input.empty() &&
            backend.accepted.back().expectedOutput.has_value() &&
            backend.accepted.back().expectedOutput->empty(), "explicit empty input/output");
    JudgeConfig restricted = config;
    restricted.maxInputBytes = 1;
    out.str(""); errors.str("");
    handleCommand(regular, backend, restricted, out, errors);
    require(has(errors.str(), "size limit"), "oversized data file");
    std::cout << "PASS: empty inputs, invalid paths, full queue and file size validation\n";

    for (auto verdict : {Verdict::WA, Verdict::CE, Verdict::TLE, Verdict::RE, Verdict::IE}) {
        EvaluationResult r;
        r.jobId = "test-result";
        r.verdict = verdict;
        r.status = verdict == Verdict::IE ? JobStatus::FAILED : JobStatus::COMPLETED;
        r.compilation.diagnostics = "syntax error\x1b[2J";
        r.execution.wallTimeExceeded = verdict == Verdict::TLE;
        out.str(""); out.clear();
        printResult(out, r, true);
        require(has(out.str(), "Execution Time: unavailable") &&
                has(out.str(), "Compiler Diagnostics:") &&
                !has(out.str(), "\x1b"), "safe diagnostics and unavailable metrics");
        const std::string expected = verdict == Verdict::WA ? "WA (WRONG ANSWER)" :
            verdict == Verdict::CE ? "CE (COMPILATION ERROR)" :
            verdict == Verdict::TLE ? "TLE (TIME LIMIT EXCEEDED)" :
            verdict == Verdict::RE ? "RE (RUNTIME ERROR)" : "IE (INTERNAL ERROR)";
        require(has(out.str(), expected), "verdict presentation");
    }
    std::cout << "PASS: all verdicts, diagnostics, optional output and absent metrics\n";

    UnavailableCliBackend unavailable;
    out.str(""); errors.str("");
    handleCommand(regular, unavailable, config, out, errors);
    require(has(errors.str(), "Evaluation unavailable") && !has(out.str(), "accepted"),
            "unavailable core never pretends to accept submissions");
    require(command("exit") == CliAction::EXIT, "exit command");

    // A pipe with a partial command must not block the event loop waiting
    // for the remainder. Close without newline to exercise EOF handling.
    int descriptors[2];
    require(::pipe(descriptors) == 0, "terminal pipe");
    std::thread writer([&]() {
        const auto a = ::write(descriptors[1], "he", 2);
        require(a == 2, "partial command write");
        std::this_thread::sleep_for(std::chrono::milliseconds(160));
        const auto b = ::write(descriptors[1], "lp\nconfig", 9);
        require(b == 9, "remaining command write");
        ::close(descriptors[1]);
    });
    out.str(""); errors.str("");
    require(runTerminal(descriptors[0], backend, config, out, errors) == 0, "terminal EOF");
    writer.join();
    ::close(descriptors[0]);
    require(backend.ticks >= 3 && backend.stopped && has(out.str(), "workerCount=3") &&
            has(out.str(), "Shutdown complete."), "bounded input polling and shutdown");
    std::cout << "PASS: partial terminal input, daemon service, EOF and shutdown\n";
    std::cout << "All CLI tests passed.\n";
}
