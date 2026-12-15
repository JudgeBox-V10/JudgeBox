#include <iostream>
#include <string>
#include <vector>
#include <deque>
#include <fstream>
#include <cstring>
#include <cstdlib>
#include <chrono>
#include <cerrno>
#include <unistd.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <sys/poll.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <signal.h>

using namespace std;

// ============================================================
// DATA STRUCTURES
// ============================================================

struct Job {
    string id;
    string source;
    string input;
    string expected;
};

struct Worker {
    pid_t pid = -1;
    int jobPipe[2] = {-1, -1};       // Parent writes to [1]
    int resultPipe[2] = {-1, -1};    // Parent reads from [0]
    bool busy = false;
    string currentJobId;
};

struct JobMessage {
    char id[64];
    char source[512];
    char input[2048];
    char expected[2048];
    int shutdown;
};

struct ResultMessage {
    char id[64];
    char verdict[32];
    char output[4096];
    char message[512];
};

struct SubmissionRecord {
    Job job;
    string status = "QUEUED";
    ResultMessage result{};
    bool hasResult = false;
};

// ============================================================
// HELPER FUNCTIONS
// ============================================================

bool writeAll(int fd, const void* data, size_t size) {
    const char* ptr = static_cast<const char*>(data);

    while (size > 0) {
        ssize_t written = write(fd, ptr, size);

        if (written < 0) {
            if (errno == EINTR) {
                continue;
            }
            return false;
        }

        if (written == 0) {
            return false;
        }

        ptr += written;
        size -= static_cast<size_t>(written);
    }

    return true;
}

bool readAll(int fd, void* data, size_t size) {
    char* ptr = static_cast<char*>(data);

    while (size > 0) {
        ssize_t received = read(fd, ptr, size);

        if (received < 0) {
            if (errno == EINTR) {
                continue;
            }
            return false;
        }

        if (received == 0) {
            return false;
        }

        ptr += received;
        size -= static_cast<size_t>(received);
    }

    return true;
}

bool copyString(char* destination, size_t capacity,
                const string& source) {
    if (capacity == 0 || source.size() >= capacity) {
        return false;
    }

    memcpy(destination, source.c_str(), source.size() + 1);
    return true;
}
string readBoundedFile(
    const string& path,
    size_t maxBytes,
    bool& truncated
) {
    ifstream file(path, ios::binary);

    truncated = false;

    if (!file.is_open()) {
        return "";
    }

    string data(maxBytes, '\0');

    file.read(
        data.data(),
        static_cast<streamsize>(maxBytes)
    );

    size_t bytesRead =
        static_cast<size_t>(file.gcount());

    data.resize(bytesRead);

    // Check whether more data exists.
    if (file.peek() != EOF) {
        truncated = true;
    }

    return data;
}

void trim(string& value) {
    const size_t first = value.find_first_not_of(" \t\r\n");

    if (first == string::npos) {
        value.clear();
        return;
    }

    const size_t last = value.find_last_not_of(" \t\r\n");
    value = value.substr(first, last - first + 1);
}

bool waitForProcess(
    pid_t pid,
    int& status,
    int timeoutSeconds
) {
    const auto deadline =
        chrono::steady_clock::now() +
        chrono::seconds(timeoutSeconds);

    while (chrono::steady_clock::now() < deadline) {

        pid_t result = waitpid(pid, &status, WNOHANG);

        if (result == pid) {
            return true;
        }

        if (result < 0) {
            if (errno == EINTR) {
                continue;
            }
            return false;
        }

        usleep(10000);
    }

    // Terminate the complete process group.
    kill(-pid, SIGTERM);

    usleep(200000);

    // Force termination if anything remains.
    kill(-pid, SIGKILL);

    while (waitpid(pid, &status, 0) < 0) {
        if (errno != EINTR) {
            break;
        }
    }

    return false;
}

    

void closeIfOpen(int& fd) {
    if (fd >= 0) {
        close(fd);
        fd = -1;
    }
}

// ============================================================
// WORKER PROCESS
// ============================================================

