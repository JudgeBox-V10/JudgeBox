#include "config.hpp"
#include "limits.hpp"
#include <charconv>
#include <chrono>
#include <fstream>
#include <limits>
#include <unordered_set>
#include <utility>

namespace judgebox {

JudgeConfig getDefaultConfig() {
    return JudgeConfig{}; // The existing shared type owns all defaults.
}

bool validateConfig(const JudgeConfig& config, std::string& error) {
    error.clear();
    auto reject = [&](const std::string& message) {
        error = message;
        return false;
    };
    if (config.workerCount < 1 || config.workerCount > MAX_WORKER_COUNT)
        return reject("workerCount must be between 1 and " +
                      std::to_string(MAX_WORKER_COUNT) + ".");
    if (config.maxQueueSize <= 0)
        return reject("maxQueueSize must be positive.");

    // Keep duration conversions and deadline arithmetic within clock range.
    const auto maxMs = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::duration::max() / 2).count();
    auto validTime = [maxMs](std::uint64_t value) {
        return value > 0 && value <= static_cast<std::uint64_t>(maxMs);
    };
    if (!validTime(config.compileTimeoutMs))
        return reject("compileTimeoutMs is zero or exceeds the clock range.");
    if (!validTime(config.watchdogIntervalMs))
        return reject("watchdogIntervalMs is zero or exceeds the clock range.");
    if (!validTime(config.defaultLimits.wallTimeMs))
        return reject("wallTimeMs is zero or exceeds the clock range.");
    if (config.watchdogIntervalMs > config.defaultLimits.wallTimeMs)
        return reject("watchdogIntervalMs must not exceed wallTimeMs.");

    if (!validateLimits(config.defaultLimits, error))
        return false;

    auto validSize = [](std::uint64_t value) {
        return value > 0 && value <= std::string{}.max_size();
    };
    if (!validSize(config.maxSourceBytes))
        return reject("Invalid maxSourceBytes.");
    if (!validSize(config.maxIpcMessageBytes))
        return reject("Invalid maxIpcMessageBytes.");
    auto validPayloadSize = [&](std::uint64_t value) {
        return validSize(value) && value <= config.maxIpcMessageBytes;
    };
    if (!validPayloadSize(config.maxInputBytes))
        return reject("Invalid maxInputBytes for the IPC message limit.");
    if (!validPayloadSize(config.maxExpectedOutputBytes))
        return reject("Invalid maxExpectedOutputBytes for the IPC message limit.");
    if (!validPayloadSize(config.maxCompilerOutputBytes))
        return reject("Invalid maxCompilerOutputBytes for the IPC message limit.");
    if (!validPayloadSize(config.defaultLimits.maxStdoutBytes))
        return reject("Invalid maxStdoutBytes for the IPC message limit.");
    if (!validPayloadSize(config.defaultLimits.maxStderrBytes))
        return reject("Invalid maxStderrBytes for the IPC message limit.");

    auto validPath = [](const std::string& value) {
        return !value.empty() && value.find('\0') == std::string::npos;
    };
    if (!validPath(config.compilerPath))
        return reject("compilerPath must be nonempty and contain no NUL.");
    if (!validPath(config.workspaceRoot))
        return reject("workspaceRoot must be nonempty and contain no NUL.");
    return true;
}

namespace {
std::string trim(const std::string& value) {
    const auto start = value.find_first_not_of(" \t\r\n");
    if (start == std::string::npos)
        return {};
    return value.substr(start, value.find_last_not_of(" \t\r\n") - start + 1);
}

template <class T>
bool parseNumber(const std::string& value, T& target) {
    if (value.empty() || value.front() < '0' || value.front() > '9')
        return false;
    T parsed{};
    auto result = std::from_chars(value.data(), value.data() + value.size(), parsed);
    if (result.ec != std::errc{} || result.ptr != value.data() + value.size())
        return false;
    target = parsed;
    return true;
}

bool setValue(JudgeConfig& config, const std::string& key,
              const std::string& value, std::string& error) {
    if (key == "compilerPath") { config.compilerPath = value; return true; }
    if (key == "workspaceRoot") { config.workspaceRoot = value; return true; }

    // Every numeric setting has exactly one mapping to the shared types.
    bool parsed = false;
    if (key == "workerCount") parsed = parseNumber(value, config.workerCount);
    else if (key == "maxQueueSize") parsed = parseNumber(value, config.maxQueueSize);
    else {
        std::uint64_t* field = nullptr;
        auto& limits = config.defaultLimits;
        if (key == "compileTimeoutMs") field = &config.compileTimeoutMs;
        else if (key == "watchdogIntervalMs") field = &config.watchdogIntervalMs;
        else if (key == "cpuSoftSeconds") field = &limits.cpuSoftSeconds;
        else if (key == "cpuHardSeconds") field = &limits.cpuHardSeconds;
        else if (key == "wallTimeMs") field = &limits.wallTimeMs;
        else if (key == "memoryBytes") field = &limits.memoryBytes;
        else if (key == "fileSizeBytes") field = &limits.fileSizeBytes;
        else if (key == "maxOpenFiles") field = &limits.maxOpenFiles;
        else if (key == "maxStdoutBytes") field = &limits.maxStdoutBytes;
        else if (key == "maxStderrBytes") field = &limits.maxStderrBytes;
        else if (key == "maxCompilerOutputBytes") field = &config.maxCompilerOutputBytes;
        else if (key == "maxSourceBytes") field = &config.maxSourceBytes;
        else if (key == "maxInputBytes") field = &config.maxInputBytes;
        else if (key == "maxExpectedOutputBytes") field = &config.maxExpectedOutputBytes;
        else if (key == "maxIpcMessageBytes") field = &config.maxIpcMessageBytes;
        if (!field) {
            error = "Unknown configuration key: " + key;
            return false;
        }
        parsed = parseNumber(value, *field);
    }
    if (!parsed)
        error = "Invalid or overflowing numeric value for " + key + ": " + value;
    return parsed;
}
}

bool loadConfig(std::istream& input, JudgeConfig& config, std::string& error) {
    error.clear();
    JudgeConfig candidate = getDefaultConfig();
    std::unordered_set<std::string> seen;
    std::string line;
    std::size_t number = 0;
    while (std::getline(input, line)) {
        ++number;
        line = trim(line);
        if (line.empty() || line.front() == '#')
            continue;
        const auto eq = line.find('=');
        const auto prefix = "Configuration line " + std::to_string(number) + ": ";
        if (eq == std::string::npos) {
            error = prefix + "expected key=value.";
            return false;
        }
        auto key = trim(line.substr(0, eq));
        auto value = trim(line.substr(eq + 1));
        if (key.empty() || value.empty()) {
            error = prefix + "key and value must not be empty.";
            return false;
        }
        if (!seen.insert(key).second) {
            error = prefix + "duplicate key: " + key;
            return false;
        }
        if (!setValue(candidate, key, value, error)) {
            error = prefix + error;
            return false;
        }
    }
    if (input.bad() || !input.eof()) {
        error = "Unable to read configuration.";
        return false;
    }
    if (!validateConfig(candidate, error))
        return false;
    config = std::move(candidate);
    return true;
}

bool loadConfigFile(const std::string& path, JudgeConfig& config, std::string& error) {
    if (path.empty() || path.find('\0') != std::string::npos) {
        error = "Invalid configuration file path.";
        return false;
    }
    std::ifstream input(path);
    if (!input) {
        error = "Unable to open configuration file: " + path;
        return false;
    }
    return loadConfig(input, config, error);
}

} // namespace judgebox
