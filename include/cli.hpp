#ifndef JUDGEBOX_CLI_HPP
#define JUDGEBOX_CLI_HPP

#include "types.hpp"

namespace judgebox {

    enum class CommandType {
        SUBMIT,
        STATUS,
        RESULT,
        QUEUE,
        WORKERS,
        CONFIG,
        HELP,
        EXIT,
        INVALID
    };

    struct CLICommand {

        CommandType type =
            CommandType::INVALID;

        std::string arguments;
    };

    CLICommand parseCommand(
        const std::string& input
    );

    void printWelcome();

    void printHelp();

    void printResult(
        const EvaluationResult& result
    );

    void printError(
        const std::string& message
    );

}

#endif
