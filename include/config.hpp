#ifndef JUDGEBOX_CONFIG_HPP
#define JUDGEBOX_CONFIG_HPP

#include "types.hpp"

namespace judgebox {

    JudgeConfig getDefaultConfig();

    bool validateConfig(
        const JudgeConfig& config,
        std::string& errorMessage
    );

}

#endif
