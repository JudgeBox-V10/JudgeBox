#pragma once

#include "types.hpp"

namespace judgebox {

    Verdict generateVerdict(
        const Job& job,
        const CompilationResult& compilation,
        const ExecutionResult& execution
    );

}
