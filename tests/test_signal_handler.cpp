#include "signal_handler.hpp"

#include <iostream>
#include <signal.h>

using namespace std;
using namespace judgebox;

int main()
{
    string error;
    int failures = 0;

    auto report = [&](const char* name, bool passed) {

        cout << (passed ? "[PASS] " : "[FAIL] ")
             << name << endl;

        if (!passed)
            failures++;
    };

    resetShutdownRequest();

    if (!installSignalHandlers(error)) {
        cerr << error << endl;
        return 1;
    }

    report(
        "Signal handlers installed",
        true
    );

    report(
        "Initial shutdown flag is false",
        !isShutdownRequested()
    );

    report(
        "SIGINT requests shutdown",
        raise(SIGINT) == 0 &&
        isShutdownRequested()
    );

    resetShutdownRequest();

    report(
        "Shutdown flag reset",
        !isShutdownRequested()
    );

    report(
        "SIGTERM requests shutdown",
        raise(SIGTERM) == 0 &&
        isShutdownRequested()
    );

    report(
        "Repeated signal safe",
        raise(SIGTERM) == 0 &&
        isShutdownRequested()
    );

    report(
        "Original handlers restored",
        restoreSignalHandlers(error)
    );

    cout << "\nFailed tests: "
         << failures << endl;

    return failures == 0 ? 0 : 1;
}


