#include "socket_connection.hpp"
#include <cerrno>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>
#include <algorithm>

namespace judgebox {
using namespace socket_protocol;
SocketConnection::SocketConnection(int d,const SocketConnectionConfig& c)
    :fd(d),config(c),decoder(c.maxMessage){}
SocketConnection::~SocketConnection(){if(fd>=0)::close(fd);}
short SocketConnection::events() const {
    // Process already received messages before reading more bytes.
    return (readingClosed||hasPending()?0:POLLIN)|(outgoing.empty()?0:POLLOUT);
}
bool SocketConnection::expired(Clock::time_point now) const {
    return now-activity>=config.idleTimeout ||
        (partialSince&&now-*partialSince>=config.messageTimeout) ||
        (writeSince&&now-*writeSince>=config.writeTimeout);
}
bool SocketConnection::readReady(){
    if(readingClosed||hasPending())return true;
    char bytes[16384];
    ssize_t n=::recv(fd,bytes,sizeof(bytes),MSG_DONTWAIT);
    if(n<0)return errno==EAGAIN||errno==EWOULDBLOCK||errno==EINTR;
    if(n==0){
        readingClosed=true;
        if(decoder.incomplete())
            return queueResponse(errorResponse({"INVALID_MESSAGE","Incomplete frame at EOF.",{}, {}}));
        return true;
    }
    activity=Clock::now();
    std::vector<std::string> frames;
    ProtocolError error;
    bool ok=decoder.feed(std::string_view(bytes,static_cast<std::size_t>(n)),frames,error);
    for(auto& frame:frames)incoming.push_back(std::move(frame));
    if(decoder.incomplete()){
        if(!partialSince||!frames.empty())partialSince=activity;
    }else partialSince.reset();
    if(!ok){
        // Stream synchronization is lost. Do not admit any buffered requests
        // preceding a bad header in the same read; close after bounded error.
        incoming.clear();readingClosed=true;partialSince.reset();
        return queueResponse(errorResponse(error));
    }
    return true;
}
bool SocketConnection::queueResponse(std::string payload){
    ProtocolError error;
    std::string frame;
    if(!encodeFrame(payload,frame,error,config.maxMessage))return false;
    if(frame.size()>config.maxOutputBytes-outputBytes)return false;
    if(outgoing.empty())writeSince=Clock::now();
    outputBytes+=frame.size();outgoing.push_back(std::move(frame));
    return true;
}
bool SocketConnection::writeReady(){
    if(outgoing.empty())return true;
    auto& frame=outgoing.front();
    auto count=std::min<std::size_t>(65536,frame.size()-offset);
    ssize_t n=::send(fd,frame.data()+offset,count,MSG_NOSIGNAL|MSG_DONTWAIT);
    if(n<0)return errno==EAGAIN||errno==EWOULDBLOCK||errno==EINTR;
    if(n==0)return false;
    activity=Clock::now();
    offset+=static_cast<std::size_t>(n);
    // Count the entire allocated frame until it is freed.
    if(offset==frame.size()){
        outputBytes-=frame.size();outgoing.pop_front();offset=0;
        if(outgoing.empty())writeSince.reset();else writeSince=activity;
    }
    return true;
}
bool SocketConnection::nextRequest(Request& request,ProtocolError& error){
    auto payload=std::move(incoming.front());incoming.pop_front();
    if(!decodeRequest(payload,request,error,config.maxMessage))return false;
    if(requestIds.count(request.requestId)){
        error={"INVALID_REQUEST","Duplicate request_id on this connection.",request.requestId,request.submissionId};
        return false;
    }
    if(requestIds.size()>=config.maxRequestsPerConnection){
        readingClosed=true;incoming.clear();
        error={"INVALID_REQUEST","Connection request limit reached; reconnect.",request.requestId,request.submissionId};
        return false;
    }
    requestIds.insert(request.requestId);return true;
}
bool SocketConnection::finished() const {return readingClosed&&incoming.empty()&&outgoing.empty();}
}
