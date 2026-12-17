#pragma once
#include "daemon.hpp"
#include "socket_event_loop.hpp"
#include <deque>
#include <unordered_map>
#include <unordered_set>

namespace judgebox {
struct SocketJobPolicy {
    std::size_t maxSessionSubmissions=10000;
    std::size_t maxRetainedResults=64;
    std::size_t maxActiveJobs=128;
};
class SocketHandler {
public:
    SocketHandler(JudgeDaemon& daemon,const JudgeConfig& config,SocketJobPolicy policy={});
    ~SocketHandler();
    bool start(std::string& error);
    std::string handle(const socket_protocol::Request& request);
    void collect();
    bool stop(std::string& error);
private:
    struct Record {std::string jobId;bool expired=false;};
    JudgeDaemon& daemon;
    JudgeConfig config;
    SocketJobPolicy policy;
    std::string stage;
    int stageFd=-1;
    std::unordered_map<std::string,Record> submissions;
    std::unordered_map<std::string,std::string> active; // backend ID -> filename
    std::deque<std::string> completed;
    std::unordered_set<std::string> files;
    bool removeSource(const std::string& name);
};
class SocketDaemon {
public:
    explicit SocketDaemon(const JudgeConfig& config,SocketConnectionConfig connections={},SocketJobPolicy policy={});
    ~SocketDaemon();
    // Null listener permits an injected connected descriptor for integration tests.
    bool start(const std::optional<SocketServerConfig>& server,std::string& error);
    bool adoptClient(int fd){return sockets.adoptClient(fd);}
    bool step(std::string& error);
    bool stopping() const{return core.shutdownRequested();}
    bool shutdown(std::string& error);
private:
    JudgeDaemon core;
    SocketHandler handler;
    SocketEventLoop sockets;
    bool started=false,coreStarted=false;
};
int runSocketDaemon(const JudgeConfig& config,const SocketServerConfig& server);
}
