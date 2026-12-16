#ifndef JUDGEBOX_EXECUTOR_HPP
#define JUDGEBOX_EXECUTOR_HPP

#include "types.hpp"
#include <vector>

namespace judgebox {

    ExecutionResult execute(
        const Job& job,
        const CompilationResult& compilation,
        const JudgeConfig& config
    );

    // Optional arguments for controlled callers; Job keeps the shared TECH-01 schema.
    ExecutionResult execute(const Job& job, const CompilationResult& compilation,
                            const JudgeConfig& config, const std::vector<std::string>& arguments);

}

#endif
