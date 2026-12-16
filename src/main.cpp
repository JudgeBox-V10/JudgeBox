#include "compiler.hpp"
#include "job_queue.hpp"
#include "verdict.hpp"
#include "types.hpp"

#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <sys/stat.h>
#include <csignal>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <queue>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>

#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <unistd.h>

namespace fs = std::filesystem;
using namespace judgebox;

static constexpr const char* SOCKET_PATH = "/tmp/judgebox.sock";
static constexpr std::size_t MAX_SOURCE_BYTES = 1024 * 1024;
static constexpr std::size_t MAX_INPUT_BYTES = 1024 * 1024;
static constexpr std::size_t MAX_EXPECTED_BYTES = 1024 * 1024;

struct StoredResult {
    EvaluationResult result;
    std::string diagnostics;
};

static std::mutex stateMutex;
static std::condition_variable queueChanged;
static std::queue<Job> pendingJobs;
static std::unordered_map<std::string, StoredResult> results;
static std::atomic<bool> stopping{false};

static bool readExact(int fd, char* data, std::size_t length) {
    std::size_t done = 0;

    while (done < length) {
        ssize_t n = ::recv(fd, data + done, length - done, 0);

        if (n == 0) return false;

        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }

        done += static_cast<std::size_t>(n);
    }

    return true;
}

static bool writeAll(int fd, const std::string& data) {
    std::size_t done = 0;

    while (done < data.size()) {
        ssize_t n = ::send(
            fd,
            data.data() + done,
            data.size() - done,
            MSG_NOSIGNAL
        );

        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }

        done += static_cast<std::size_t>(n);
    }

    return true;
}

static bool readLine(int fd, std::string& line) {
    line.clear();
    char c;

    while (line.size() < 4096) {
        ssize_t n = ::recv(fd, &c, 1, 0);

        if (n == 0) return false;

        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }

        if (c == '\n') return true;

        if (c != '\r') line.push_back(c);
    }

    return false;
}

static std::string statusName(JobStatus status) {
    switch (status) {
        case JobStatus::QUEUED: return "QUEUED";
        case JobStatus::COMPILING: return "COMPILING";
        case JobStatus::RUNNING: return "RUNNING";
        case JobStatus::COMPLETED: return "COMPLETED";
        case JobStatus::FAILED: return "FAILED";
    }

    return "FAILED";
}

static std::string verdictName(Verdict verdict) {
    switch (verdict) {
        case Verdict::AC: return "AC";
        case Verdict::WA: return "WA";
        case Verdict::CE: return "CE";
        case Verdict::TLE: return "TLE";
        case Verdict::RE: return "RE";
        case Verdict::IE: return "IE";
        default: return "PENDING";
    }
}

static std::string normalizeOutput(const std::string& input) {
    std::string output;
    bool pendingSpace = false;

    for (unsigned char c : input) {
        if (c == ' ' || c == '\t' || c == '\n' ||
            c == '\r' || c == '\f' || c == '\v') {

            if (!output.empty()) {
                pendingSpace = true;
            }
        } else {
            if (pendingSpace) {
                output.push_back(' ');
            }

            output.push_back(static_cast<char>(c));
            pendingSpace = false;
        }
    }

    return output;
}

