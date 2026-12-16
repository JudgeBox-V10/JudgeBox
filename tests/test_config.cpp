#include "config.hpp"
#include "job.hpp"
#include "limits.hpp"
#include <cstdlib>
#include <iostream>
#include <limits>
#include <sstream>

using namespace judgebox;

static void require(bool condition, const char* name) {
    if (!condition) {
        std::cerr << "FAIL: " << name << '\n';
        std::exit(EXIT_FAILURE);
    }
}

int main() {
    std::string error;
    JudgeConfig config = getDefaultConfig();
    require(validateConfig(config, error), "valid default config");
    require(config.workerCount == 3 && config.maxQueueSize == 100 &&
            config.compileTimeoutMs == 15000 &&
            config.defaultLimits.cpuSoftSeconds == 2 &&
            config.defaultLimits.cpuHardSeconds == 3 &&
            config.defaultLimits.wallTimeMs == 5000 &&
            config.defaultLimits.memoryBytes == 128ULL * 1024 * 1024 &&
            config.defaultLimits.fileSizeBytes == 5ULL * 1024 * 1024 &&
            config.defaultLimits.maxOpenFiles == 64 &&
            config.defaultLimits.maxStdoutBytes == 1024ULL * 1024 &&
            config.defaultLimits.maxStderrBytes == 64ULL * 1024 &&
            config.maxCompilerOutputBytes == 64ULL * 1024,
            "documented defaults");
    std::istringstream empty("");
    require(loadConfig(empty, config, error), "empty overrides load defaults");
    std::cout << "PASS: shared default configuration\n";

    std::istringstream custom(
        "# Override configuration\n"
        " workerCount = 4\nmaxQueueSize=30\ncompileTimeoutMs=20000\n"
        "watchdogIntervalMs=15\ncpuSoftSeconds=3\ncpuHardSeconds=5\n"
        "wallTimeMs=8000\nmemoryBytes=268435456\nfileSizeBytes=2097152\n"
        "maxOpenFiles=32\nmaxStdoutBytes=524288\nmaxStderrBytes=32768\n"
        "maxCompilerOutputBytes=32768\nmaxSourceBytes=500000\n"
        "maxInputBytes=10000\nmaxExpectedOutputBytes=20000\n"
        "maxIpcMessageBytes=4194304\ncompilerPath=/usr/bin/g++\n"
        "workspaceRoot=custom workspace\n");
    require(loadConfig(custom, config, error), "valid overrides");
    require(config.workerCount == 4 && config.maxQueueSize == 30 &&
            config.compileTimeoutMs == 20000 && config.watchdogIntervalMs == 15 &&
            config.defaultLimits.cpuSoftSeconds == 3 &&
            config.defaultLimits.cpuHardSeconds == 5 &&
            config.defaultLimits.wallTimeMs == 8000 &&
            config.defaultLimits.memoryBytes == 268435456 &&
            config.defaultLimits.fileSizeBytes == 2097152 &&
            config.defaultLimits.maxOpenFiles == 32 &&
            config.defaultLimits.maxStdoutBytes == 524288 &&
            config.defaultLimits.maxStderrBytes == 32768 &&
            config.maxCompilerOutputBytes == 32768 &&
            config.maxSourceBytes == 500000 && config.maxInputBytes == 10000 &&
            config.maxExpectedOutputBytes == 20000 && config.maxIpcMessageBytes == 4194304 &&
            config.compilerPath == "/usr/bin/g++" && config.workspaceRoot == "custom workspace",
            "all overrides applied");
    const auto job = makeDefaultJob(config);
    require(job.limits.memoryBytes == config.defaultLimits.memoryBytes &&
            job.limits.cpuHardSeconds == config.defaultLimits.cpuHardSeconds &&
            validateLimits(job.limits, error), "configured job defaults");
    std::cout << "PASS: custom configuration and resource defaults\n";

    auto reject = [&](const std::string& setting, const char* label) {
        std::istringstream input(setting);
        require(!loadConfig(input, config, error) && !error.empty(), label);
        require(config.workerCount == 4 && config.defaultLimits.memoryBytes == 268435456,
                "failed parse does not overwrite configuration");
        std::cout << "PASS: " << label << '\n';
    };
    reject("workerCount=0", "zero workers rejected");
    reject("workerCount=9", "excess workers rejected");
    reject("workerCount=abc", "nonnumeric worker count rejected");
    reject("workerCount=2147483648", "integer overflow rejected");
    reject("maxQueueSize=0", "zero queue capacity rejected");
    reject("memoryBytes=-1", "negative memory rejected");
    reject("memoryBytes=18446744073709551616", "unsigned overflow rejected");
    reject("memoryBytes=0", "zero memory rejected");
    reject("cpuSoftSeconds=4\ncpuHardSeconds=3", "inconsistent CPU limits rejected");
    reject("compileTimeoutMs=0", "zero compile timeout rejected");
    reject("compileTimeoutMs=18446744073709551615", "clock conversion overflow rejected");
    reject("wallTimeMs=0", "zero wall-time rejected");
    reject("watchdogIntervalMs=5001", "inconsistent watchdog interval rejected");
    reject("fileSizeBytes=0", "zero file size rejected");
    reject("maxOpenFiles=2", "invalid descriptor limit rejected");
    reject("maxStdoutBytes=0", "zero stdout limit rejected");
    reject("maxStderrBytes=0", "zero stderr limit rejected");
    reject("maxCompilerOutputBytes=0", "zero compiler output limit rejected");
    reject("maxInputBytes=0", "invalid input limit rejected");
    reject("maxIpcMessageBytes=0", "zero IPC limit rejected");
    reject("maxIpcMessageBytes=65536", "IPC budget smaller than input rejected");
    reject("workerCount=4x", "trailing numeric characters rejected");
    reject("workerCount 4", "invalid format rejected");
    reject("unknown=1", "unknown configuration key rejected");
    reject("workerCount=3\nworkerCount=4", "duplicate key rejected");
    reject("compilerPath=", "empty compiler path rejected");

    JudgeConfig direct = getDefaultConfig();
    direct.workerCount = -1;
    require(!validateConfig(direct, error), "invalid direct configuration");
    direct = getDefaultConfig();
    direct.maxQueueSize = -1;
    require(!validateConfig(direct, error), "invalid direct queue capacity");
    require(!loadConfigFile("/dev/null/no-config", config, error) && !error.empty(),
            "missing file error");
    require(loadConfigFile("config/judgebox.conf", config, error) &&
            config.workerCount == 3, "load example config");
    std::cout << "PASS: direct validation and configuration file loading\n";
    std::cout << "All configuration tests passed.\n";
}
