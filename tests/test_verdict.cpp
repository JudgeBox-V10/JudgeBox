#include "verdict.hpp"

#include <cassert>
#include <csignal>
#include <iostream>

using namespace judgebox;

int main() {

    Job job;
    job.id = "TEST-001";
    job.expectedOutput = "10\n";

    CompilationResult compilation;
    compilation.status = CompilationStatus::SUCCESS;

    ExecutionResult execution;
    execution.status = ExecutionStatus::SUCCESS;
    execution.exitCode = 0;
    execution.stdoutData = "10\n";

    // Accepted
    assert(generateVerdict(job, compilation, execution)
           == Verdict::AC);

    // Wrong answer
    execution.stdoutData = "20\n";

    assert(generateVerdict(job, compilation, execution)
           == Verdict::WA);

    execution.stdoutData = "10\n";

    // Compilation error
    compilation.status = CompilationStatus::COMPILE_ERROR;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::CE);

    // Compilation timeout
    compilation.status = CompilationStatus::TIMEOUT;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::CE);

    compilation.status = CompilationStatus::SUCCESS;

    // Time limit exceeded
    execution.wallTimeExceeded = true;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::TLE);

    execution.wallTimeExceeded = false;

    // Runtime error
    execution.exitCode = 7;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::RE);

    execution.exitCode = 0;

    // Signal termination
    execution.terminationSignal = SIGSEGV;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::RE);

    execution.terminationSignal.reset();

    // Truncated output
    execution.stdoutTruncated = true;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::RE);

    execution.stdoutTruncated = false;

    // Missing expected output
    job.expectedOutput.reset();

    assert(generateVerdict(job, compilation, execution)
           == Verdict::IE);

    // Empty output is valid
    job.expectedOutput = "";
    execution.stdoutData = "";

    assert(generateVerdict(job, compilation, execution)
           == Verdict::AC);

    // Internal error
    execution.status = ExecutionStatus::INTERNAL_ERROR;

    assert(generateVerdict(job, compilation, execution)
           == Verdict::IE);

    std::cout << "All verdict tests passed.\n";

    return 0;
}