static ExecutionResult runExecutable(
    const Job& job,
    const CompilationResult& compilation
) {
    ExecutionResult result;

    const fs::path inputPath =
        fs::path(job.workspacePath) / "stdin.txt";

    const fs::path outputPath =
        fs::path(job.workspacePath) / "stdout.txt";

    const fs::path errorPath =
        fs::path(job.workspacePath) / "stderr.txt";

    {
        std::ofstream input(inputPath, std::ios::binary);

        input.write(
            job.input.data(),
            static_cast<std::streamsize>(job.input.size())
        );

        if (!input) {
            result.status = ExecutionStatus::INTERNAL_ERROR;
            result.errorMessage = "Cannot write stdin file.";
            return result;
        }
    }

    auto start = std::chrono::steady_clock::now();

    pid_t pid = ::fork();

    if (pid < 0) {
        result.status = ExecutionStatus::INTERNAL_ERROR;
        result.errorMessage = std::strerror(errno);
        return result;
    }

    if (pid == 0) {
        (void)::setpgid(0, 0);

        FILE* in = std::freopen(inputPath.c_str(), "rb", stdin);
        FILE* out = std::freopen(outputPath.c_str(), "wb", stdout);
        FILE* err = std::freopen(errorPath.c_str(), "wb", stderr);

        if (!in || !out || !err) {
            _exit(126);
        }

        struct rlimit cpu {
            static_cast<rlim_t>(job.limits.cpuHardSeconds),
            static_cast<rlim_t>(job.limits.cpuHardSeconds)
        };

        struct rlimit mem {
            static_cast<rlim_t>(job.limits.memoryBytes),
            static_cast<rlim_t>(job.limits.memoryBytes)
        };

        struct rlimit fsize {
            static_cast<rlim_t>(job.limits.fileSizeBytes),
            static_cast<rlim_t>(job.limits.fileSizeBytes)
        };

        (void)::setrlimit(RLIMIT_CPU, &cpu);
        (void)::setrlimit(RLIMIT_AS, &mem);
        (void)::setrlimit(RLIMIT_FSIZE, &fsize);

        ::execl(
            compilation.executablePath.c_str(),
            compilation.executablePath.c_str(),
            static_cast<char*>(nullptr)
        );

        _exit(127);
    }

    (void)::setpgid(pid, pid);

    int raw = 0;
    bool done = false;

    const auto timeout =
        std::chrono::milliseconds(job.limits.wallTimeMs);

    while (!done) {
        pid_t w = ::waitpid(pid, &raw, WNOHANG);

        if (w == pid) {
            done = true;
            break;
        }

        if (w < 0 && errno != EINTR) {
            result.status = ExecutionStatus::INTERNAL_ERROR;
            result.errorMessage = "waitpid failed.";
            ::kill(-pid, SIGKILL);
            break;
        }

        if (std::chrono::steady_clock::now() - start >= timeout) {
            ::kill(-pid, SIGKILL);

            while (::waitpid(pid, &raw, 0) < 0 && errno == EINTR) {
            }

            result.status = ExecutionStatus::TIME_LIMIT_EXCEEDED;
            result.wallTimeExceeded = true;
            done = true;
            break;
        }

        std::this_thread::sleep_for(
            std::chrono::milliseconds(2)
        );
    }

    result.wallTimeMs =
        static_cast<std::uint64_t>(
            std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::steady_clock::now() - start
            ).count()
        );

    auto readFile = [](const fs::path& path,
                       std::uint64_t maxBytes) {
        std::ifstream file(path, std::ios::binary);
        std::string data;

        if (file) {
            data.assign(
                std::istreambuf_iterator<char>(file),
                {}
            );
        }

        if (data.size() > maxBytes) {
            data.resize(static_cast<std::size_t>(maxBytes));
        }

        return data;
    };

    result.stdoutData =
        readFile(outputPath, job.limits.maxStdoutBytes);

    result.stderrData =
        readFile(errorPath, job.limits.maxStderrBytes);

    if (result.status == ExecutionStatus::TIME_LIMIT_EXCEEDED) {
        return result;
    }

    if (WIFEXITED(raw)) {
        result.exitCode = WEXITSTATUS(raw);

        result.status =
            (*result.exitCode == 0)
            ? ExecutionStatus::SUCCESS
            : ExecutionStatus::RUNTIME_ERROR;

    } else if (WIFSIGNALED(raw)) {
        result.terminationSignal = WTERMSIG(raw);
        result.status = ExecutionStatus::RUNTIME_ERROR;

    } else {
        result.status = ExecutionStatus::INTERNAL_ERROR;
    }

    return result;
}

