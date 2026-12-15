
#include <algorithm>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <csignal>
#include <condition_variable>
#include <deque>
#include <fstream>
#include <iostream>
#include <mutex>
#include <queue>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include <fcntl.h>
#include <sys/resource.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

#include "types.hpp"
#include "compiler.hpp"
#include "executor.hpp"
#include "verdict.hpp"
#include "job_queue.hpp"
#include "worker_pool.hpp"
#include "dispatcher.hpp"

namespace {

std::atomic<unsigned long long> temporaryCounter{0};

std::string readFile(const std::string& path) {
    std::ifstream file(path);

    if (!file) {
        throw std::runtime_error("Cannot open file: " + path);
    }

    std::ostringstream contents;
    contents << file.rdbuf();

    return contents.str();
}

bool writeFile(
    const std::string& path,
    const std::string& contents
) {
    std::ofstream file(path);

    if (!file) {
        return false;
    }

    file << contents;

    return file.good();
}

std::string normalizeOutput(const std::string& value) {
    std::istringstream stream(value);

    std::string line;
    std::string result;

    while (std::getline(stream, line)) {
        while (!line.empty() &&
               (line.back() == ' ' ||
                line.back() == '\t' ||
                line.back() == '\r')) {
            line.pop_back();
        }

        std::size_t start = line.find_first_not_of(" \t\r");

        if (start != std::string::npos) {
            result += line.substr(start);
        }

        result += '\n';
    }

    return result;
}

std::string makeTemporaryPath(const std::string& prefix) {
    return "/tmp/" + prefix + "_" +
           std::to_string(getpid()) + "_" +
           std::to_string(
               temporaryCounter.fetch_add(1)
           );
}

void removeFile(const std::string& path) {
    if (!path.empty()) {
        unlink(path.c_str());
    }
}

const char* verdictName(Verdict verdict) {
    switch (verdict) {
        case Verdict::AC:
            return "ACCEPTED";

        case Verdict::WA:
            return "WRONG ANSWER";

        case Verdict::CE:
            return "COMPILATION ERROR";

        case Verdict::TLE:
            return "TIME LIMIT EXCEEDED";

        case Verdict::RE:
            return "RUNTIME ERROR";

        case Verdict::IE:
            return "INTERNAL ERROR";

        default:
            return "PENDING";
    }
}

} // namespace


// ============================================================
// COMPILER
// ============================================================

CompilationResult compile(const Job& job) {
    CompilationResult result;

    const std::string executablePath =
        makeTemporaryPath("judgebox_program");

    int pipefd[2];

    if (pipe(pipefd) == -1) {
        result.diagnostics = "Failed to create compiler output pipe.";
        return result;
    }

    pid_t pid = fork();

    if (pid < 0) {
        close(pipefd[0]);
        close(pipefd[1]);

        result.diagnostics = "Failed to start compiler.";
        return result;
    }

    if (pid == 0) {
        close(pipefd[0]);

        dup2(pipefd[1], STDOUT_FILENO);
        dup2(pipefd[1], STDERR_FILENO);

        close(pipefd[1]);

        execlp(
            "g++",
            "g++",
            "-std=c++17",
            "-O2",
            "-pipe",
            job.sourcePath.c_str(),
            "-o",
            executablePath.c_str(),
            static_cast<char*>(nullptr)
        );

        _exit(127);
    }

    close(pipefd[1]);

    std::string diagnostics;
    char buffer[4096];

    ssize_t bytesRead;

    while ((bytesRead = read(
        pipefd[0],
        buffer,
        sizeof(buffer)
    )) > 0) {
        diagnostics.append(
            buffer,
            static_cast<std::size_t>(bytesRead)
        );
    }

    close(pipefd[0]);

    int status = 0;

    while (waitpid(pid, &status, 0) == -1 && errno == EINTR) {
    }

    result.diagnostics = diagnostics;

    if (WIFEXITED(status) && WEXITSTATUS(status) == 0) {
        result.success = true;
        result.executablePath = executablePath;
    } else {
        result.success = false;
        removeFile(executablePath);
    }

    return result;
}


// ============================================================
// EXECUTOR
// ============================================================

