#include "limits.hpp"

#include <iostream>
#include <cerrno>
#include <csignal>
#include <fcntl.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/wait.h>

using namespace std;
using namespace judgebox;

bool testValidation()
{
    ResourceLimits limits;
    string error;

    if (!validateLimits(limits, error))
        return false;

    limits.memoryBytes = 0;

    if (validateLimits(limits, error))
        return false;

    limits = ResourceLimits{};
    limits.maxOpenFiles = 2;

    if (validateLimits(limits, error))
        return false;

    limits = ResourceLimits{};
    limits.fileSizeBytes = 0;

    return !validateLimits(limits, error);
}

bool testMemory()
{
    ResourceLimits limits;
    limits.memoryBytes = 64ULL * 1024 * 1024;

    string error;

    if (!applyLimits(limits, error))
        return false;

    void* memory = mmap(
        nullptr,
        128ULL * 1024 * 1024,
        PROT_READ | PROT_WRITE,
        MAP_PRIVATE | MAP_ANONYMOUS,
        -1,
        0
    );

    if (memory == MAP_FAILED)
        return errno == ENOMEM;

    munmap(memory, 128ULL * 1024 * 1024);

    return false;
}

bool testDescriptors()
{
    ResourceLimits limits;
    limits.maxOpenFiles = 16;

    string error;

    if (!applyLimits(limits, error))
        return false;

    int descriptors[32];
    int count = 0;
    bool restricted = false;

    while (count < 32) {

        int fd = open("/dev/null", O_RDONLY);

        if (fd == -1) {
            restricted = errno == EMFILE;
            break;
        }

        descriptors[count++] = fd;
    }

    for (int i = 0; i < count; i++)
        close(descriptors[i]);

    return restricted;
}

bool testFileSize()
{
    char path[] = "/tmp/judgebox-test-XXXXXX";

    int fd = mkstemp(path);

    if (fd == -1)
        return false;

    // Automatically remove file after descriptor closes.
    if (unlink(path) == -1) {
        close(fd);
        return false;
    }

    ResourceLimits limits;
    limits.fileSizeBytes = 1024;

    string error;

    if (!applyLimits(limits, error)) {
        close(fd);
        return false;
    }

    if (signal(SIGXFSZ, SIG_IGN) == SIG_ERR) {
        close(fd);
        return false;
    }

    char data[1024] = {};

    ssize_t first = write(fd, data, sizeof(data));

    ssize_t second = write(fd, data, sizeof(data));

    int savedError = errno;

    close(fd);

    return first == 1024 &&
           second == -1 &&
           savedError == EFBIG;
}

bool runChildTest(bool (*test)())
{
    pid_t pid = fork();

    if (pid < 0)
        return false;

    if (pid == 0)
        _exit(test() ? 0 : 1);

    int status = 0;
    pid_t result;

    do {
        result = waitpid(pid, &status, 0);
    } while (result == -1 && errno == EINTR);

    return result == pid &&
           WIFEXITED(status) &&
           WEXITSTATUS(status) == 0;
}

int main()
{
    int failures = 0;

    auto report = [&](const char* name, bool passed) {

        cout << (passed ? "[PASS] " : "[FAIL] ")
             << name << endl;

        if (!passed)
            failures++;
    };

    report("Resource validation", testValidation());

    report("Memory limit", runChildTest(testMemory));

    report("Descriptor limit",
           runChildTest(testDescriptors));

    report("File size limit",
           runChildTest(testFileSize));

    cout << "\nFailed tests: " << failures << endl;

    return failures == 0 ? 0 : 1;
}
