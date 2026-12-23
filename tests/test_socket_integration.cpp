#include "socket_handler.hpp"
#include <cerrno>
#include <chrono>
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <sys/socket.h>
#include <unistd.h>

using namespace judgebox;
using namespace judgebox::socket_protocol;
namespace fs=std::filesystem;
using Clock=std::chrono::steady_clock;
void require(bool ok,const std::string& message){
    if(!ok){std::cerr<<"FAIL: "<<message<<'\n';std::exit(1);}
}
struct Temp{
    std::string path="/tmp/judgebox-socket-integration-XXXXXX";
    Temp(){require(::mkdtemp(path.data())!=nullptr,"test directory");}
    ~Temp(){std::error_code ec;fs::remove_all(path,ec);}
};
struct Client {
    int fd=-1;
    FrameDecoder decoder;
    std::deque<std::string> responses;
    explicit Client(SocketDaemon& daemon){
        int pair[2];require(::socketpair(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0,pair)==0,"socketpair");
        require(daemon.adoptClient(pair[0]),"adopt client");fd=pair[1];
    }
    ~Client(){disconnect();}
    void disconnect(){if(fd>=0)::close(fd);fd=-1;}
    void send(const std::string& data){
        std::size_t pos=0;
        while(pos<data.size()){
            auto n=::send(fd,data.data()+pos,data.size()-pos,MSG_NOSIGNAL);
            if(n<0&&errno==EINTR)continue;
            require(n>0,"client send");pos+=n;
        }
    }
    std::string read(SocketDaemon& daemon){
        auto deadline=Clock::now()+std::chrono::seconds(10);
        while(responses.empty()&&Clock::now()<deadline){
            std::string error;require(daemon.step(error),error);
            char buf[65536];auto n=::recv(fd,buf,sizeof(buf),MSG_DONTWAIT);
            if(n<0){require(errno==EAGAIN||errno==EWOULDBLOCK||errno==EINTR,"recv");continue;}
            require(n>0,"client disconnected");
            std::vector<std::string> frames;ProtocolError pe;
            require(decoder.feed(std::string_view(buf,n),frames,pe),"decode response frames");
            for(auto& frame:frames)responses.push_back(std::move(frame));
        }
        require(!responses.empty(),"response deadline");
        auto response=std::move(responses.front());responses.pop_front();return response;
    }
};
int nextId=0;
std::string wire(Request r){
    r.requestId="request-"+std::to_string(++nextId);
    ProtocolError e;std::string frame;
    require(encodeFrame(encodeRequest(r),frame,e),"request encode");return frame;
}
Request submit(std::string id,std::string code,std::string expected,std::string input=""){
    Request r;r.type=RequestType::Submit;r.submissionId=std::move(id);r.language="cpp";
    r.sourceCode=std::move(code);r.expectedOutput=std::move(expected);r.testInput=std::move(input);return r;
}
Request lookup(RequestType type,std::string id){Request r;r.type=type;r.submissionId=std::move(id);return r;}
std::string call(Client& c,SocketDaemon& d,Request r){c.send(wire(std::move(r)));return c.read(d);}
void contains(const std::string& response,const std::string& expected){
    require(response.find(expected)!=std::string::npos,"expected "+expected+" in "+response);
}
std::string finalResult(Client& c,SocketDaemon& d,const std::string& id){
    const auto deadline=Clock::now()+std::chrono::seconds(30);
    while(Clock::now()<deadline){
        auto result=call(c,d,lookup(RequestType::Result,id));
        if(result.find("RESULT_NOT_READY")==std::string::npos)return result;
        // Model a real backend: do not flood the connection with status
        // requests while a compiler or execution child is still running.
        // Keep the same-thread daemon servicing workers between requests.
        const auto nextPoll=Clock::now()+std::chrono::milliseconds(50);
        while(Clock::now()<nextPoll&&Clock::now()<deadline){
            std::string error;
            require(d.step(error),error);
        }
    }
    require(false,"final evaluation timeout");return {};
}
int main(){
    Temp temp;JudgeConfig config;config.workspaceRoot=temp.path+"/workspaces";
    config.workerCount=2;config.maxQueueSize=2;config.defaultLimits.wallTimeMs=500;
    SocketJobPolicy policy;policy.maxRetainedResults=5;
    SocketDaemon daemon(config,{},policy);std::string error;
    require(daemon.start(std::nullopt,error),error);
    Client a(daemon),b(daemon);
    contains(call(a,daemon,Request{}),"\"ready\":true");
    contains(call(a,daemon,lookup(RequestType::Status,"unknown")),"SUBMISSION_NOT_FOUND");
    auto invalid=submit("bad-limit","int main(){}","");invalid.limits["memory_mib"]=129;
    contains(call(a,daemon,invalid),"INVALID_LIMITS");
    auto ac=submit("external:one","#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}","10","4 6");
    ac.limits["compilation_timeout_ms"]=10000;
    auto wa=submit("external-two","#include <iostream>\nint main(){std::cout<<11;}","10");
    auto ce=submit("external-three","int main( {","");
    // Within one read, two submissions fill the waiting queue and the third
    // is rejected before the next scheduler iteration.
    a.send(wire(ac)+wire(wa)+wire(ce)+wire(lookup(RequestType::Result,"external:one")));
    contains(a.read(daemon),"SUBMIT_ACK");contains(a.read(daemon),"SUBMIT_ACK");
    contains(a.read(daemon),"QUEUE_FULL");contains(a.read(daemon),"RESULT_NOT_READY");
    contains(call(b,daemon,ac),"DUPLICATE_SUBMISSION");
    contains(call(b,daemon,lookup(RequestType::Status,"external:one")),"STATUS_RESPONSE");
    contains(call(b,daemon,ce),"SUBMIT_ACK");
    auto re=submit("external-four","int main(){return 7;}","");
    contains(call(a,daemon,re),"SUBMIT_ACK");
    // Disconnect immediately after ACK; the accepted job must continue.
    a.disconnect();
    auto result=finalResult(b,daemon,"external:one");contains(result,"\"verdict\":\"AC\"");
    contains(result,"\"submission_id\":\"external:one\"");contains(result,"\"actual_output\":\"10\"");
    contains(finalResult(b,daemon,"external-two"),"\"verdict\":\"WA\"");
    result=finalResult(b,daemon,"external-three");contains(result,"\"verdict\":\"CE\"");
    require(result.find("\"compiler_diagnostics\":\"\"")==std::string::npos,"compiler diagnostics");
    result=finalResult(b,daemon,"external-four");contains(result,"\"verdict\":\"RE\"");
    contains(result,"\"exit_code\":7");
    auto tle=submit("external-five","int main(){for(;;){}}","");tle.limits["wall_time_ms"]=200;
    contains(call(b,daemon,tle),"SUBMIT_ACK");
    contains(finalResult(b,daemon,"external-five"),"\"verdict\":\"TLE\"");
    // The sixth result expires one older result, while its ID remains reserved.
    auto empty=submit("external-six","int main(){}","");
    contains(call(b,daemon,empty),"SUBMIT_ACK");
    contains(finalResult(b,daemon,"external-six"),"\"verdict\":\"AC\"");
    require(daemon.step(error),error);
    const auto old1=call(b,daemon,lookup(RequestType::Result,"external:one"));
    const auto old2=call(b,daemon,lookup(RequestType::Result,"external-two"));
    require(old1.find("SUBMISSION_NOT_FOUND")!=std::string::npos||
            old2.find("SUBMISSION_NOT_FOUND")!=std::string::npos,"bounded result retention");
    // A single submission can carry multiple independent test inputs.
    Request multi;multi.type=RequestType::Submit;multi.submissionId="external-multi";
    multi.language="cpp";
    multi.sourceCode="#include <iostream>\\nint main(){int n;std::cin>>n;std::cout<<n*2;}\\n";
    multi.testCases={{"2","4"},{"3","7"},{"4","8"}};
    contains(call(b,daemon,multi),"SUBMIT_ACK");
    const auto multiResult=finalResult(b,daemon,"external-multi");
    contains(multiResult,"\\"verdict\\":\\"WA\\"");
    contains(multiResult,"\\"test_case_count\\":3");
    contains(multiResult,"\\"test_cases\\":[");
    contains(multiResult,"\\"index\\":0,\\"verdict\\":\\"AC\\"");
    contains(multiResult,"\\"index\\":1,\\"verdict\\":\\"WA\\"");
    contains(multiResult,"\\"index\\":2,\\"verdict\\":\\"AC\\"");
    contains(call(b,daemon,ac),"DUPLICATE_SUBMISSION");
    auto active=submit("shutdown-job","int main(){for(;;){}}","");
    contains(call(b,daemon,active),"SUBMIT_ACK");
    require(::raise(SIGTERM)==0,"request shutdown");
    require(daemon.step(error)&&daemon.stopping(),error);
    require(daemon.shutdown(error),error);
    require(fs::is_empty(config.workspaceRoot),"evaluation workspaces removed");
    std::cout<<"All socket-to-worker integration tests passed.\n";
}