namespace judgebox {

ExecutionResult execute(
    const Job& job,
    const CompilationResult& compilation,
    const JudgeConfig& config
) {
    (void)config;

    ExecutionResult result;

    if (!compilation.success ||
        compilation.executablePath.empty()) {

        result.status = ExecutionStatus::RUNTIME_ERROR;
        result.error = "Executable is not available.";
        result.exitCode = -1;

        return result;
    }

    const std::string inputPath =
        makeTemporaryPath("judgebox_input");

    const std::string outputPath =
        makeTemporaryPath("judgebox_output");

    const std::string errorPath =
        makeTemporaryPath("judgebox_error");

    if (!writeFile(inputPath, job.input)) {
        result.status = ExecutionStatus::RUNTIME_ERROR;
        result.error = "Failed to create input file.";

        return result;
    }

    pid_t pid = fork();

    if (pid < 0) {
        result.status = ExecutionStatus::RUNTIME_ERROR;
        result.error = "Failed to start submitted program.";

        removeFile(inputPath);

        return result;
    }

    if (pid == 0) {
        int inputFd = open(inputPath.c_str(), O_RDONLY);

        int outputFd = open(
            outputPath.c_str(),
            O_WRONLY | O_CREAT | O_TRUNC,
            0600
        );

        int errorFd = open(
            errorPath.c_str(),
            O_WRONLY | O_CREAT | O_TRUNC,
            0600
        );

        if (inputFd < 0 || outputFd < 0 || errorFd < 0) {
            _exit(126);
        }

        dup2(inputFd, STDIN_FILENO);
        dup2(outputFd, STDOUT_FILENO);
        dup2(errorFd, STDERR_FILENO);

        close(inputFd);
        close(outputFd);
        close(errorFd);

        struct rlimit memoryLimit {};

        memoryLimit.rlim_cur =
            static_cast<rlim_t>(job.limits.memoryLimitMb) *
            1024 * 1024;

        memoryLimit.rlim_max = memoryLimit.rlim_cur;

        setrlimit(RLIMIT_AS, &memoryLimit);

        struct rlimit cpuLimit {};

        rlim_t seconds =
            static_cast<rlim_t>(
                (job.limits.timeLimitMs + 999) / 1000
            );

        if (seconds < 1) {
            seconds = 1;
        }

        cpuLimit.rlim_cur = seconds;
        cpuLimit.rlim_max = seconds + 1;

        setrlimit(RLIMIT_CPU, &cpuLimit);

        execl(
            compilation.executablePath.c_str(),
            compilation.executablePath.c_str(),
            static_cast<char*>(nullptr)
        );

        _exit(127);
    }

    const auto start = std::chrono::steady_clock::now();

    int status = 0;

    bool finished = false;
    bool timedOut = false;

    while (!finished) {
        pid_t waitResult = waitpid(pid, &status, WNOHANG);

        if (waitResult == pid) {
            finished = true;
            break;
        }

        if (waitResult == -1) {
            if (errno == EINTR) {
                continue;
            }

            result.error = "Failed while waiting for submitted program.";

            kill(pid, SIGKILL);
            waitpid(pid, &status, 0);

            finished = true;
            break;
        }

        auto now = std::chrono::steady_clock::now();

        auto elapsed =
            std::chrono::duration_cast<std::chrono::milliseconds>(
                now - start
            ).count();

        if (elapsed > job.limits.timeLimitMs) {
            timedOut = true;

            kill(pid, SIGKILL);
            waitpid(pid, &status, 0);

            finished = true;
            break;
        }

        usleep(1000);
    }

    const auto end = std::chrono::steady_clock::now();

    result.durationMs =
        static_cast<int>(
            std::chrono::duration_cast<std::chrono::milliseconds>(
                end - start
            ).count()
        );

    if (timedOut) {
        result.status = ExecutionStatus::TIME_LIMIT;
        result.error = "Time limit exceeded.";
    }
    else if (WIFEXITED(status) && WEXITSTATUS(status) == 0) {
        result.status = ExecutionStatus::SUCCESS;
        result.exitCode = 0;
    }
    else {
        result.status = ExecutionStatus::RUNTIME_ERROR;

        if (WIFEXITED(status)) {
            result.exitCode = WEXITSTATUS(status);
        }
        else if (WIFSIGNALED(status)) {
            result.exitCode = 128 + WTERMSIG(status);
        }
        else {
            result.exitCode = -1;
        }

        result.error = "Program terminated with a runtime error.";
    }

    try {
        result.output = readFile(outputPath);
    }
    catch (...) {
        result.output.clear();
    }

    try {
        std::string runtimeError = readFile(errorPath);

        if (!runtimeError.empty()) {
            result.error += "\n" + runtimeError;
        }
    }
    catch (...) {
    }

    removeFile(inputPath);
    removeFile(outputPath);
    removeFile(errorPath);

    return result;
}


// ============================================================
// VERDICT GENERATOR
// ============================================================

Verdict generateVerdict(
    const Job& job,
    const CompilationResult& compilation,
    const ExecutionResult& execution
) {
    if (!compilation.success) {
        return Verdict::CE;
    }

    if (execution.status == ExecutionStatus::TIME_LIMIT) {
        return Verdict::TLE;
    }

    if (execution.status == ExecutionStatus::RUNTIME_ERROR) {
        return Verdict::RE;
    }

    if (normalizeOutput(execution.output) ==
        normalizeOutput(job.expectedOutput)) {

        return Verdict::AC;
    }

    return Verdict::WA;
}


// ============================================================
// JOB PROCESSING
// ============================================================

EvaluationResult processJob(
    const Job& job,
    const JudgeConfig& config
) {
    EvaluationResult evaluation;

    evaluation.jobId = job.id;

    // Status: COMPILING
    Job currentJob = job;
    currentJob.status = JobStatus::COMPILING;

    CompilationResult compilation = compile(currentJob);

    evaluation.compileOutput = compilation.diagnostics;

    if (!compilation.success) {
        evaluation.verdict = Verdict::CE;
        evaluation.errorMessage = compilation.diagnostics;

        currentJob.status = JobStatus::FAILED;

        return evaluation;
    }

    // Status: RUNNING
    currentJob.status = JobStatus::RUNNING;

    ExecutionResult execution =
        execute(currentJob, compilation, config);

    evaluation.runtimeOutput = execution.output;
    evaluation.durationMs = execution.durationMs;
    evaluation.errorMessage = execution.error;

    evaluation.verdict =
        generateVerdict(currentJob, compilation, execution);

    if (evaluation.verdict == Verdict::IE) {
        currentJob.status = JobStatus::FAILED;
    } else {
        currentJob.status = JobStatus::COMPLETED;
    }

    removeFile(compilation.executablePath);

    return evaluation;
}


// ============================================================
// WORKER POOL
// ============================================================

bool WorkerPool::start(
    const JudgeConfig& judgeConfig,
    std::string& errorMessage
) {
    std::lock_guard<std::mutex> lock(mutex);

    if (!threads.empty()) {
        errorMessage = "Worker pool has already been started.";
        return false;
    }

    if (judgeConfig.workerCount <= 0) {
        errorMessage = "Worker count must be greater than zero.";
        return false;
    }

    config = judgeConfig;
    stopping = false;

    workers.clear();
    threads.clear();

    for (int i = 0; i < config.workerCount; ++i) {
        WorkerInfo worker;

        worker.id = i + 1;
        worker.status = WorkerStatus::IDLE;

        workers.push_back(worker);
    }

    try {
        for (const auto& worker : workers) {
            threads.emplace_back(
                &WorkerPool::workerLoop,
                this,
                worker.id
            );
        }
    }
    catch (const std::exception& exception) {
        stopping = true;
        errorMessage = exception.what();

        condition.notify_all();

        // Threads are joined outside the lock below.
    }

    if (stopping) {
        // A thread creation failure occurred.
        // The lock must be released before joining.
    }

    return !stopping;
}


void WorkerPool::workerLoop(int workerId) {
    while (true) {
        Job job;

        {
            std::unique_lock<std::mutex> lock(mutex);

            condition.wait(lock, [&]() {
                return stopping ||
                    std::find_if(
                        taskQueue.begin(),
                        taskQueue.end(),
                        [&](const auto& task) {
                            return task.first == workerId;
                        }
                    ) != taskQueue.end();
            });

            auto it = std::find_if(
                taskQueue.begin(),
                taskQueue.end(),
                [&](const auto& task) {
                    return task.first == workerId;
                }
            );

            if (it == taskQueue.end()) {
                if (stopping) {
                    break;
                }

                continue;
            }

            job = it->second;
            taskQueue.erase(it);
        }

        EvaluationResult result = processJob(job, config);

        {
            std::lock_guard<std::mutex> lock(mutex);

            resultQueue.push(result);
        }

        condition.notify_all();
    }
}


bool WorkerPool::assignJob(
    const Job& job,
    std::string& errorMessage
) {
    std::lock_guard<std::mutex> lock(mutex);

    if (stopping) {
        errorMessage = "Worker pool is stopping.";
        return false;
    }

    auto worker = std::find_if(
        workers.begin(),
        workers.end(),
        [](const WorkerInfo& item) {
            return item.status == WorkerStatus::IDLE;
        }
    );

    if (worker == workers.end()) {
        errorMessage = "No idle worker available.";
        return false;
    }

    worker->status = WorkerStatus::BUSY;
    worker->jobId = job.id;

    try {
        taskQueue.push_back({worker->id, job});
    }
    catch (...) {
        worker->status = WorkerStatus::IDLE;
        worker->jobId.clear();

        errorMessage = "Failed to add task to worker queue.";
        return false;
    }

    condition.notify_all();

    return true;
}


bool WorkerPool::waitForResult(EvaluationResult& result) {
    std::unique_lock<std::mutex> lock(mutex);

    condition.wait(lock, [&]() {
        return !resultQueue.empty() ||
               (stopping && taskQueue.empty());
    });

    if (resultQueue.empty()) {
        return false;
    }

    result = resultQueue.front();
    resultQueue.pop();

    return true;
}


WorkerInfo* WorkerPool::findIdleWorker() {
    for (auto& worker : workers) {
        if (worker.status == WorkerStatus::IDLE) {
            return &worker;
        }
    }

    return nullptr;
}


WorkerInfo* WorkerPool::findWorker(int workerId) {
    for (auto& worker : workers) {
        if (worker.id == workerId) {
            return &worker;
        }
    }

    return nullptr;
}


const std::vector<WorkerInfo>& WorkerPool::getWorkers() const {
    return workers;
}


bool WorkerPool::checkWorkers(std::string& errorMessage) {
    std::lock_guard<std::mutex> lock(mutex);

    if (workers.empty()) {
        errorMessage = "No workers are available.";
        return false;
    }

    for (const auto& worker : workers) {
        if (worker.status == WorkerStatus::STOPPED) {
            errorMessage = "A worker has stopped unexpectedly.";
            return false;
        }
    }

    return true;
}


bool WorkerPool::shutdown(std::string& errorMessage) {
    {
        std::lock_guard<std::mutex> lock(mutex);

        stopping = true;
    }

    condition.notify_all();

    for (auto& thread : threads) {
        if (thread.joinable()) {
            thread.join();
        }
    }

    threads.clear();

    {
        std::lock_guard<std::mutex> lock(mutex);

        for (auto& worker : workers) {
            worker.status = WorkerStatus::STOPPED;
            worker.jobId.clear();
        }
    }

    (void)errorMessage;

    return true;
}


WorkerPool::~WorkerPool() {
    std::string errorMessage;
    shutdown(errorMessage);
}


// ============================================================
// DISPATCHER
// ============================================================

DispatchStatus dispatchNextJob(
    JobQueue& queue,
    WorkerPool& pool,
    std::string& errorMessage
) {
    auto job = queue.dequeue();

    if (!job.has_value()) {
        return DispatchStatus::QUEUE_EMPTY;
    }

    if (!pool.assignJob(job.value(), errorMessage)) {
        std::string queueError;

        if (!queue.enqueue(job.value(), queueError)) {
            errorMessage += " " + queueError;
            return DispatchStatus::ERROR;
        }

        return DispatchStatus::NO_IDLE_WORKER;
    }

    return DispatchStatus::DISPATCHED;
}


bool completeJob(
    WorkerPool& pool,
    const EvaluationResult& result,
    std::string& errorMessage
) {
    std::lock_guard<std::mutex> lock(pool.mutex);

    auto worker = std::find_if(
        pool.workers.begin(),
        pool.workers.end(),
        [&](const WorkerInfo& item) {
            return item.jobId == result.jobId &&
                   item.status == WorkerStatus::BUSY;
        }
    );

    if (worker == pool.workers.end()) {
        errorMessage = "Could not find worker for completed job.";
        return false;
    }

    worker->status = WorkerStatus::IDLE;
    worker->jobId.clear();

    pool.condition.notify_all();

    return true;
}

} // namespace judgebox