void workerLoop(int workerId, int readFd, int writeFd) {
    (void)workerId;

    while (true) {
        JobMessage job{};

        if (!readAll(readFd, &job, sizeof(job))) {
            break;
        }

        if (job.shutdown != 0) {
            break;
        }

        ResultMessage result{};
        copyString(result.id, sizeof(result.id), string(job.id));

        char directory[] = "/tmp/judgebox_worker_XXXXXX";

        if (mkdtemp(directory) == nullptr) {
            strcpy(result.verdict, "IE");
            strcpy(result.message, "Workspace creation failed.");

            if (!writeAll(writeFd, &result, sizeof(result))) {
                break;
            }
            continue;
        }

        const string executable = string(directory) + "/program";
        const string stdoutFile = string(directory) + "/output.txt";
        const string stderrFile = string(directory) + "/error.txt";
        const string inputFile = string(directory) + "/input.txt";

        {
            ofstream input(inputFile);

            if (!input) {
                strcpy(result.verdict, "IE");
                strcpy(result.message, "Cannot create input file.");

                unlink(inputFile.c_str());
                rmdir(directory);

                if (!writeAll(writeFd, &result, sizeof(result))) {
                    break;
                }
                continue;
            }

            input << job.input;
        }

        // ---------------- COMPILATION ----------------

        pid_t compiler = fork();

if (compiler == 0) {

    // ADD THIS LINE
    setpgid(0, 0);

    int errorFd = open(
        stderrFile.c_str(),
        O_WRONLY | O_CREAT | O_TRUNC,
        0600
    );

            if (errorFd >= 0) {
                dup2(errorFd, STDERR_FILENO);
                close(errorFd);
            }

            close(readFd);
            close(writeFd);

            execlp(
                "g++",
                "g++",
                "-std=c++17",
                job.source,
                "-o",
                executable.c_str(),
                static_cast<char*>(nullptr)
            );

            _exit(127);
        }

        int compileStatus = 0;
        if (compiler > 0) {
        setpgid(compiler, compiler);
       }

        if (compiler < 0) {
            strcpy(result.verdict, "IE");
            strcpy(result.message, "Could not start compiler process.");
        } else if (!waitForProcess(compiler, compileStatus, 20)) {
            strcpy(result.verdict, "CE");
            strcpy(result.message, "Compilation timed out.");
        } else if (!WIFEXITED(compileStatus) ||
         WEXITSTATUS(compileStatus) != 0) {

    strcpy(result.verdict, "CE");

    bool truncated = false;

    // Read compiler errors from error.txt.
    string diagnostics = readBoundedFile(
        stderrFile,
        400,
        truncated
    );

    string message = "Compilation failed.";

    if (!diagnostics.empty()) {
        message += "\nCompiler errors:\n";
        message += diagnostics;
    } else {
        message += "\nNo compiler diagnostics available.";
    }

    if (truncated) {
        message += "\n[Diagnostics truncated]";
    }

    // Keep message within ResultMessage capacity.
    if (message.size() >= sizeof(result.message)) {
        message.resize(sizeof(result.message) - 1);
    }

    copyString(
        result.message,
        sizeof(result.message),
        message
    );
}
        else {
            // ---------------- EXECUTION ----------------

           pid_t execution = fork();

          if (execution == 0) {

    
              setpgid(0, 0);

                 int inputFd = open(inputFile.c_str(), O_RDONLY);
                int outputFd = open(
                    stdoutFile.c_str(),
                    O_WRONLY | O_CREAT | O_TRUNC,
                    0600
                );
                int errorFd = open(
                    stderrFile.c_str(),
                    O_WRONLY | O_CREAT | O_APPEND,
                    0600
                );

                if (inputFd < 0 || outputFd < 0 || errorFd < 0) {
                    _exit(126);
                }

                if (dup2(inputFd, STDIN_FILENO) < 0 ||
                    dup2(outputFd, STDOUT_FILENO) < 0 ||
                    dup2(errorFd, STDERR_FILENO) < 0) {
                    _exit(126);
                }

                close(inputFd);
                close(outputFd);
                close(errorFd);
                close(readFd);
                close(writeFd);

                execl(
                    executable.c_str(),
                    executable.c_str(),
                    static_cast<char*>(nullptr)
                );

                _exit(127);
            }

            int executionStatus = 0;
            if (execution > 0) {
             setpgid(execution, execution);
            }
            if (execution < 0) {
                strcpy(result.verdict, "IE");
                strcpy(result.message, "Could not start execution process.");
            } else if (!waitForProcess(execution, executionStatus, 5)) {
                strcpy(result.verdict, "TLE");
                strcpy(result.message, "Time limit exceeded.");
            } else if (!WIFEXITED(executionStatus) ||
                       WEXITSTATUS(executionStatus) != 0) {
                strcpy(result.verdict, "RE");
                strcpy(result.message, "Runtime error.");
            } else {
                ifstream output(stdoutFile);

                string actual(
                    (istreambuf_iterator<char>(output)),
                    istreambuf_iterator<char>()
                );

                string expected(job.expected);

                if (!copyString(
                        result.output,
                        sizeof(result.output),
                        actual
                    )) {
                    strcpy(result.verdict, "IE");
                    strcpy(result.message, "Program output exceeded limit.");
                } else {
                    trim(actual);
                    trim(expected);

                    if (actual == expected) {
                        strcpy(result.verdict, "AC");
                        strcpy(result.message, "Accepted.");
                    } else {
                        strcpy(result.verdict, "WA");
                        strcpy(result.message, "Wrong answer.");
                    }
                }
            }
        }

        // ---------------- CLEANUP ----------------

        unlink(inputFile.c_str());
        unlink(stdoutFile.c_str());
        unlink(stderrFile.c_str());
        unlink(executable.c_str());
        rmdir(directory);

        // ---------------- SEND RESULT ----------------

        if (!writeAll(writeFd, &result, sizeof(result))) {
            break;
        }
    }

    close(readFd);
    close(writeFd);
    _exit(0);
}