static void processJob(Job job) {
    EvaluationResult evaluation;

    evaluation.jobId = job.id;
    evaluation.status = JobStatus::COMPILING;

    {
        std::lock_guard<std::mutex> lock(stateMutex);
        results[job.id].result = evaluation;
    }

    JudgeConfig config;
    config.compilerPath = "/usr/bin/g++";
    config.compileTimeoutMs = 15000;

    CompilationResult compilation = compile(job, config);

    evaluation.compilation = compilation;

    if (compilation.status == CompilationStatus::SUCCESS) {
        evaluation.status = JobStatus::RUNNING;

        {
            std::lock_guard<std::mutex> lock(stateMutex);
            results[job.id].result = evaluation;
        }

        evaluation.execution = runExecutable(job, compilation);

        if (evaluation.execution.status == ExecutionStatus::SUCCESS &&
            job.expectedOutput.has_value() &&
            normalizeOutput(evaluation.execution.stdoutData) !=
            normalizeOutput(*job.expectedOutput)) {

            evaluation.verdict = Verdict::WA;
        }
    }

    if (evaluation.verdict != Verdict::WA) {
        evaluation.verdict =
            generateVerdict(job, compilation, evaluation.execution);
    }

    evaluation.status = JobStatus::COMPLETED;

    evaluation.message =
        compilation.status == CompilationStatus::COMPILE_ERROR
        ? "Compilation failed."
        : "Evaluation finished.";

    evaluation.totalTimeMs =
        compilation.durationMs +
        evaluation.execution.wallTimeMs.value_or(0);

    {
        std::lock_guard<std::mutex> lock(stateMutex);

        results[job.id].result = evaluation;
        results[job.id].diagnostics = compilation.diagnostics;
    }
}

static void workerLoop() {
    while (!stopping) {
        Job job;

        {
            std::unique_lock<std::mutex> lock(stateMutex);

            queueChanged.wait(lock, [] {
                return stopping || !pendingJobs.empty();
            });

            if (stopping && pendingJobs.empty()) {
                return;
            }

            job = std::move(pendingJobs.front());
            pendingJobs.pop();
        }

        processJob(std::move(job));
    }
}

