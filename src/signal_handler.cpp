#include "signal_handler.hpp"

#include <signal.h>
#include <cerrno>
#include <cstring>

namespace judgebox {

    static volatile sig_atomic_t shutdownRequested = 0;

    static struct sigaction previousSigint {};
    static struct sigaction previousSigterm {};

    static bool installed = false;

    static void handleShutdownSignal(int)
    {
        shutdownRequested = 1;
    }

    bool installSignalHandlers(
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (installed)
            return true;

        struct sigaction action {};

        action.sa_handler = handleShutdownSignal;

        if (sigemptyset(&action.sa_mask) == -1) {
            errorMessage = std::strerror(errno);
            return false;
        }

        action.sa_flags = 0;

        if (sigaction(
                SIGINT,
                &action,
                &previousSigint) == -1) {

            errorMessage = std::strerror(errno);
            return false;
        }

        if (sigaction(
                SIGTERM,
                &action,
                &previousSigterm) == -1) {

            errorMessage = std::strerror(errno);

            sigaction(
                SIGINT,
                &previousSigint,
                nullptr
            );

            return false;
        }

        installed = true;

        return true;
    }

    bool isShutdownRequested()
    {
        return shutdownRequested != 0;
    }

    void resetShutdownRequest()
    {
        shutdownRequested = 0;
    }

    bool restoreSignalHandlers(
        std::string& errorMessage)
    {
        errorMessage.clear();

        if (!installed)
            return true;

        bool success = true;

        if (sigaction(
                SIGINT,
                &previousSigint,
                nullptr) == -1) {

            errorMessage = std::strerror(errno);
            success = false;
        }

        if (sigaction(
                SIGTERM,
                &previousSigterm,
                nullptr) == -1) {

            errorMessage += std::string(" ") +
                            std::strerror(errno);

            success = false;
        }

        if (success)
            installed = false;

        return success;
    }

}