// ============================================================
// WORKER POOL
// ============================================================

class WorkerPool {
private:
    vector<Worker> workers;
    vector<ResultMessage> completedResults;
    vector<string> failedJobs;

    bool createWorker(size_t index) {
        int jobPipe[2] = {-1, -1};
        int resultPipe[2] = {-1, -1};

        if (pipe(jobPipe) < 0) {
            cerr << "Could not create worker job pipe: "
                 << strerror(errno) << "\n";
            return false;
        }

        if (pipe(resultPipe) < 0) {
            cerr << "Could not create worker result pipe: "
                 << strerror(errno) << "\n";
            close(jobPipe[0]);
            close(jobPipe[1]);
            return false;
        }

        pid_t pid = fork();

        if (pid < 0) {
            cerr << "Could not fork worker: " << strerror(errno) << "\n";
            close(jobPipe[0]);
            close(jobPipe[1]);
            close(resultPipe[0]);
            close(resultPipe[1]);
            return false;
        }

        if (pid == 0) {

    // Create a separate process group for this worker.
    if (setpgid(0, 0) == -1) {
        perror("worker setpgid");
        _exit(1);
    }

    close(jobPipe[1]);
    close(resultPipe[0]);

            // Do not let this child retain other workers' pipe ends.
            for (const auto& existing : workers) {
                if (existing.jobPipe[0] >= 0) close(existing.jobPipe[0]);
                if (existing.jobPipe[1] >= 0) close(existing.jobPipe[1]);
                if (existing.resultPipe[0] >= 0) close(existing.resultPipe[0]);
                if (existing.resultPipe[1] >= 0) close(existing.resultPipe[1]);
            }

            workerLoop(
                static_cast<int>(index + 1),
                jobPipe[0],
                resultPipe[1]
            );
        }

            // Ensure the worker is in its own process group.
        if (setpgid(pid, pid) == -1 &&
            errno != EACCES &&
            errno != ESRCH) {
            cerr << "Could not set worker process group: "
                 << strerror(errno) << "\n";
            kill(pid, SIGKILL);
            int status = 0;
            while (waitpid(pid, &status, 0) == -1 && errno == EINTR) {}
            close(jobPipe[0]);
            close(jobPipe[1]);
            close(resultPipe[0]);
            close(resultPipe[1]);
            return false;
        }

        close(jobPipe[0]);
        close(resultPipe[1]);

        Worker worker;
        worker.pid = pid;
        worker.jobPipe[0] = -1;
        worker.jobPipe[1] = jobPipe[1];
        worker.resultPipe[0] = resultPipe[0];
        worker.resultPipe[1] = -1;

        if (index < workers.size()) {
            workers[index] = worker;
        } else {
            workers.push_back(worker);
        }

        return true;
    }

