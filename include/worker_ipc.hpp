#ifndef JUDGEBOX_WORKER_IPC_HPP
#define JUDGEBOX_WORKER_IPC_HPP

#include "types.hpp"
#include <cstddef>

namespace judgebox {

    enum class MessageType : std::uint8_t {
        JOB = 1,
        RESULT = 2,
        STATUS = 3,
        ERROR = 4,
        SHUTDOWN = 5
    };

    struct IPCMessage {
        MessageType type = MessageType::ERROR;
        std::string payload;
    };

    enum class IPCStatus {
        SUCCESS,
        WOULD_BLOCK,
        CLOSED,
        ERROR
    };

    struct IPCBuffer {
        std::string data;
        std::size_t offset = 0;
    };

    // Convert a job into transferable data
    bool serializeJob(
        const Job& job,
        std::string& payload,
        std::string& errorMessage
    );

    // Reconstruct a job
    bool deserializeJob(
        const std::string& payload,
        Job& job,
        std::string& errorMessage
    );

    // Convert an evaluation result into data
    bool serializeResult(
        const EvaluationResult& result,
        std::string& payload,
        std::string& errorMessage
    );

    // Reconstruct an evaluation result
    bool deserializeResult(
        const std::string& payload,
        EvaluationResult& result,
        std::string& errorMessage
    );

    // Prepare a framed message for transmission
    bool encodeMessage(
        const IPCMessage& message,
        IPCBuffer& buffer,
        std::string& errorMessage
    );

    // Write pending message bytes
    IPCStatus sendMessage(
        int fd,
        IPCBuffer& buffer,
        std::string& errorMessage
    );

    // Read and reconstruct one complete message
    IPCStatus receiveMessage(
        int fd,
        IPCBuffer& buffer,
        IPCMessage& message,
        std::string& errorMessage
    );

}

#endif