static void handleClient(int client) {
    std::string command;

    if (!readLine(client, command)) {
        return;
    }

    if (command.rfind("GET ", 0) == 0) {
        const std::string id = command.substr(4);

        std::lock_guard<std::mutex> lock(stateMutex);

        auto it = results.find(id);

        if (it == results.end()) {
            writeAll(client, "NOT_FOUND\n");
            return;
        }

        const auto& r = it->second.result;

        std::string response =
            "OK\n" +
            r.jobId + "\n" +
            statusName(r.status) + "\n" +
            verdictName(r.verdict) + "\n" +
            std::to_string(r.totalTimeMs.value_or(0)) + "\n" +
            it->second.diagnostics + "\n" +
            r.execution.stdoutData + "\n" +
            r.execution.stderrData + "\n";

        writeAll(client, response);
        return;
    }

    if (command.rfind("SUBMIT ", 0) != 0) {
        writeAll(client, "ERROR unknown command\n");
        return;
    }

    // SUBMIT <id> <source_bytes> <input_bytes> <expected_bytes>
    std::vector<std::string> parts;
    std::size_t pos = 0;

    while (pos < command.size()) {
        while (pos < command.size() && command[pos] == ' ') {
            ++pos;
        }

        std::size_t end = command.find(' ', pos);

        if (end == std::string::npos) {
            end = command.size();
        }

        if (end > pos) {
            parts.push_back(command.substr(pos, end - pos));
        }

        pos = end + 1;
    }

    if (parts.size() != 5) {
        writeAll(client, "ERROR invalid SUBMIT header\n");
        return;
    }

    std::string id = parts[1];

    std::size_t sourceSize = 0;
    std::size_t inputSize = 0;
    std::size_t expectedSize = 0;

    try {
        sourceSize = std::stoull(parts[2]);
        inputSize = std::stoull(parts[3]);
        expectedSize = std::stoull(parts[4]);
    } catch (...) {
        writeAll(client, "ERROR invalid lengths\n");
        return;
    }

    if (id.empty() || id.size() > 128 ||
        sourceSize == 0 || sourceSize > MAX_SOURCE_BYTES ||
        inputSize > MAX_INPUT_BYTES ||
        expectedSize > MAX_EXPECTED_BYTES) {

        writeAll(client, "ERROR invalid submission size or ID\n");
        return;
    }

    std::string source(sourceSize, '\0');
    std::string input(inputSize, '\0');
    std::string expected(expectedSize, '\0');

    if (!readExact(client, source.data(), sourceSize) ||
        !readExact(client, input.data(), inputSize) ||
        !readExact(client, expected.data(), expectedSize)) {

        writeAll(client, "ERROR incomplete request body\n");
        return;
    }

    fs::path root = fs::absolute("workspaces");

    std::error_code ec;
    fs::create_directories(root, ec);

    if (ec) {
        writeAll(client, "ERROR cannot create workspaces\n");
        return;
    }

    fs::path workspace = root / id;

    if (!fs::create_directory(workspace, ec) || ec) {
        writeAll(client, "ERROR duplicate ID or workspace failure\n");
        return;
    }

    fs::path sourcePath = workspace / "source.cpp";

    {
        std::ofstream out(sourcePath, std::ios::binary);

        out.write(
            source.data(),
            static_cast<std::streamsize>(source.size())
        );

        if (!out) {
            fs::remove_all(workspace, ec);
            writeAll(client, "ERROR cannot save source\n");
            return;
        }
    }

    Job job;

    job.id = id;
    job.sourcePath = fs::absolute(sourcePath).string();
    job.language = "cpp";
    job.input = std::move(input);
    job.expectedOutput = std::move(expected);
    job.workspacePath = fs::absolute(workspace).string();
    job.status = JobStatus::QUEUED;

    job.submittedAtMs =
        static_cast<std::uint64_t>(
            std::chrono::duration_cast<std::chrono::milliseconds>(
                std::chrono::system_clock::now().time_since_epoch()
            ).count()
        );

    {
        std::lock_guard<std::mutex> lock(stateMutex);

        if (results.count(id)) {
            fs::remove_all(workspace, ec);
            writeAll(client, "ERROR duplicate submission ID\n");
            return;
        }

        StoredResult stored;
        stored.result.jobId = id;
        stored.result.status = JobStatus::QUEUED;
        stored.result.verdict = Verdict::PENDING;

        results.emplace(id, std::move(stored));
        pendingJobs.push(std::move(job));
    }

    queueChanged.notify_one();

    writeAll(client, "ACCEPTED " + id + " QUEUED\n");
}

int main() {
    ::signal(SIGPIPE, SIG_IGN);
    ::unlink(SOCKET_PATH);

    int server = ::socket(AF_UNIX, SOCK_STREAM, 0);

    if (server < 0) {
        std::cerr << "socket: " << std::strerror(errno) << '\n';
        return 1;
    }

    sockaddr_un address{};
    address.sun_family = AF_UNIX;

    std::strncpy(
        address.sun_path,
        SOCKET_PATH,
        sizeof(address.sun_path) - 1
    );

    if (::bind(
            server,
            reinterpret_cast<sockaddr*>(&address),
            sizeof(address)
        ) < 0) {

        std::cerr << "bind: " << std::strerror(errno) << '\n';
        ::close(server);
        return 1;
    }

    ::chmod(SOCKET_PATH, 0600);

    if (::listen(server, 32) < 0) {
        std::cerr << "listen: " << std::strerror(errno) << '\n';
        ::close(server);
        ::unlink(SOCKET_PATH);
        return 1;
    }

    std::thread worker(workerLoop);

    std::cout
        << "JudgeBox daemon listening on "
        << SOCKET_PATH
        << std::endl;

    while (true) {
        int client = ::accept(server, nullptr, nullptr);

        if (client < 0) {
            if (errno == EINTR) {
                continue;
            }

            std::cerr << "accept: " << std::strerror(errno) << '\n';
            break;
        }

        handleClient(client);
        ::close(client);
    }

    stopping = true;
    queueChanged.notify_all();
    worker.join();

    ::close(server);
    ::unlink(SOCKET_PATH);

    return 0;
}