    void markFailed(const string& id) {
        if (id.empty()) {
            return;
        }

        for (const auto& existing : failedJobs) {
            if (existing == id) {
                return;
            }
        }

        failedJobs.push_back(id);
    }

public:
    bool start(int count) {
        if (count < 1 || count > 16) {
            cerr << "Worker count must be between 1 and 16.\n";
            return false;
        }

        if (!workers.empty()) {
            cerr << "Worker pool has already been started.\n";
            return false;
        }

        for (int i = 0; i < count; ++i) {
            if (!createWorker(workers.size())) {
                shutdown();
                return false;
            }
        }

        cout << workers.size() << " worker processes started.\n";
        return true;
    }

    bool dispatch(const Job& job) {
        for (auto& worker : workers) {
            if (worker.pid <= 0 ||
                worker.busy ||
                worker.jobPipe[1] < 0) {
                continue;
            }

            JobMessage message{};

            if (!copyString(message.id, sizeof(message.id), job.id) ||
                !copyString(message.source, sizeof(message.source), job.source) ||
                !copyString(message.input, sizeof(message.input), job.input) ||
                !copyString(message.expected, sizeof(message.expected), job.expected)) {
                cerr << "Submission data exceeds IPC limits.\n";
                return false;
            }

            message.shutdown = 0;

            if (!writeAll(worker.jobPipe[1], &message, sizeof(message))) {
                cerr << "Communication with worker "
                     << worker.pid << " failed.\n";
                return false;
            }

            worker.busy = true;
            worker.currentJobId = job.id;

            cout << "Job " << job.id
                 << " assigned to worker " << worker.pid << ".\n";
            return true;
        }

        return false;
    }

    void collectResults() {
        for (auto& worker : workers) {
            if (!worker.busy || worker.resultPipe[0] < 0) {
                continue;
            }

            pollfd descriptor{};
            descriptor.fd = worker.resultPipe[0];
            descriptor.events = POLLIN | POLLHUP | POLLERR;

            int ready;
            do {
                ready = poll(&descriptor, 1, 0);
            } while (ready < 0 && errno == EINTR);

            if (ready <= 0) {
                continue;
            }

            if ((descriptor.revents & (POLLIN | POLLHUP | POLLERR)) == 0) {
                continue;
            }

            ResultMessage result{};

            if (!readAll(worker.resultPipe[0], &result, sizeof(result))) {
                cerr << "Worker result communication failed.\n";
                markFailed(worker.currentJobId);
                worker.busy = false;
                worker.currentJobId.clear();
                continue;
            }

            completedResults.push_back(result);

            cout << "\n========== RESULT ==========\n";
            cout << "Submission: " << result.id << "\n";
            cout << "Worker PID: " << worker.pid << "\n";
            cout << "Verdict: " << result.verdict << "\n";
            cout << "Message: " << result.message << "\n";
            cout << "Output: " << result.output << "\n";
            cout << "============================\n";

            worker.busy = false;
            worker.currentJobId.clear();
        }
    }

