#include "verdict.hpp"

namespace judgebox {

Verdict generateVerdict(
    const Job& job,
    const CompilationResult& compilation,
    const ExecutionResult& execution
) {
    (void)job;

    if (compilation.status == CompilationStatus::COMPILE_ERROR)
        return Verdict::CE;

    if (compilation.status != CompilationStatus::SUCCESS)
        return Verdict::IE;

    if (execution.status == ExecutionStatus::TIME_LIMIT_EXCEEDED)
        return Verdict::TLE;

    if (execution.status == ExecutionStatus::RUNTIME_ERROR)
        return Verdict::RE;

    if (execution.status != ExecutionStatus::SUCCESS)
        return Verdict::IE;

    return Verdict::AC;
}

} // namespace judgebox