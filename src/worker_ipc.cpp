
#include "worker_ipc.hpp"

#include <unistd.h>
#include <cerrno>
#include <cstring>
#include <cstdint>
#include <limits>

namespace judgebox {

namespace {

void appendUint32(std::string& data, std::uint32_t value) {
    for (int i = 3; i >= 0; --i) {
        data.push_back(static_cast<char>((value >> (i * 8)) & 0xFF));
    }
}

bool readUint32(const std::string& data, std::size_t& offset,
                std::uint32_t& value) {
    if (data.size() - offset < 4) return false;

    value = 0;
    for (int i = 0; i < 4; ++i) {
        value = (value << 8) |
            static_cast<unsigned char>(data[offset++]);
    }
    return true;
}

void appendString(std::string& data, const std::string& value) {
    appendUint32(data, static_cast<std::uint32_t>(value.size()));
    data += value;
}

bool readString(const std::string& data, std::size_t& offset,
                std::string& value) {
    std::uint32_t length = 0;

    if (!readUint32(data, offset, length)) return false;
    if (length > data.size() - offset) return false;

    value.assign(data, offset, length);
    offset += length;
    return true;
}

}

bool serializeJob(const Job& job, std::string& payload,
                  std::string& errorMessage) {
    payload.clear();

    appendString(payload, job.id);
    appendString(payload, job.sourcePath);
    appendString(payload, job.language);
    appendString(payload, job.input);

    appendUint32(payload, job.expectedOutput.has_value() ? 1 : 0);
    if (job.expectedOutput) {
        appendString(payload, *job.expectedOutput);
    }

    appendString(payload, job.workspacePath);

    errorMessage.clear();
    return true;
}

bool deserializeJob(const std::string& payload, Job& job,
                    std::string& errorMessage) {
    std::size_t offset = 0;
    std::uint32_t hasExpected = 0;

    if (!readString(payload, offset, job.id) ||
        !readString(payload, offset, job.sourcePath) ||
        !readString(payload, offset, job.language) ||
        !readString(payload, offset, job.input) ||
        !readUint32(payload, offset, hasExpected)) {
        errorMessage = "Invalid serialized job";
        return false;
    }

    if (hasExpected > 1) {
        errorMessage = "Invalid expected-output flag";
        return false;
    }

    if (hasExpected) {
        std::string expected;
        if (!readString(payload, offset, expected)) {
            errorMessage = "Invalid expected output";
            return false;
        }
        job.expectedOutput = expected;
    } else {
        job.expectedOutput.reset();
    }

    if (!readString(payload, offset, job.workspacePath) ||
        offset != payload.size()) {
        errorMessage = "Invalid job payload";
        return false;
    }

    errorMessage.clear();
    return true;
}

bool serializeResult(const EvaluationResult&,
                     std::string& payload,
                     std::string& errorMessage) {
    payload.clear();
    errorMessage = "Result serialization is not implemented yet";
    return false;
}

bool deserializeResult(const std::string&,
                       EvaluationResult&,
                       std::string& errorMessage) {
    errorMessage = "Result deserialization is not implemented yet";
    return false;
}

bool encodeMessage(const IPCMessage& message, IPCBuffer& buffer,
                   std::string& errorMessage) {
    if (message.payload.size() >
        std::numeric_limits<std::uint32_t>::max()) {
        errorMessage = "IPC payload too large";
        return false;
    }

    buffer.data.clear();
    buffer.offset = 0;

    buffer.data.push_back(static_cast<char>(message.type));
    appendUint32(buffer.data,
                 static_cast<std::uint32_t>(message.payload.size()));
    buffer.data += message.payload;

    errorMessage.clear();
    return true;
}

IPCStatus sendMessage(int fd, IPCBuffer& buffer,
                      std::string& errorMessage) {
    while (buffer.offset < buffer.data.size()) {
        ssize_t written = write(
            fd,
            buffer.data.data() + buffer.offset,
            buffer.data.size() - buffer.offset
        );

        if (written < 0) {
            if (errno == EINTR) continue;
            if (errno == EAGAIN || errno == EWOULDBLOCK)
                return IPCStatus::WOULD_BLOCK;

            errorMessage = std::strerror(errno);
            return IPCStatus::ERROR;
        }

        if (written == 0) return IPCStatus::CLOSED;

        buffer.offset += static_cast<std::size_t>(written);
    }

    errorMessage.clear();
    return IPCStatus::SUCCESS;
}

IPCStatus receiveMessage(int fd, IPCBuffer& buffer,
                         IPCMessage& message,
                         std::string& errorMessage) {
    char temp[4096];

    ssize_t received = read(fd, temp, sizeof(temp));

    if (received < 0) {
        if (errno == EINTR || errno == EAGAIN ||
            errno == EWOULDBLOCK) {
            return IPCStatus::WOULD_BLOCK;
        }

        errorMessage = std::strerror(errno);
        return IPCStatus::ERROR;
    }

    if (received == 0) return IPCStatus::CLOSED;

    buffer.data.append(temp, static_cast<std::size_t>(received));

    if (buffer.data.size() < 5)
        return IPCStatus::WOULD_BLOCK;

    std::size_t offset = 1;
    std::uint32_t length = 0;

    if (!readUint32(buffer.data, offset, length)) {
        return IPCStatus::ERROR;
    }

    if (buffer.data.size() < 5ULL + length)
        return IPCStatus::WOULD_BLOCK;

    unsigned char type =
        static_cast<unsigned char>(buffer.data[0]);

    if (type < 1 || type > 5) {
        errorMessage = "Invalid IPC message type";
        return IPCStatus::ERROR;
    }

    message.type = static_cast<MessageType>(type);
    message.payload.assign(buffer.data, 5, length);

    buffer.data.erase(0, 5ULL + length);
    errorMessage.clear();

    return IPCStatus::SUCCESS;
}

}

