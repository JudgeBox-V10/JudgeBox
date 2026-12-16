#ifndef JUDGEBOX_CLI_HPP
#define JUDGEBOX_CLI_HPP

#include "types.hpp"
#include <cstddef>
#include <iosfwd>
#include <vector>

namespace judgebox {

    enum class CommandType {
        SUBMIT, STATUS, RESULT, QUEUE, WORKERS, CONFIG, HELP, EXIT, INVALID
    };

    struct CLICommand {
        CommandType type = CommandType::INVALID;
        std::string arguments;
        std::vector<std::string> tokens;
        std::string error;
    };

    CLICommand parseCommand(const std::string& input);
    void printWelcome();
    void printHelp();
    void printResult(const EvaluationResult& result);
    void printError(const std::string& message);

    void printHelp(std::ostream& out);
    void printResult(std::ostream& out, const EvaluationResult& result,
                     bool showOutput = false);
    void printConfig(std::ostream& out, const JudgeConfig& config);

    struct QueueSnapshot {
        std::size_t waiting;
        std::size_t capacity;
        std::optional<std::string> nextJobId;
        bool closed;
    };

    // Only the owning daemon event loop calls these methods.
    class CliBackend {
    public:
        virtual ~CliBackend() = default;
        virtual bool available() const = 0;
        virtual bool submit(Job job, std::string& error) = 0;
        virtual std::optional<JobStatus> status(const std::string& id) const = 0;
        virtual std::optional<EvaluationResult> result(const std::string& id) const = 0;
        virtual QueueSnapshot queue() const = 0;
        virtual std::vector<WorkerInfo> workers() const = 0;
        // Must return promptly when no work is available; never wait for stdin.
        virtual bool service(std::string& error) = 0;
        virtual bool shutdownRequested() const { return false; }
        virtual bool shutdown(std::string& error) = 0;
    };

    // A diagnostic-only backend used while core dependencies are not linked.
    // Never accepts jobs or creates results.
    class UnavailableCliBackend final : public CliBackend {
    public:
        bool available() const override { return false; }
        bool submit(Job, std::string& error) override;
        std::optional<JobStatus> status(const std::string&) const override { return {}; }
        std::optional<EvaluationResult> result(const std::string&) const override { return {}; }
        QueueSnapshot queue() const override { return {0, 0, {}, true}; }
        std::vector<WorkerInfo> workers() const override { return {}; }
        bool service(std::string&) override { return true; }
        bool shutdown(std::string&) override { return true; }
    };

    enum class CliAction { CONTINUE, EXIT };

    // Does not wait for evaluation. The backend owns all processing.
    CliAction handleCommand(const std::string& line, CliBackend& backend,
                            const JudgeConfig& config, std::ostream& out,
                            std::ostream& errors);

    // Poll stdin with a bounded timeout and advance the daemon between reads.
    // The caller owns inputFd. EOF and exit both request coordinated shutdown.
    int runTerminal(int inputFd, CliBackend& backend, const JudgeConfig& config,
                    std::ostream& out, std::ostream& errors);

    // Production adapter is linked only in the integrated core build.
    int runDaemonCli(int inputFd, const JudgeConfig& config,
                     std::ostream& out, std::ostream& errors);

}

#endif
