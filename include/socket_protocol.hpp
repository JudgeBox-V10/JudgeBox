#pragma once
#include "types.hpp"
#include <array>
#include <cstddef>
#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace judgebox::socket_protocol {
inline constexpr unsigned VERSION = 1;
inline constexpr std::size_t DEFAULT_MAX_MESSAGE = 8 * 1024 * 1024;
inline constexpr std::size_t MAX_ID_LENGTH = 128;

enum class RequestType { Health, Submit, Status, Result };
struct Request {
    RequestType type = RequestType::Health;
    std::string requestId;
    std::optional<std::string> submissionId;
    std::string language;
    std::string sourceCode;
    std::string testInput;
    std::string expectedOutput;
    std::vector<TestCase> testCases;
    std::map<std::string, std::uint64_t> limits;
};
struct ProtocolError {
    std::string code;
    std::string message;
    std::optional<std::string> requestId;
    std::optional<std::string> submissionId;
};

// Framing uses payload bytes, not character count. On a framing error the
// stream is no longer synchronized; close it after sending an error if possible.
class FrameDecoder {
public:
    explicit FrameDecoder(std::size_t maxMessage = DEFAULT_MAX_MESSAGE);
    bool feed(std::string_view bytes, std::vector<std::string>& frames, ProtocolError& error);
    bool incomplete() const;
private:
    std::size_t maximum;
    std::array<unsigned char,4> header{};
    std::size_t headerSize = 0;
    std::size_t expected = 0;
    std::string payload;
    bool failed = false;
};
bool encodeFrame(std::string_view payload, std::string& frame, ProtocolError& error,
                 std::size_t maxMessage = DEFAULT_MAX_MESSAGE);

// Validate wire fields. Admission, uniqueness across connections, resource
// policy and daemon state are enforced by the TECH-26/27 coordinator.
bool decodeRequest(std::string_view json, Request& request, ProtocolError& error,
                   std::size_t maxMessage = DEFAULT_MAX_MESSAGE);
std::string encodeRequest(const Request& request);
std::string errorResponse(const ProtocolError& error);
std::string healthResponse(const Request& request, bool ready);
std::string submissionAck(const Request& request);
std::string statusResponse(const Request& request, JobStatus status);
std::string resultResponse(const Request& request, const EvaluationResult& result);
}