    void checkWorkers() {
        for (size_t i = 0; i < workers.size(); ++i) {
            Worker& worker = workers[i];

            if (worker.pid <= 0) {
                continue;
            }

            int status = 0;
            pid_t result;

            do {
                result = waitpid(worker.pid, &status, WNOHANG);
            } while (result < 0 && errno == EINTR);

            if (result == 0) {
                continue;
            }

            if (result < 0 && errno != ECHILD) {
                cerr << "waitpid failed for worker "
                     << worker.pid << ": " << strerror(errno) << "\n";
                continue;
            }

            cout << "\nWorker " << (i + 1)
                 << " (PID: " << worker.pid
                 << ") has stopped.\n";

            if (worker.busy) {
                markFailed(worker.currentJobId);
                cout << "Submission " << worker.currentJobId
                     << " marked as FAILED.\n";
            }

            closeIfOpen(worker.jobPipe[1]);
            closeIfOpen(worker.resultPipe[0]);

            worker.pid = -1;
            worker.busy = false;
            worker.currentJobId.clear();

            if (createWorker(i)) {
                cout << "Replacement worker started. PID: "
                     << workers[i].pid << "\n";
            } else {
                cerr << "Could not restart worker " << (i + 1)
                     << ". It remains unavailable.\n";
            }
        }
    }

    void showWorkers() {
        collectResults();

        cout << "\n========== WORKER STATUS ==========\n";

        for (size_t i = 0; i < workers.size(); ++i) {
            const Worker& worker = workers[i];

            cout << "Worker " << (i + 1)
                 << " | PID: " << worker.pid
                 << " | Status: ";

            if (worker.pid <= 0) {
                cout << "STOPPED";
            } else if (worker.busy) {
                cout << "BUSY";
            } else {
                cout << "IDLE";
            }

            cout << "\n";
        }

        cout << "===================================\n";
    }

    void showResults() {
        collectResults();

        cout << "\n========== SUBMISSION RESULTS ==========\n";

        if (completedResults.empty()) {
            cout << "No completed submissions yet.\n";
            cout << "========================================\n";
            return;
        }

        for (const auto& result : completedResults) {
            cout << "\nSubmission ID: " << result.id << "\n";
            cout << "Verdict: " << result.verdict << "\n";
            cout << "Message: " << result.message << "\n";
            cout << "Output: " << result.output << "\n";
        }

        cout << "========================================\n";
    }

    const vector<ResultMessage>& getCompletedResults() const {
        return completedResults;
    }

    const vector<string>& getFailedJobs() const {
        return failedJobs;
    }

    bool hasIdleWorker() const {
        for (const auto& worker : workers) {
            if (worker.pid > 0 &&
                !worker.busy &&
                worker.jobPipe[1] >= 0) {
                return true;
            }
        }

        return false;
    }

    void shutdown() {
        if (workers.empty()) {
            return;
        }

        cout << "\nShutting down worker pool...\n";

        // Queue a shutdown message behind any currently executing job.
        for (auto& worker : workers) {
            if (worker.pid <= 0 || worker.jobPipe[1] < 0) {
                continue;
            }

            JobMessage message{};
            message.shutdown = 1;

            if (!writeAll(worker.jobPipe[1], &message, sizeof(message))) {
                cerr << "Could not notify worker "
                     << worker.pid << ".\n";
            }
        }

        // Give workers up to five seconds to finish their active job.
        for (int attempt = 0; attempt < 50; ++attempt) {
            collectResults();

            bool allStopped = true;

            for (auto& worker : workers) {
                if (worker.pid <= 0) {
                    continue;
                }

                int status = 0;
                pid_t result;

                do {
                    result = waitpid(worker.pid, &status, WNOHANG);
                } while (result < 0 && errno == EINTR);

                if (result == worker.pid ||
                    (result < 0 && errno == ECHILD)) {
                    worker.pid = -1;
                    worker.busy = false;
                    worker.currentJobId.clear();
                } else {
                    allStopped = false;
                }
            }

            if (allStopped) {
                break;
            }

            usleep(100000);
        }

        // Force-stop workers that exceeded the grace period.
        for (auto& worker : workers) {
            if (worker.pid <= 0) {
                continue;
            }

            kill(worker.pid, SIGTERM);

            int status = 0;
            while (waitpid(worker.pid, &status, 0) < 0 &&
                   errno == EINTR) {
            }

            worker.pid = -1;
        }

        for (auto& worker : workers) {
            closeIfOpen(worker.jobPipe[1]);
            closeIfOpen(worker.resultPipe[0]);
        }

        workers.clear();
        cout << "Worker pool stopped.\n";
    }

