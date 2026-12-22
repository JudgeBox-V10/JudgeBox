#include "socket_protocol.hpp"
#include <cstdlib>
#include <iostream>

using namespace judgebox;
using namespace judgebox::socket_protocol;

void require(bool ok,const char* what) {
    if(!ok){std::cerr<<"FAIL: "<<what<<'\n';std::exit(1);}
}
int main(){
    ProtocolError error;
    Request submit;
    submit.type=RequestType::Submit;
    submit.requestId="req-1";
    submit.submissionId="job-1";
    submit.language="cpp";
    submit.sourceCode="int main() { return 0; }";
    submit.testInput="\n\t\" café 😀";
    submit.expectedOutput="";
    submit.limits["wall_time_ms"]=5000;
    const auto json=encodeRequest(submit);
    Request decoded;
    require(decodeRequest(json,decoded,error),"valid submission");
    require(decoded.requestId==submit.requestId&&decoded.submissionId==submit.submissionId&&
            decoded.sourceCode==submit.sourceCode&&decoded.testInput==submit.testInput&&
            decoded.expectedOutput.empty()&&decoded.limits==submit.limits,"submission roundtrip");
    Request multi=submit;
    multi.requestId="req-multi";
    multi.submissionId="job-multi";
    multi.testCases={{"1","2"},{"2","4"}};
    const auto multiJson=encodeRequest(multi);
    require(multiJson.find("\"test_cases\":[")!=std::string::npos,"multi-test JSON encoding");
    Request multiDecoded;
    require(decodeRequest(multiJson,multiDecoded,error),"multi-test request decoding");
    require(multiDecoded.testCases.size()==2&&multiDecoded.testCases[0].input=="1"&&
            multiDecoded.testCases[1].expectedOutput=="4","multi-test request roundtrip");
    reject(R"({"version":1,"type":"SUBMIT_REQUEST","request_id":"r","submission_id":"j","payload":{"language":"cpp","source_code":"x","test_cases":[{"input":"1","expected_output":"1"}],"test_input":"","expected_output":""}})","INVALID_REQUEST");
    reject(R"({"version":1,"type":"SUBMIT_REQUEST","request_id":"r","submission_id":"j","payload":{"language":"cpp","source_code":"x","test_cases":[]}})","INVALID_REQUEST");
    std::string frame;
    require(encodeFrame(json,frame,error),"encode frame");
    require(frame.size()==json.size()+4&&static_cast<unsigned char>(frame[3])==json.size()%256,
            "network-order byte length");
    FrameDecoder decoder;
    std::vector<std::string> frames;
    for(char byte:frame)require(decoder.feed(std::string_view(&byte,1),frames,error),"fragmented frame");
    require(frames.size()==1&&frames[0]==json&&!decoder.incomplete(),"fragmented reconstruction");
    frames.clear();
    require(decoder.feed(frame+frame,frames,error)&&frames.size()==2,"coalesced frames");
    FrameDecoder small(4);
    frames.clear();
    require(!small.feed(frame.substr(0,4),frames,error)&&error.code=="MESSAGE_TOO_LARGE","oversized length");
    require(!small.feed(frame,frames,error),"failed decoder remains failed");
    FrameDecoder zero;
    require(!zero.feed(std::string(4,'\0'),frames,error)&&error.code=="INVALID_MESSAGE","zero length");
    require(!encodeFrame("",frame,error),"empty frame rejected");
    require(!encodeFrame(json,frame,error,10),"oversized encoded frame");
    auto reject=[&](const std::string& input,const std::string& code){
        require(!decodeRequest(input,decoded,error)&&error.code==code,"invalid request rejected");
    };
    reject("{","INVALID_MESSAGE");
    reject(R"({"version":1,"version":1})","INVALID_MESSAGE");
    reject(R"({"version":2,"type":"PING","request_id":"r"})","UNSUPPORTED_VERSION");
    reject(R"({"version":1,"type":"WRONG","request_id":"r"})","UNSUPPORTED_REQUEST");
    reject(R"({"version":1,"type":"GET_RESULT","request_id":"r"})","INVALID_REQUEST");
    reject(R"({"version":1,"type":"PING","request_id":"bad id"})","INVALID_REQUEST");
    reject(R"({"version":1,"type":"PING","request_id":"r","payload":[]})","INVALID_REQUEST");
    reject(R"({"version":1,"type":"SUBMIT_JOB","request_id":"r","submission_id":"j","payload":{"language":"cpp","source_code":"x","test_input":""}})","INVALID_REQUEST");
    reject(R"({"version":1,"type":"SUBMIT_JOB","request_id":"r","submission_id":"j","payload":{"language":"cpp","source_code":"x","test_input":"","expected_output":"","limits":{"wall_time_ms":0}}})","INVALID_LIMITS");
    reject(R"({"version":1,"type":"SUBMIT_JOB","request_id":"r","submission_id":"j","payload":{"language":"cpp","source_code":"x","test_input":"","expected_output":"","limits":{"wall_time_ms":9007199254740992}}})","INVALID_LIMITS");
    reject(R"({"version":1,"type":"PING","request_id":"\ud800"})","INVALID_MESSAGE");
    reject(std::string("{\"request_id\":\"")+char(0xff)+"\"}","INVALID_MESSAGE");
    require(decodeRequest(R"({"version":1,"type":"PING","request_id":"r"})",decoded,error)&&decoded.type==RequestType::Health,"legacy ping");
    require(healthResponse(decoded,true).find("\"ready\":true")!=std::string::npos,"health response");
    require(decodeRequest(R"({"version":1,"type":"GET_STATUS","request_id":"r","submission_id":"j"})",decoded,error)&&decoded.type==RequestType::Status,"status alias");
    require(statusResponse(decoded,JobStatus::RUNNING).find("RUNNING")!=std::string::npos,"status response");
    decoded.type=RequestType::Result;
    EvaluationResult result;
    result.jobId="other";
    require(resultResponse(decoded,result).find("INTERNAL_ERROR")!=std::string::npos,"mismatched result rejected");
    result.jobId="j";
    require(resultResponse(decoded,result).find("RESULT_NOT_READY")!=std::string::npos,"pending result rejected");
    result.status=JobStatus::COMPLETED;
    result.verdict=Verdict::AC;
    result.execution.stdoutData=std::string("x")+char(0xff);
    result.testCaseResults.push_back({0,Verdict::AC,{}});
    result.testCaseResults.push_back({1,Verdict::WA,{}});
    auto output=resultResponse(decoded,result);
    require(output.find("\"verdict\":\"AC\"")!=std::string::npos&&
            output.find("\"execution_duration_ms\":null")!=std::string::npos&&
            output.find("\"output_encoding_loss\":true")!=std::string::npos&&
            output.find("\"test_case_count\":2")!=std::string::npos&&
            output.find("\"verdict\":\"WA\"")!=std::string::npos,"result fields and encoding");
    std::cout<<"All socket protocol tests passed.\n";
}
