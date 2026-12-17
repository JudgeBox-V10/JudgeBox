#include "socket_server.hpp"
#include <cerrno>
#include <cstring>
#include <filesystem>
#include <fcntl.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

namespace judgebox {
namespace fs=std::filesystem;
namespace {
bool fail(std::string& error,const char* operation,int code=errno){
    error=std::string(operation)+": "+std::strerror(code);return false;
}
bool matching(const struct stat& a,const struct stat& b){
    return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&S_ISSOCK(b.st_mode)&&b.st_uid==::geteuid();
}
sockaddr_un address(const std::string& path){
    sockaddr_un a{};a.sun_family=AF_UNIX;std::memcpy(a.sun_path,path.c_str(),path.size()+1);return a;
}
bool closeFd(int& fd,std::string& error){
    if(fd<0)return true;
    int old=fd;fd=-1;
    // Linux close releases the descriptor even on EINTR; never retry it.
    if(::close(old)<0)return fail(error,"close socket descriptor");
    return true;
}
}
SocketServer::~SocketServer(){std::string ignored;stop(ignored);}
bool SocketServer::start(const SocketServerConfig& cfg,std::string& error){
    error.clear();
    if(listener>=0||lock>=0||ownsPath){error="Socket server is already initialized.";return false;}
    fs::path requested(cfg.path);
    if(cfg.path.empty()||cfg.path.size()>=sizeof(sockaddr_un{}.sun_path)||cfg.path.find('\0')!=std::string::npos||
       !requested.is_absolute()||requested.filename().empty()||requested.lexically_normal()!=requested||
       (cfg.permissions!=0600&&cfg.permissions!=0660)||cfg.backlog<1||cfg.backlog>1024){
        error="Invalid absolute socket path, permissions or backlog.";return false;
    }
    // Never create or bind below a symlink, or in a writable shared directory.
    // A private daemon-owned directory under /tmp is supported.
    std::error_code ec;
    auto parent=requested.parent_path();
    if(fs::canonical(parent,ec)!=parent||ec){error="Socket directory must exist and be canonical (no symlinks).";return false;}
    struct stat dir{};
    if(::lstat(parent.c_str(),&dir)<0)return fail(error,"inspect socket directory");
    if(!S_ISDIR(dir.st_mode)||dir.st_uid!=::geteuid()||(dir.st_mode&0022)){
        error="Socket directory must be owned by the daemon and not writable by group/others.";return false;
    }
    path=cfg.path;
    auto rollback=[&](){std::string detail;stop(detail);if(!detail.empty())error+="; "+detail;return false;};
    // Persistent lock file avoids competing instances unlinking a newly
    // bound listener during startup. Never unlink the lock inode.
    auto lockPath=path+".lock";
    lock=::open(lockPath.c_str(),O_CREAT|O_RDWR|O_CLOEXEC|O_NOFOLLOW|O_NONBLOCK,0600);
    if(lock<0){path.clear();return fail(error,"open socket lock");}
    struct stat lockStat{};
    if(::fstat(lock,&lockStat)<0||!S_ISREG(lockStat.st_mode)||lockStat.st_uid!=::geteuid()||
       (lockStat.st_mode&0077)||lockStat.st_nlink!=1){
        error="Unsafe socket lock file.";return rollback();
    }
    if(::flock(lock,LOCK_EX|LOCK_NB)<0){fail(error,"acquire socket lock");return rollback();}
    auto addr=address(path);
    struct stat before{};
    if(::lstat(path.c_str(),&before)==0){
        if(!S_ISSOCK(before.st_mode)||before.st_uid!=::geteuid()){
            error="Existing path is not a daemon-owned socket; preserved.";return rollback();
        }
        int probe=::socket(AF_UNIX,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);
        if(probe<0){fail(error,"create probe socket");return rollback();}
        int rc=::connect(probe,reinterpret_cast<sockaddr*>(&addr),sizeof(addr));
        int saved=errno;
        ::close(probe);
        // Only a definite ECONNREFUSED qualifies as stale. EAGAIN,
        // EINPROGRESS, permission errors, etc. are deliberately conservative.
        if(rc==0||saved!=ECONNREFUSED){error="Existing socket is active or cannot safely be classified as stale; preserved.";return rollback();}
        struct stat after{};
        if(::lstat(path.c_str(),&after)<0||!matching(before,after)){
            error="Socket changed during stale check; preserved.";return rollback();
        }
        if(::unlink(path.c_str())<0){fail(error,"unlink stale socket");return rollback();}
    }else if(errno!=ENOENT){fail(error,"inspect socket path");return rollback();}
    listener=::socket(AF_UNIX,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);
    if(listener<0){fail(error,"create server socket");return rollback();}
    // The daemon runs a single owning event loop; reserve a restrictive
    // bind mode before explicitly applying the configured socket mode.
    mode_t previous=::umask(0077);
    int rc=::bind(listener,reinterpret_cast<sockaddr*>(&addr),sizeof(addr));
    int saved=errno;
    ::umask(previous);
    if(rc<0){fail(error,"bind server socket",saved);return rollback();}
    struct stat created{};
    if(::lstat(path.c_str(),&created)<0||!S_ISSOCK(created.st_mode)||created.st_uid!=::geteuid()){
        error="Unable to verify newly bound socket path.";return rollback();
    }
    device=created.st_dev;inode=created.st_ino;ownsPath=true;
    if(::chmod(path.c_str(),cfg.permissions)<0){fail(error,"set socket permissions");return rollback();}
    if(::listen(listener,cfg.backlog)<0){fail(error,"listen on socket");return rollback();}
    return true;
}
SocketAcceptStatus SocketServer::acceptClient(int& client,std::string& error){
    client=-1;error.clear();
    if(listener<0){error="Socket listener is not running.";return SocketAcceptStatus::Error;}
    do{client=::accept4(listener,nullptr,nullptr,SOCK_NONBLOCK|SOCK_CLOEXEC);}while(client<0&&errno==EINTR);
    if(client>=0)return SocketAcceptStatus::Accepted;
    if(errno==EAGAIN||errno==EWOULDBLOCK)return SocketAcceptStatus::WouldBlock;
    fail(error,"accept client");return SocketAcceptStatus::Error;
}
bool SocketServer::stop(std::string& error){
    error.clear();
    bool ok=closeFd(listener,error);
    if(ownsPath){
        struct stat current{};
        if(::lstat(path.c_str(),&current)==0){
            if(!S_ISSOCK(current.st_mode)||current.st_uid!=::geteuid()||current.st_dev!=device||current.st_ino!=inode){
                error="Socket path was replaced; refusing to unlink it.";ok=false;
            }else if(::unlink(path.c_str())<0){fail(error,"unlink server socket");ok=false;}
        }else if(errno!=ENOENT){fail(error,"inspect socket during shutdown");ok=false;}
    }
    ownsPath=false;path.clear();std::string detail;
    if(!closeFd(lock,detail)){if(!error.empty())error+="; ";error+=detail;ok=false;}
    return ok;
}
}
