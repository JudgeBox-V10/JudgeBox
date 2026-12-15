#ifndef JUDGEBOX_PIPES_HPP
#define JUDGEBOX_PIPES_HPP

#include <string>

namespace judgebox {

    struct PipeSet {

        int stdinPipe[2] = {-1, -1};

        int stdoutPipe[2] = {-1, -1};

        int stderrPipe[2] = {-1, -1};
    };

    // Create all three pipes
    bool createPipes(
        PipeSet& pipes,
        std::string& errorMessage
    );

    // Redirect input and output inside the child
    bool redirectChildIO(
        PipeSet& pipes,
        std::string& errorMessage
    );

    // Close pipe ends not needed by the parent
    void closeUnusedParentEnds(
        PipeSet& pipes
    );

    // Close all remaining pipe descriptors
    void closePipes(
        PipeSet& pipes
    );

}

#endif
