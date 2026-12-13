#ifndef JUDGEBOX_WORKSPACE_HPP
#define JUDGEBOX_WORKSPACE_HPP

#include "types.hpp"

namespace judgebox {

    bool createWorkspace(
        Job& job,
        const JudgeConfig& config,
        std::string& errorMessage
    );

    bool prepareSourceFile(
        Job& job,
        std::string& errorMessage
    );

    bool removeWorkspace(
        const Job& job,
        const JudgeConfig& config,
        std::string& errorMessage
    );

}

#endif