    ~WorkerPool() {
        if (!workers.empty()) {
            shutdown();
        }
    }
};

// ============================================================
// FIFO SUBMISSION QUEUE
// ============================================================

class SubmissionQueue {
private:
    deque<Job> jobs;
    size_t capacity;

public:
    explicit SubmissionQueue(size_t maxCapacity)
        : capacity(maxCapacity) {}

    bool enqueue(const Job& job) {
        if (jobs.size() >= capacity) {
            cout << "Queue is full. Submission rejected.\n";
            return false;
        }

        jobs.push_back(job);
        cout << "Submission " << job.id << " added to queue.\n";
        return true;
    }

    bool empty() const {
        return jobs.empty();
    }

    Job dequeue() {
        if (jobs.empty()) {
            return Job{};
        }

        Job job = jobs.front();
        jobs.pop_front();
        return job;
    }

    void show() const {
        cout << "\n========== SUBMISSION QUEUE ==========\n";
        cout << "Pending jobs: " << jobs.size() << "\n";

        for (const auto& job : jobs) {
            cout << "Submission ID: " << job.id << "\n";
        }

        cout << "======================================\n";
    }
};

// ============================================================
// JUDGEBOX CLI
// ============================================================

class JudgeBoxCLI {
private:
    WorkerPool pool;
    SubmissionQueue queue;
    vector<SubmissionRecord> submissions;
    int nextId = 1001;

    void updateSubmissionResults() {
        const auto& failed = pool.getFailedJobs();

        for (auto& submission : submissions) {
            for (const auto& failedId : failed) {
                if (submission.job.id == failedId) {
                    submission.status = "FAILED";
                    break;
                }
            }
        }

        const auto& results = pool.getCompletedResults();

        for (auto& submission : submissions) {
            for (const auto& result : results) {
                if (submission.job.id == result.id) {
                    submission.result = result;
                    submission.hasResult = true;
                    submission.status = "COMPLETED";
                    break;
                }
            }
        }
    }

public:
    JudgeBoxCLI() : queue(100) {}

    bool initialize(int workerCount) {
        return pool.start(workerCount);
    }

    void printHelp() const {
        cout << "\nJUDGEBOX COMMANDS\n";
        cout << "help      - Show commands\n";
        cout << "submit    - Submit a C++ source file\n";
        cout << "queue     - Show pending submissions\n";
        cout << "workers   - Show worker status\n";
        cout << "results   - Show completed results\n";
        cout << "status ID - Show submission status\n";
        cout << "result ID - Show one submission result\n";
        cout << "exit      - Shutdown JudgeBox\n\n";
    }

    void submit() {
        Job job;
        job.id = to_string(nextId);

        cout << "C++ source file path: ";
        if (!getline(cin, job.source)) {
            return;
        }

        trim(job.source);

        if (job.source.empty()) {
            cout << "Invalid source file path.\n";
            return;
        }

        ifstream sourceFile(job.source);

        if (!sourceFile) {
            cout << "Error: Source file does not exist or cannot be opened.\n";
            return;
        }

        cout << "Test input: ";
        if (!getline(cin, job.input)) {
            return;
        }

        cout << "Expected output: ";
        if (!getline(cin, job.expected)) {
            return;
        }

        // Check IPC field limits before accepting the submission.
        JobMessage check{};
        if (!copyString(check.id, sizeof(check.id), job.id) ||
            !copyString(check.source, sizeof(check.source), job.source) ||
            !copyString(check.input, sizeof(check.input), job.input) ||
            !copyString(check.expected, sizeof(check.expected), job.expected)) {
            cout << "Submission is too large for the current IPC limits.\n";
            return;
        }

        if (!queue.enqueue(job)) {
            return;
        }

        SubmissionRecord record;
        record.job = job;
        record.status = "QUEUED";
        submissions.push_back(record);

        cout << "Submission ID: " << job.id << "\n";
        ++nextId;
    }

