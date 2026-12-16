#ifndef JUDGEBOX_CONFIG_HPP
#define JUDGEBOX_CONFIG_HPP

#include "types.hpp"
#include <iosfwd>

namespace judgebox {

    inline constexpr int MAX_WORKER_COUNT = 8;

    JudgeConfig getDefaultConfig();
    bool validateConfig(const JudgeConfig& config, std::string& errorMessage);

    // Read key=value overrides on top of the shared defaults. On failure
    // the caller's configuration remains unchanged.
    bool loadConfig(std::istream& input, JudgeConfig& config,
                    std::string& errorMessage);
    bool loadConfigFile(const std::string& path, JudgeConfig& config,
                        std::string& errorMessage);

}

#endif
