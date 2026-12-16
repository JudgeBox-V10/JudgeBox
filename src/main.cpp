#include "cli.hpp"
#include "config.hpp"
#include <iostream>
#include <exception>
#include <unistd.h>

int main(int argc, char** argv) {
    using namespace judgebox;
    JudgeConfig config = getDefaultConfig();
    std::string error;
    bool configProvided = false;
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--help") {
            std::cout << "Usage: judgebox [--config <file>]\n";
            printHelp();
            return 0;
        }
        if (arg == "--config" && !configProvided && i + 1 < argc) {
            configProvided = true;
            if (!loadConfigFile(argv[++i], config, error)) {
                printError(error);
                return 1;
            }
        } else {
            printError("Invalid startup option: " + arg + ". Use --help.");
            return 2;
        }
    }
    if (!validateConfig(config, error)) {
        printError(error);
        return 1;
    }
    try {
        return runDaemonCli(STDIN_FILENO, config, std::cout, std::cerr);
    } catch (const std::exception& ex) {
        printError(ex.what());
        return 1;
    }
}
