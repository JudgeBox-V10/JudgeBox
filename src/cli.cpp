#include "cli.hpp"
#include "job.hpp"
#include "job_status.hpp"

#include <cerrno>
#include <cstring>
#include <iostream>
#include <poll.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <utility>

namespace judgebox {
namespace {
constexpr std::size_t MAX_COMMAND_BYTES = 64 * 1024;
constexpr int TERMINAL_POLL_MS = 50;
const char* CORE_UNAVAILABLE = "Evaluation unavailable: integrated worker core is not linked.";

const char* verdictName(Verdict verdict) {
    switch (verdict) {
        case Verdict::PENDING: return "PENDING";
        case Verdict::AC: return "AC (ACCEPTED)";
        case Verdict::WA: return "WA (WRONG ANSWER)";
        case Verdict::CE: return "CE (COMPILATION ERROR)";
        case Verdict::TLE: return "TLE (TIME LIMIT EXCEEDED)";
        case Verdict::RE: return "RE (RUNTIME ERROR)";
        case Verdict::IE: return "IE (INTERNAL ERROR)";
    }
    return "Unknown";
}
const char* compilationName(CompilationStatus status) {
    switch (status) {
        case CompilationStatus::NOT_STARTED: return "Not started";
        case CompilationStatus::SUCCESS: return "Successful";
        case CompilationStatus::COMPILE_ERROR: return "Compilation error";
        case CompilationStatus::TIMEOUT: return "Compilation timed out";
        case CompilationStatus::INTERNAL_ERROR: return "Internal error";
    }
    return "Unknown";
}
const char* executionName(ExecutionStatus status) {
    switch (status) {
        case ExecutionStatus::NOT_STARTED: return "Not started";
        case ExecutionStatus::SUCCESS: return "Successful";
        case ExecutionStatus::TIME_LIMIT_EXCEEDED: return "Time limit exceeded";
        case ExecutionStatus::RUNTIME_ERROR: return "Runtime error";
        case ExecutionStatus::OUTPUT_LIMIT_EXCEEDED: return "Output limit exceeded";
        case ExecutionStatus::INTERNAL_ERROR: return "Internal error";
    }
    return "Unknown";
}
const char* workerName(WorkerStatus status) {
    switch (status) {
        case WorkerStatus::IDLE: return "IDLE";
        case WorkerStatus::BUSY: return "BUSY";
        case WorkerStatus::STOPPED: return "STOPPED";
    }
    return "Unknown";
}

// Do not allow compiler/program output or arbitrary filenames to inject
// control sequences into the user's terminal. Preserve printable ASCII,
// newlines and tabs; escape other bytes, including ESC and carriage return.
std::string displayText(const std::string& value) {
    constexpr char hex[] = "0123456789ABCDEF";
    std::string out;
    for (unsigned char c : value) {
        if ((c >= 32 && c <= 126) || c == '\n' || c == '\t')
            out += static_cast<char>(c);
        else {
            out += "\\x";
            out += hex[c >> 4];
            out += hex[c & 15];
        }
    }
    return out;
}

void errorMessage(std::ostream& out, const std::string& message) {
    out << "Error: " << displayText(message) << '\n';
}
template<class T>
void metric(std::ostream& out, const char* label, const std::optional<T>& value,
            const char* unit = "") {
    out << label << ": ";
    if (value) out << *value << unit;
    else out << "unavailable";
    out << '\n';
}

bool readDataFile(const std::string& path, std::uint64_t maximum,
                  std::string& value, std::string& error) {
    value.clear();
    if (path == "-") return true; // explicit empty input/output
    if (path.empty() || path.find('\0') != std::string::npos) {
        error = "Invalid test data file path.";
        return false;
    }
    int fd;
    do { fd = ::open(path.c_str(), O_RDONLY | O_CLOEXEC | O_NONBLOCK); }
    while (fd < 0 && errno == EINTR);
    if (fd < 0) {
        error = "Cannot open test data file " + path + ": " + std::strerror(errno);
        return false;
    }
    struct CloseFd {
        int fd;
        ~CloseFd() { if (fd >= 0) ::close(fd); }
    } guard{fd};
    struct stat info {};
    int rc;
    do { rc = ::fstat(fd, &info); } while (rc < 0 && errno == EINTR);
    if (rc < 0 || !S_ISREG(info.st_mode) || info.st_size < 0) {
        error = "Test data must be an accessible regular file: " + path;
        return false;
    }
    if (static_cast<std::uint64_t>(info.st_size) > maximum) {
        error = "Test data exceeds configured size limit: " + path;
        return false;
    }
    char buffer[4096];
    for (;;) {
        const auto count = ::read(fd, buffer, sizeof(buffer));
        if (count == 0) break;
        if (count < 0) {
            if (errno == EINTR) continue;
            error = "Cannot read test data file " + path + ": " + std::strerror(errno);
            return false;
        }
        if (static_cast<std::uint64_t>(count) > maximum - value.size()) {
            error = "Test data exceeds configured size limit: " + path;
            return false;
        }
        value.append(buffer, static_cast<std::size_t>(count));
    }
    guard.fd = -1;
    if (::close(fd) < 0) {
        error = "Cannot close test data file: " + path;
        return false;
    }
    return true;
}
} // namespace

CLICommand parseCommand(const std::string& input) {
    CLICommand command;
    if (input.size() > MAX_COMMAND_BYTES || input.find('\0') != std::string::npos) {
        command.error = "Invalid or oversized command.";
        return command;
    }
    std::vector<std::string> words;
    std::string word;
    char quote = 0;
    bool started = false, escape = false;
    for (char c : input) {
        if (escape) {
            word += c;
            escape = false;
            started = true;
        } else if (c == '\\' && quote != '\'') {
            escape = true;
            started = true;
        } else if (quote) {
            if (c == quote) quote = 0;
            else word += c;
        } else if (c == '\'' || c == '"') {
            quote = c;
            started = true;
        } else if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
            if (started) { words.push_back(std::move(word)); word.clear(); started = false; }
        } else {
            word += c;
            started = true;
        }
    }
    if (quote || escape) {
        command.error = "Unfinished quotation or escape in command.";
        return command;
    }
    if (started) words.push_back(std::move(word));
    if (words.empty()) return command;
    const auto& name = words.front();
    if (name == "submit") command.type = CommandType::SUBMIT;
    else if (name == "status") command.type = CommandType::STATUS;
    else if (name == "result") command.type = CommandType::RESULT;
    else if (name == "queue") command.type = CommandType::QUEUE;
    else if (name == "workers") command.type = CommandType::WORKERS;
    else if (name == "config") command.type = CommandType::CONFIG;
    else if (name == "help") command.type = CommandType::HELP;
    else if (name == "exit") command.type = CommandType::EXIT;
    else command.error = "Unknown command: " + name + ". Use help.";
    command.tokens.assign(words.begin() + 1, words.end());
    const auto start = input.find_first_not_of(" \t\r\n");
    const auto end = input.find_first_of(" \t\r\n", start);
    if (end != std::string::npos) command.arguments = input.substr(end + 1);
    return command;
}

