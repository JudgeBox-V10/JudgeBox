#ifndef JUDGEBOX_EXECUTOR_HPP
#define JUDGEBOX_EXECUTOR_HPP

#include "types.hpp"

namespace judgebox {

    ExecutionResult execute(
        const Job& job,
        const CompilationResult& compilation,
        const JudgeConfig& config
    );

}

#endif
