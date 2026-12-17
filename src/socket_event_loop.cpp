#include "socket_event_loop.hpp"
#include <algorithm>
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <poll.h>
#include <stdexcept>
#include <unistd.h>

namespace judgebox {
using namespace socket_protocol;
SocketEventLoop::SocketEventLoop(SocketConnectionConfig c):config(c){
    if(!c.maxClients||c.maxClients>128||!c.maxMessage||c.maxMessage>DEFAULT_MAX_MESSAGE||
       c.maxOutputBytes<c.maxMessage+4||c.maxOutputBytes>2*DEFAULT_MAX_MESSAGE+8||
       !c.maxRequestsPerConnection||c.maxRequestsPerConnection>65536||
       c.idleTimeout.count()<=0||c.messageTimeout.count()<=0||c.writeTimeout.count()<=0)
        throw std::invalid_argument("Invalid socket connection limits.");
}
SocketEventLoop::~SocketEventLoop(){std::string ignored;stop(ignored);}
bool SocketEventLoop::start(const SocketServerConfig& s,std::string& e){return server.start(s,e);}
bool SocketEventLoop::adoptClient(int fd){
    if(fd<0||clients.count(fd))return false;
    auto owned=std::make_unique<SocketConnection>(fd,config);
    if(clients.size()>=config.maxClients)return false;
    int flags=::fcntl(fd,F_GETFL),descriptorFlags=::fcntl(fd,F_GETFD);
    if(flags<0||descriptorFlags<0||::fcntl(fd,F_SETFL,flags|O_NONBLOCK)<0||
       ::fcntl(fd,F_SETFD,descriptorFlags|FD_CLOEXEC)<0)return false;
    clients.emplace(fd,std::move(owned));return true;
}
bool SocketEventLoop::service(const Handler& handler,int waitMs,std::string& error){
    error.clear();
    std::vector<pollfd> pollfds;
    if(server.descriptor()>=0)pollfds.push_back({server.descriptor(),POLLIN,0});
    auto now=SocketConnection::Clock::now();
    for(auto it=clients.begin();it!=clients.end();){
        if(it->second->expired(now))it=clients.erase(it);
        else{
            pollfds.push_back({it->first,it->second->events(),0});
            if(it->second->hasPending())waitMs=0;
            ++it;
        }
    }
    // A worker service iteration follows every bounded socket tick.
    int rc=::poll(pollfds.data(),pollfds.size(),std::clamp(waitMs,0,10));
    if(rc<0){
        if(errno==EINTR)return true;
        error=std::string("Socket poll: ")+std::strerror(errno);return false;
    }
    for(const auto& p:pollfds){
        if(p.fd==server.descriptor()){
            if(p.revents&(POLLERR|POLLHUP|POLLNVAL)){error="Listener became unavailable.";return false;}
            if(p.revents&POLLIN){
                for(int i=0;i<8;++i){
                    int fd;
                    auto status=server.acceptClient(fd,error);
                    if(status==SocketAcceptStatus::WouldBlock)break;
                    if(status==SocketAcceptStatus::Error)return false;
                    adoptClient(fd);
                }
            }
            continue;
        }
        auto it=clients.find(p.fd);if(it==clients.end())continue;
        auto& c=*it->second;
        bool ok=!(p.revents&(POLLERR|POLLNVAL));
        if(ok&&(p.revents&(POLLIN|POLLHUP)))ok=c.readReady();
        if(ok&&(p.revents&POLLOUT))ok=c.writeReady();
        for(int i=0;ok&&i<8&&c.hasPending();++i){
            Request request;ProtocolError e;
            std::string response;
            if(!c.nextRequest(request,e))response=errorResponse(e);
            else{
                try{response=handler(request);}
                catch(const std::exception&){response=errorResponse({"INTERNAL_ERROR","Request processing failed.",request.requestId,request.submissionId});}
            }
            if(response.size()>config.maxMessage)
                response=errorResponse({"MESSAGE_TOO_LARGE","Response exceeds the configured frame limit.",request.requestId,request.submissionId});
            ok=c.queueResponse(std::move(response));
        }
        if(!ok||c.finished()||c.expired(SocketConnection::Clock::now()))clients.erase(it);
    }
    return true;
}
bool SocketEventLoop::stop(std::string& error){clients.clear();return server.stop(error);}
}