void printWelcome() { std::cout << "Welcome to JudgeBox\n"; }
void printHelp() { printHelp(std::cout); }
void printError(const std::string& message) { errorMessage(std::cerr, message); }
void printResult(const EvaluationResult& result) { printResult(std::cout, result, false); }

void printHelp(std::ostream& out) {
    out << "Commands:\n"
        << "  help                                      Show commands\n"
        << "  submit <source.cpp> <input-file|-> <expected-file|->\n"
        << "                                            Queue controlled C++ submission\n"
        << "  status <id>                               Show last confirmed status\n"
        << "  result <id> [--output]                    Show result, optionally stdout/stderr\n"
        << "  queue                                     Show waiting queue and next ID\n"
        << "  workers                                   Show worker availability\n"
        << "  config                                    Show active settings\n"
        << "  exit                                      Request controlled shutdown\n"
        << "Quote paths containing spaces. '-' means explicitly empty data.\n";
}

void printResult(std::ostream& out, const EvaluationResult& result, bool showOutput) {
    out << "Submission ID: " << displayText(result.jobId) << '\n';
    metric(out, "Worker ID", result.workerId);
    out << "Status: " << jobStatusToString(result.status)
        << "\nVerdict: " << verdictName(result.verdict)
        << "\nCompilation: " << compilationName(result.compilation.status)
        << "\nExecution: " << executionName(result.execution.status) << '\n';
    metric(out, "Execution Time", result.execution.wallTimeMs, " ms");
    metric(out, "CPU Time", result.execution.cpuTimeMs, " ms");
    metric(out, "Peak Memory", result.execution.peakMemoryBytes, " bytes");
    metric(out, "Total Time", result.totalTimeMs, " ms");
    metric(out, "Exit Code", result.execution.exitCode);
    metric(out, "Termination Signal", result.execution.terminationSignal);
    if (result.execution.wallTimeExceeded) out << "Wall-clock timeout reported.\n";
    if (result.execution.cpuTimeExceeded) out << "CPU timeout reported.\n";
    if (result.execution.stdoutTruncated) out << "Standard output was truncated.\n";
    if (result.execution.stderrTruncated) out << "Standard error was truncated.\n";
    if (result.compilation.diagnosticsTruncated) out << "Compiler diagnostics were truncated.\n";
    if (!result.compilation.diagnostics.empty())
        out << "Compiler Diagnostics:\n" << displayText(result.compilation.diagnostics) << '\n';
    if (!result.compilation.errorMessage.empty())
        out << "Compilation Detail: " << displayText(result.compilation.errorMessage) << '\n';
    if (!result.execution.errorMessage.empty())
        out << "Execution Detail: " << displayText(result.execution.errorMessage) << '\n';
    if (!result.message.empty()) out << "Detail: " << displayText(result.message) << '\n';
    if (showOutput) {
        if (result.execution.status == ExecutionStatus::NOT_STARTED) {
            out << "Program Output: unavailable (execution not started)\n";
        } else {
            out << "Program Output:\n" << displayText(result.execution.stdoutData)
                << "\nProgram Standard Error:\n" << displayText(result.execution.stderrData) << '\n';
        }
    }
}

