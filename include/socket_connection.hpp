#pragma once
#include "socket_protocol.hpp"
#include <chrono>
#include <deque>
#include <unordered_set>

namespace judgebox {
struct SocketConnectionConfig {
    std::size_t maxClients=16;
    std::size_t maxMessage=socket_protocol::DEFAULT_MAX_MESSAGE;
    std::size_t maxOutputBytes=socket_protocol::DEFAULT_MAX_MESSAGE+4;
    std::size_t maxRequestsPerConnection=4096;
    std::chrono::milliseconds idleTimeout{60000};
    std::chrono::milliseconds messageTimeout{5000};
    std::chrono::milliseconds writeTimeout{5000};
};
class SocketConnection {
public:
    using Clock=std::chrono::steady_clock;
    SocketConnection(int fd,const SocketConnectionConfig& config);
    ~SocketConnection();
    SocketConnection(const SocketConnection&)=delete;
    SocketConnection& operator=(const SocketConnection&)=delete;
    int descriptor() const {return fd;}
    bool hasPending() const {return !incoming.empty();}
    short events() const;
    bool expired(Clock::time_point now) const;
    bool readReady();
    bool writeReady();
    bool queueResponse(std::string payload);
    bool nextRequest(socket_protocol::Request& request, socket_protocol::ProtocolError& error);
    bool finished() const;
private:
    int fd;
    SocketConnectionConfig config;
    socket_protocol::FrameDecoder decoder;
    std::deque<std::string> incoming,outgoing;
    std::unordered_set<std::string> requestIds;
    std::size_t outputBytes=0,offset=0;
    bool readingClosed=false;
    Clock::time_point activity=Clock::now();
    std::optional<Clock::time_point> partialSince,writeSince;
};
}
