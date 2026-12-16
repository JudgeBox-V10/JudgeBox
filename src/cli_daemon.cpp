#include "daemon.hpp"

#include <iostream>
#include <utility>

namespace judgebox {

bool JudgeDaemon::startCli(std::string& error) {
    error.clear();
    if (!initialize(error)) return false;
    running = true;
    return true;
}

bool JudgeDaemon::serviceCli(std::string& error) {
    if (!initialized) {
        error = "Daemon is not initialized.";
        return false;
    }
    // TECH-06 must implement a bounded/nonblocking event step, not run()
    // or a blocking wait. The terminal stays on the owning event loop.
    return processEvents(error);
}

QueueSnapshot JudgeDaemon::getQueueSnapshot() const {
    const auto* first = queue.front();
    return {queue.size(), static_cast<std::size_t>(config.maxQueueSize),
            first ? std::optional<std::string>(first->id) : std::nullopt,
            queue.isClosed()};
}

std::vector<WorkerInfo> JudgeDaemon::getWorkerSnapshot() const {
    return pool.getWorkers();
}

namespace {
class DaemonCliBackend final : public CliBackend {
public:
    explicit DaemonCliBackend(JudgeDaemon& daemon) : daemon(daemon) {}
    bool available() const override { return true; }
    bool submit(Job job, std::string& error) override {
        return daemon.submitJob(std::move(job), error);
    }
    std::optional<JobStatus> status(const std::string& id) const override {
        return daemon.getJobStatus(id);
    }
    std::optional<EvaluationResult> result(const std::string& id) const override {
        return daemon.getResult(id);
    }
    QueueSnapshot queue() const override { return daemon.getQueueSnapshot(); }
    std::vector<WorkerInfo> workers() const override { return daemon.getWorkerSnapshot(); }
    bool service(std::string& error) override { return daemon.serviceCli(error); }
    bool shutdownRequested() const override { return daemon.shutdownRequested(); }
    bool shutdown(std::string& error) override {
        daemon.requestShutdown();
        return daemon.shutdown(error);
    }
private:
    JudgeDaemon& daemon;
};
}

int runDaemonCli(int inputFd, const JudgeConfig& config,
                 std::ostream& out, std::ostream& errors) {
    JudgeDaemon daemon(config);
    std::string error;
    if (!daemon.startCli(error)) {
        errors << "Unable to initialize judge daemon: " << error << '\n';
        // Existing core must make shutdown safe after partial initialization.
        std::string cleanupError;
        if (!daemon.shutdown(cleanupError))
            errors << "Daemon cleanup failed: " << cleanupError << '\n';
        return 1;
    }
    DaemonCliBackend backend(daemon);
    return runTerminal(inputFd, backend, config, out, errors);
}

} // namespace judgebox
