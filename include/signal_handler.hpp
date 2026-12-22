#ifndef JUDGEBOX_SIGNAL_HANDLER_HPP
#define JUDGEBOX_SIGNAL_HANDLER_HPP

#include <string>

namespace judgebox {

    bool installSignalHandlers(
        std::string& errorMessage
    );

    bool isShutdownRequested();

    void resetShutdownRequest();

    bool restoreSignalHandlers(
        std::string& errorMessage
    );

}

#endif

