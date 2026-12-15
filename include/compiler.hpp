#ifndef JUDGEBOX_COMPILER_HPP
#define JUDGEBOX_COMPILER_HPP

#include "types.hpp"

namespace judgebox {

    CompilationResult compile(
        const Job& job,
        const JudgeConfig& config
    );

}

#endif
