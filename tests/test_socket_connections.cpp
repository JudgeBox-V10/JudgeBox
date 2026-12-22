#include "socket_event_loop.hpp"
#include <cstdlib>
#include <iostream>
#include <sys/socket.h>
#include <unistd.h>
#include <thread>
#include <filesystem>

using namespace judgebox;
using namespace judgebox::socket_protocol;
void check(bool ok,const char* what){if(!ok){std::cerr<<"FAIL: "<<what<<'\n';std::exit(1);}}
int pair(SocketEventLoop& loop,bool expect=true){
    int f[2];check(::socketpair(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0,f)==0,"socketpair");
    check(loop.adoptClient(f[0])==expect,"connection capacity");return f[1];
}
std::string frame(std::string id){
    Request r;r.requestId=id;ProtocolError e;std::string f;
    check(encodeFrame(encodeRequest(r),f,e),"encode");return f;
}
void sendBytes(int fd,const std::string& data){
    check(::send(fd,data.data(),data.size(),MSG_NOSIGNAL)==static_cast<ssize_t>(data.size()),"send");
}
std::size_t fdCount(){return std::distance(std::filesystem::directory_iterator("/proc/self/fd"),std::filesystem::directory_iterator{});}
int main(){
    auto baseline=fdCount();
    SocketConnectionConfig cfg;cfg.maxClients=2;cfg.messageTimeout=std::chrono::milliseconds(50);
    cfg.maxMessage=1024*1024;cfg.maxOutputBytes=cfg.maxMessage+4;
    SocketEventLoop loop(cfg);std::string error;
    int requests=0;
    auto handler=[&](const Request& r){++requests;return healthResponse(r,true);};
    auto tick=[&](){check(loop.service(handler,0,error),"service");};
    int a=pair(loop), b=pair(loop), rejected=pair(loop,false);::close(rejected);
    auto f=frame("one");sendBytes(a,f.substr(0,2));tick();check(requests==0,"partial header");
    sendBytes(a,f.substr(2)+frame("two"));sendBytes(b,frame("three"));
    for(int i=0;i<4;++i)tick();
    check(requests==3,"interleaved complete frames");
    char buffer[4096];check(::recv(a,buffer,sizeof(buffer),MSG_DONTWAIT)>0,"response A");
    check(::recv(b,buffer,sizeof(buffer),MSG_DONTWAIT)>0,"response B");
    sendBytes(a,frame("one"));tick();tick();
    check(requests==3,"duplicate request blocked");
    check(::recv(a,buffer,sizeof(buffer),MSG_DONTWAIT)>0,"duplicate error");
    sendBytes(a,std::string(1, '\0'));
    tick();std::this_thread::sleep_for(std::chrono::milliseconds(70));tick();
    check(loop.clientCount()==1,"incomplete frame timeout");::close(a);
    ::close(b);tick();check(loop.clientCount()==0,"disconnected client cleanup");
    for(int i=0;i<100;++i){int fd=pair(loop);::close(fd);tick();}
    check(loop.clientCount()==0&&fdCount()==baseline,"repeated connections do not leak");
    // Force partial writes/backpressure with a large response on one client.
    a=pair(loop);b=pair(loop);
    auto large=[&](const Request& r){return r.requestId=="slow"?std::string(900000,'x'):healthResponse(r,true);};
    sendBytes(a,frame("slow"));sendBytes(b,frame("fast"));
    for(int i=0;i<10;++i)check(loop.service(large,0,error),"bounded writing");
    check(::recv(b,buffer,sizeof(buffer),MSG_DONTWAIT)>0,"slow peer does not block fast peer");
    ::close(a);::close(b);tick();
    check(loop.stop(error)&&fdCount()==baseline,"shutdown cleanup");
    std::cout<<"All concurrent socket connection tests passed.\n";
}