void printConfig(std::ostream& out, const JudgeConfig& c) {
    const auto& l = c.defaultLimits;
    out << "workerCount=" << c.workerCount << "\nmaxQueueSize=" << c.maxQueueSize
        << "\ncompileTimeoutMs=" << c.compileTimeoutMs
        << "\nwatchdogIntervalMs=" << c.watchdogIntervalMs
        << "\ncpuSoftSeconds=" << l.cpuSoftSeconds << "\ncpuHardSeconds=" << l.cpuHardSeconds
        << "\nwallTimeMs=" << l.wallTimeMs << "\nmemoryBytes=" << l.memoryBytes
        << "\nfileSizeBytes=" << l.fileSizeBytes << "\nmaxOpenFiles=" << l.maxOpenFiles
        << "\nmaxStdoutBytes=" << l.maxStdoutBytes << "\nmaxStderrBytes=" << l.maxStderrBytes
        << "\nmaxCompilerOutputBytes=" << c.maxCompilerOutputBytes
        << "\nmaxSourceBytes=" << c.maxSourceBytes << "\nmaxInputBytes=" << c.maxInputBytes
        << "\nmaxExpectedOutputBytes=" << c.maxExpectedOutputBytes
        << "\nmaxIpcMessageBytes=" << c.maxIpcMessageBytes
        << "\ncompilerPath=" << displayText(c.compilerPath)
        << "\nworkspaceRoot=" << displayText(c.workspaceRoot) << '\n';
}

bool UnavailableCliBackend::submit(Job, std::string& error) {
    error = CORE_UNAVAILABLE;
    return false;
}

CliAction handleCommand(const std::string& line, CliBackend& backend,
                        const JudgeConfig& config, std::ostream& out,
                        std::ostream& errors) {
    const auto command = parseCommand(line);
    const auto& args = command.tokens;
    auto fail = [&](const std::string& message) {
        errorMessage(errors, message);
        return CliAction::CONTINUE;
    };
    if (!command.error.empty()) return fail(command.error);
    if (command.type == CommandType::INVALID) return CliAction::CONTINUE; // blank line

    switch (command.type) {
        case CommandType::HELP:
        case CommandType::CONFIG:
        case CommandType::QUEUE:
        case CommandType::WORKERS:
        case CommandType::EXIT:
            if (!args.empty()) return fail("This command takes no arguments.");
            break;
        case CommandType::SUBMIT:
            if (args.size() != 3)
                return fail("Usage: submit <source.cpp> <input-file|-> <expected-file|->");
            break;
        case CommandType::STATUS:
            if (args.size() != 1 || args[0].empty()) return fail("Usage: status <id>");
            break;
        case CommandType::RESULT:
            if (args.empty() || args[0].empty() || args.size() > 2 ||
                (args.size() == 2 && args[1] != "--output"))
                return fail("Usage: result <id> [--output]");
            break;
        default: break;
    }

    if (command.type == CommandType::HELP) { printHelp(out); return CliAction::CONTINUE; }
    if (command.type == CommandType::CONFIG) { printConfig(out, config); return CliAction::CONTINUE; }
    if (command.type == CommandType::EXIT) return CliAction::EXIT;

    if (command.type == CommandType::SUBMIT) {
        auto submission = makeDefaultJob(config);
        submission.sourcePath = args[0];
        std::string expected, error;
        if (!readDataFile(args[1], config.maxInputBytes, submission.input, error) ||
            !readDataFile(args[2], config.maxExpectedOutputBytes, expected, error))
            return fail(error);
        submission.expectedOutput = std::move(expected);
        auto job = createJob(std::move(submission), config, error);
        if (!job) return fail(error);
        const auto id = job->id;
        if (!backend.available()) return fail(CORE_UNAVAILABLE);
        if (!backend.submit(std::move(*job), error)) return fail(error);
        out << "Submission accepted. Submission ID: " << id << "\nStatus: QUEUED\n";
        return CliAction::CONTINUE;
    }
    if (!backend.available()) return fail(CORE_UNAVAILABLE);
    if (command.type == CommandType::STATUS) {
        auto status = backend.status(args[0]);
        if (!status) return fail("Unknown submission ID: " + args[0]);
        out << "Submission ID: " << displayText(args[0])
            << "\nStatus: " << jobStatusToString(*status) << '\n';
    } else if (command.type == CommandType::RESULT) {
        auto status = backend.status(args[0]);
        if (!status) return fail("Unknown submission ID: " + args[0]);
        auto result = backend.result(args[0]);
        if (!result) {
            out << "Result not yet available. Status: " << jobStatusToString(*status) << '\n';
        } else {
            printResult(out, *result, args.size() == 2);
        }
    } else if (command.type == CommandType::QUEUE) {
        auto queue = backend.queue();
        out << "Waiting submissions: " << queue.waiting << '/' << queue.capacity
            << "\nAdmission: " << (queue.closed ? "closed" : "open")
            << "\nNext submission: "
            << (queue.nextJobId ? displayText(*queue.nextJobId) : "none") << '\n';
    } else if (command.type == CommandType::WORKERS) {
        auto workers = backend.workers();
        out << "Worker records: " << workers.size() << '\n';
        for (const auto& worker : workers) {
            out << "Worker " << worker.id << ": " << workerName(worker.status) << " | PID: ";
            if (worker.pid > 0) out << worker.pid;
            else out << "unavailable";
            out << " | Job: " << (worker.currentJobId ? displayText(*worker.currentJobId) : "none")
                << '\n';
        }
    }
    return CliAction::CONTINUE;
}