// ============================================================
// MAIN
// ============================================================

int main(int argc, char* argv[]) {

    // Usage:
    // ./judgebox source.cpp input.txt expected.txt
    //
    // Multiple jobs:
    // ./judgebox source1.cpp input1.txt expected1.txt \
    //            source2.cpp input2.txt expected2.txt

    if (argc < 4 || (argc - 1) % 3 != 0) {
        std::cerr
            << "Usage:\n"
            << "./judgebox source.cpp input.txt expected.txt\n\n"
            << "For multiple submissions:\n"
            << "./judgebox source1.cpp input1.txt expected1.txt "
            << "source2.cpp input2.txt expected2.txt\n";

        return 1;
    }

    try {
        const int jobCount = (argc - 1) / 3;

        JudgeConfig config;
        config.compiler = "g++";
        config.standard = "c++17";
        config.workerCount = 2;

        judgebox::JobQueue queue(100);
        judgebox::WorkerPool pool;

        std::vector<Job> jobs;

        for (int i = 0; i < jobCount; ++i) {
            int argument = 1 + (i * 3);

            Job job;

            job.id = "job-" + std::to_string(i + 1);
            job.sourcePath = argv[argument];
            job.language = "cpp";
            job.input = readFile(argv[argument + 1]);
            job.expectedOutput = readFile(argv[argument + 2]);

            job.limits.timeLimitMs = 2000;
            job.limits.memoryLimitMb = 256;
            job.status = JobStatus::QUEUED;

            std::string queueError;

            if (!queue.enqueue(job, queueError)) {
                throw std::runtime_error(queueError);
            }

            jobs.push_back(job);
        }

        std::cout << "\nJudgeBox C++17 Judge\n";
        std::cout << "--------------------\n";

        std::cout << "Submissions: " << jobCount << "\n";
        std::cout << "Workers: " << config.workerCount << "\n";
        std::cout << "Queue capacity: 100\n";

        std::string startError;

        if (!pool.start(config, startError)) {
            throw std::runtime_error(
                "Could not start worker pool: " + startError
            );
        }

        std::cout << "\nWorker pool started.\n";

        int completedJobs = 0;

        while (completedJobs < jobCount) {

            // Dispatch jobs while workers are available.
            while (!queue.empty()) {
                std::string dispatchError;

                judgebox::DispatchStatus status =
                    judgebox::dispatchNextJob(
                        queue,
                        pool,
                        dispatchError
                    );

                if (status == judgebox::DispatchStatus::DISPATCHED) {
                    std::cout << "Job dispatched.\n";
                    continue;
                }

                if (status ==
                    judgebox::DispatchStatus::NO_IDLE_WORKER) {
                    break;
                }

                if (status == judgebox::DispatchStatus::ERROR) {
                    throw std::runtime_error(dispatchError);
                }

                break;
            }

            EvaluationResult result;

            if (!pool.waitForResult(result)) {
                throw std::runtime_error(
                    "Worker pool stopped before all jobs completed."
                );
            }

            std::string completionError;

            if (!judgebox::completeJob(
                pool,
                result,
                completionError
            )) {
                throw std::runtime_error(completionError);
            }

            ++completedJobs;

            std::cout << "\n--------------------\n";
            std::cout << "Job ID: " << result.jobId << "\n";
            std::cout << "Verdict: "
                      << verdictName(result.verdict) << "\n";

            std::cout << "Execution time: "
                      << result.durationMs << " ms\n";

            if (!result.compileOutput.empty()) {
                std::cout << "\nCompiler diagnostics:\n"
                          << result.compileOutput << "\n";
            }

            if (!result.errorMessage.empty()) {
                std::cout << "\nError details:\n"
                          << result.errorMessage << "\n";
            }

            if (!result.runtimeOutput.empty()) {
                std::cout << "\nProgram output:\n"
                          << result.runtimeOutput << "\n";
            }

            std::cout << "Completed jobs: "
                      << completedJobs << "/"
                      << jobCount << "\n";
        }

        std::string shutdownError;
        pool.shutdown(shutdownError);

        std::cout << "\n--------------------\n";
        std::cout << "All submissions processed.\n";

    }
    catch (const std::exception& exception) {
        std::cerr << "\nJudgeBox error: "
                  << exception.what() << "\n";

        return 1;
    }

    return 0;
}
