#pragma once
#include "socket_connection.hpp"
#include "socket_server.hpp"
#include <functional>
#include <map>
#include <memory>

namespace judgebox {
// Single-thread owner. The handler must be bounded and must never wait for jobs.
class SocketEventLoop {
public:
    using Handler=std::function<std::string(const socket_protocol::Request&)>;
    explicit SocketEventLoop(SocketConnectionConfig config={});
    ~SocketEventLoop();
    bool start(const SocketServerConfig& server,std::string& error);
    // Transfer ownership even on rejection (also useful for socketpair tests).
    bool adoptClient(int fd);
    bool service(const Handler& handler,int waitMs,std::string& error);
    bool stop(std::string& error);
    std::size_t clientCount() const {return clients.size();}
private:
    SocketConnectionConfig config;
    SocketServer server;
    std::map<int,std::unique_ptr<SocketConnection>> clients;
};
}
