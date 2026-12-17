#include "socket_server.hpp"
#include "socket_protocol.hpp"
#include <cstdlib>
#include <cerrno>
#include <stdexcept>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <fcntl.h>
#include <poll.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

namespace fs=std::filesystem;
using namespace judgebox;
using namespace judgebox::socket_protocol;
void require(bool ok,const char* message){
    if(!ok)throw std::runtime_error(message);
}
struct Temp{
    std::string root="/tmp/judgebox-socket-XXXXXX";
    Temp(){require(::mkdtemp(root.data())!=nullptr,"temporary directory");}
    ~Temp(){std::error_code ec;fs::remove_all(root,ec);}
};
sockaddr_un address(const std::string& path){
    sockaddr_un a{};a.sun_family=AF_UNIX;std::memcpy(a.sun_path,path.c_str(),path.size()+1);return a;
}
int rawSocket(const std::string& path,bool listenSocket){
    int fd=::socket(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0);
    if(fd<0)throw std::runtime_error(std::string("raw socket: ")+std::strerror(errno));
    auto a=address(path);
    require(::bind(fd,reinterpret_cast<sockaddr*>(&a),sizeof(a))==0,"raw bind");
    if(listenSocket)require(::listen(fd,5)==0,"raw listen");
    return fd;
}
std::string readFrame(int fd){
    FrameDecoder decoder;
    ProtocolError error;
    std::vector<std::string> frames;
    while(frames.empty()){
        pollfd p{fd,POLLIN,0};require(::poll(&p,1,2000)>0,"socket response timeout");
        char buffer[256];auto count=::read(fd,buffer,sizeof(buffer));
        require(count>0&&decoder.feed(std::string_view(buffer,count),frames,error),"read frame");
    }
    return frames.front();
}
void sendAll(int fd,const std::string& data){
    std::size_t pos=0;
    while(pos<data.size()){
        pollfd p{fd,POLLOUT,0};require(::poll(&p,1,2000)>0,"socket write timeout");
        auto n=::send(fd,data.data()+pos,data.size()-pos,MSG_NOSIGNAL);
        require(n>0,"write frame");pos+=n;
    }
}
std::size_t descriptorCount(){
    return static_cast<std::size_t>(std::distance(fs::directory_iterator("/proc/self/fd"),fs::directory_iterator{}));
}
int main() try {
    Temp temp;
    SocketServer server,other;
    SocketServerConfig cfg{temp.root+"/judge.sock"};
    std::string error;
    require(!server.start({"relative.sock"},error),"reject relative path");
    require(!server.start({temp.root+"/"+std::string(110,'a')},error),"reject long path");
    require(!server.start({temp.root+"/missing/sock"},error),"reject nonexistent parent");
    std::ofstream(cfg.path)<<"keep";
    require(!server.start(cfg,error)&&fs::is_regular_file(cfg.path),"preserve existing regular file");
    fs::remove(cfg.path);
    fs::create_symlink(temp.root+"/missing",cfg.path);
    require(!server.start(cfg,error)&&fs::is_symlink(fs::symlink_status(cfg.path)),"preserve symlink");
    fs::remove(cfg.path);
    int raw=rawSocket(cfg.path,true);
    require(!server.start(cfg,error)&&fs::exists(cfg.path),"preserve active external listener");
    ::close(raw);
    require(server.start(cfg,error),"recover stale socket");
    require(!other.start(cfg,error),"reject concurrent instance");
    struct stat st{};
    require(::lstat(cfg.path.c_str(),&st)==0&&(st.st_mode&0777)==0600,"restrictive socket permissions");
    require((::fcntl(server.descriptor(),F_GETFL)&O_NONBLOCK)&&
            (::fcntl(server.descriptor(),F_GETFD)&FD_CLOEXEC),"listener flags");
    // The stale probe of the external active listener has been closed.
    int accepted;
    require(server.acceptClient(accepted,error)==SocketAcceptStatus::WouldBlock,"nonblocking accept");
    int client=::socket(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0);
    auto a=address(cfg.path);
    require(client>=0&&::connect(client,reinterpret_cast<sockaddr*>(&a),sizeof(a))==0,"connect client");
    require(server.acceptClient(accepted,error)==SocketAcceptStatus::Accepted,"accept real client");
    require((::fcntl(accepted,F_GETFL)&O_NONBLOCK)&&(::fcntl(accepted,F_GETFD)&FD_CLOEXEC),"accepted flags");
    Request health;health.requestId="health-1";
    ProtocolError pe;
    std::string wire;
    require(encodeFrame(encodeRequest(health),wire,pe),"frame health");
    sendAll(client,wire.substr(0,2));sendAll(client,wire.substr(2));
    Request received;
    require(decodeRequest(readFrame(accepted),received,pe)&&received.requestId=="health-1","read request");
    require(encodeFrame(healthResponse(received,true),wire,pe),"frame response");
    sendAll(accepted,wire);
    require(readFrame(client).find("\"ready\":true")!=std::string::npos,"real socket health roundtrip");
    ::close(accepted);::close(client);
    require(server.stop(error)&&!fs::exists(cfg.path),"shutdown removes listener");
    require(server.stop(error),"repeated shutdown");
    auto before=descriptorCount();
    for(int i=0;i<20;++i){require(server.start(cfg,error),"restart");require(server.stop(error),"stop");}
    require(descriptorCount()==before,"no descriptor growth");
    require(server.start(cfg,error),"start for replaced path");
    fs::remove(cfg.path);std::ofstream(cfg.path)<<"keep";
    require(!server.stop(error)&&fs::is_regular_file(cfg.path),"preserve replaced socket path");
    std::cout<<"All socket server tests passed.\n";
} catch(const std::exception& e){
    std::cerr<<"FAIL: "<<e.what()<<'\n';
    return 1;
}