int runTerminal(int inputFd, CliBackend& backend, const JudgeConfig& config,
                std::ostream& out, std::ostream& errors) {
    out << "Welcome to JudgeBox\n";
    if (!backend.available()) out << CORE_UNAVAILABLE << '\n';
    printHelp(out);
    const bool interactive = ::isatty(inputFd) != 0;
    auto prompt = [&]() { if (interactive) out << "judgebox> " << std::flush; };
    prompt();
    out.flush();
    std::string line, error;
    bool discarding = false, done = false;
    int result = 0;
    auto finishLine = [&]() {
        if (discarding) errorMessage(errors, "Command exceeded maximum length.");
        else if (handleCommand(line, backend, config, out, errors) == CliAction::EXIT)
            done = true;
        if (!done) {
            error.clear();
            if (!backend.service(error)) {
                errorMessage(errors, error.empty() ? "Daemon event processing failed." : error);
                result = 1;
                done = true;
            }
            if (backend.shutdownRequested()) done = true;
        }
        line.clear();
        discarding = false;
        if (!done) prompt();
        out.flush();
        errors.flush();
    };
    while (!done) {
        error.clear();
        if (!backend.service(error)) {
            errorMessage(errors, error.empty() ? "Daemon event processing failed." : error);
            result = 1;
            break;
        }
        if (backend.shutdownRequested()) break;
        pollfd terminal{inputFd, POLLIN, 0};
        const int ready = ::poll(&terminal, 1, TERMINAL_POLL_MS);
        if (ready < 0) {
            if (errno == EINTR) continue;
            errorMessage(errors, std::string("Terminal poll failed: ") + std::strerror(errno));
            result = 1;
            break;
        }
        if (ready == 0) continue;
        if (terminal.revents & (POLLERR | POLLNVAL)) {
            errorMessage(errors, "Terminal input channel failed.");
            result = 1;
            break;
        }
        if (!(terminal.revents & (POLLIN | POLLHUP))) continue;
        char buffer[4096];
        const auto count = ::read(inputFd, buffer, sizeof(buffer));
        if (count < 0) {
            if (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) continue;
            errorMessage(errors, std::string("Terminal read failed: ") + std::strerror(errno));
            result = 1;
            break;
        }
        if (count == 0) {
            if (!line.empty() || discarding) finishLine();
            break;
        }
        for (ssize_t i = 0; i < count && !done; ++i) {
            if (buffer[i] == '\n') finishLine();
            else if (!discarding) {
                if (line.size() >= MAX_COMMAND_BYTES) { discarding = true; line.clear(); }
                else line += buffer[i];
            }
        }
    }
    out << "Shutdown requested.\n";
    error.clear();
    if (!backend.shutdown(error)) {
        errorMessage(errors, error.empty() ? "Daemon shutdown failed." : error);
        return 1;
    }
    out << "Shutdown complete.\n";
    return result;
}

} // namespace judgebox
