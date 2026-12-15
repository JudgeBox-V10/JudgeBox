#ifndef JUDGEBOX_VERDICT_HPP
#define JUDGEBOX_VERDICT_HPP

#include "types.hpp"

namespace judgebox {

    Verdict generateVerdict(
        const Job& job,
        const CompilationResult& compilation,
        const ExecutionResult& execution
    );

}

#endif