    void showStatus(const string& id) {
        updateSubmissionResults();

        for (const auto& submission : submissions) {
            if (submission.job.id == id) {
                cout << "\nSubmission ID: " << id << "\n";
                cout << "Status: " << submission.status << "\n";
                return;
            }
        }

        cout << "Submission ID not found.\n";
    }

    void showResult(const string& id) {
        pool.collectResults();
        updateSubmissionResults();

        for (const auto& submission : submissions) {
            if (submission.job.id == id) {
                if (!submission.hasResult) {
                    cout << "Submission " << id
                         << " has no completed result yet.\n";
                    return;
                }

                cout << "\n========== SUBMISSION RESULT ==========\n";
                cout << "Submission ID: " << id << "\n";
                cout << "Status: " << submission.status << "\n";
                cout << "Verdict: " << submission.result.verdict << "\n";
                cout << "Message: " << submission.result.message << "\n";
                cout << "Output: " << submission.result.output << "\n";
                cout << "=======================================\n";
                return;
            }
        }

        cout << "Submission ID not found.\n";
    }

    void processQueue() {
        // Collect a completed result before checking whether its worker exited.
        pool.collectResults();
        pool.checkWorkers();
        updateSubmissionResults();

        while (!queue.empty() && pool.hasIdleWorker()) {
            Job job = queue.dequeue();

            if (!pool.dispatch(job)) {
                // A dispatch failure is recorded rather than silently losing
                // the submission or retrying an ambiguous partial IPC write.
                for (auto& submission : submissions) {
                    if (submission.job.id == job.id) {
                        submission.status = "FAILED";
                        break;
                    }
                }

                cout << "Submission " << job.id
                     << " could not be dispatched; marked FAILED.\n";
                break;
            }

            for (auto& submission : submissions) {
                if (submission.job.id == job.id) {
                    submission.status = "RUNNING";
                    break;
                }
            }
        }

        pool.collectResults();
        updateSubmissionResults();
    }

    void run() {
        printHelp();

        string command;

        while (true) {
            processQueue();

            cout << "\njudgebox> ";

            if (!getline(cin, command)) {
                break;
            }

            trim(command);

            if (command == "help") {
                printHelp();
            } else if (command == "submit") {
                submit();
            } else if (command == "queue") {
                processQueue();
                queue.show();
            } else if (command == "workers") {
                pool.showWorkers();
            } else if (command == "results") {
                pool.showResults();
                updateSubmissionResults();
            } else if (command.rfind("status ", 0) == 0) {
                showStatus(command.substr(7));
            } else if (command.rfind("result ", 0) == 0) {
                showResult(command.substr(7));
            } else if (command == "exit") {
                break;
            } else if (command.empty()) {
                continue;
            } else {
                cout << "Unknown command. Type help.\n";
            }
        }

        pool.shutdown();
    }
};

// ============================================================
// MAIN
// ============================================================

int main(int argc, char* argv[]) {
    // A dead worker pipe must not terminate the entire parent process.
    signal(SIGPIPE, SIG_IGN);

    int workerCount = 3;

    if (argc > 1) {
        char* end = nullptr;
        long parsed = strtol(argv[1], &end, 10);

        if (end == argv[1] || *end != '\0' ||
            parsed < 1 || parsed > 16) {
            cerr << "Usage: ./judgebox [worker_count: 1-16]\n";
            return 1;
        }

        workerCount = static_cast<int>(parsed);
    }

    cout << "================================\n";
    cout << "       JUDGEBOX OS CORE\n";
    cout << "================================\n";

    JudgeBoxCLI application;

    if (!application.initialize(workerCount)) {
        cerr << "JudgeBox initialization failed.\n";
        return 1;
    }

    application.run();
    return 0;
}
