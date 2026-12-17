// Test-only adapter. Production judgebox never accepts a caller-supplied fd.
#include "socket_handler.hpp"
#include <cstdlib>
#include <iostream>
#include <unistd.h>
int main(int argc,char** argv) {
    if(argc!=3)return 2;
    judgebox::JudgeConfig config;
    config.workerCount=2;
    config.workspaceRoot=argv[2];
    judgebox::SocketDaemon daemon(config);
    std::string error;
    if(!daemon.start(std::nullopt,error)||!daemon.adoptClient(std::atoi(argv[1])))
        {std::cerr<<"Fixture startup failed: "<<error<<'\n';return 1;}
    while(!daemon.stopping()){
        if(!daemon.step(error)){std::cerr<<error<<'\n';return 1;}
    }
    if(!daemon.shutdown(error)){std::cerr<<error<<'\n';return 1;}
    return 0;
}
