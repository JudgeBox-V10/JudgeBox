#pragma once
#include <string>
#include <sys/types.h>

namespace judgebox {
struct SocketServerConfig {
    std::string path;
    mode_t permissions = 0600;
    int backlog = 32;
};
enum class SocketAcceptStatus { Accepted, WouldBlock, Error };

// Single-owner Linux listener. Accepted descriptors are transferred to the
// caller; the connection manager (TECH-26) owns and closes them.
class SocketServer {
public:
    SocketServer() = default;
    ~SocketServer();
    SocketServer(const SocketServer&) = delete;
    SocketServer& operator=(const SocketServer&) = delete;
    bool start(const SocketServerConfig& config,std::string& error);
    SocketAcceptStatus acceptClient(int& client,std::string& error);
    bool stop(std::string& error);
    int descriptor() const {return listener;}
private:
    int listener=-1, lock=-1;
    std::string path;
    dev_t device=0;
    ino_t inode=0;
    bool ownsPath=false;
};
}
