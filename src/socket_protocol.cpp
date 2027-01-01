#include "socket_protocol.hpp"
#include <algorithm>
#include <charconv>
#include <limits>
#include <stdexcept>
#include <utility>

namespace judgebox::socket_protocol {
namespace {
void setError(ProtocolError& e, std::string code, std::string message) {
    e.code = std::move(code); e.message = std::move(message);
}
bool validId(const std::string& s) {
    return !s.empty() && s.size() <= MAX_ID_LENGTH &&
        std::all_of(s.begin(),s.end(),[](unsigned char c){
            return (c>='A'&&c<='Z')||(c>='a'&&c<='z')||(c>='0'&&c<='9')||c=='-'||c=='_'||c=='.'||c==':';
        });
}
// Strict UTF-8 validation (reject overlong encodings, surrogates and > U+10FFFF).
std::size_t utf8Length(std::string_view s,std::size_t i) {
    unsigned c=static_cast<unsigned char>(s[i]);
    if(c<0x80)return 1;
    unsigned n=c>=0xc2&&c<=0xdf?2:c>=0xe0&&c<=0xef?3:c>=0xf0&&c<=0xf4?4:0;
    if(!n||n>s.size()-i)return 0;
    unsigned b=static_cast<unsigned char>(s[i+1]);
    if((c==0xe0&&b<0xa0)||(c==0xed&&b>=0xa0)||(c==0xf0&&b<0x90)||(c==0xf4&&b>=0x90))return 0;
    for(unsigned j=1;j<n;++j)if((static_cast<unsigned char>(s[i+j])&0xc0)!=0x80)return 0;
    return n;
}
void appendCodePoint(std::string& out,unsigned cp) {
    if(cp<0x80)out+=static_cast<char>(cp);
    else if(cp<0x800){out+=static_cast<char>(0xc0|(cp>>6));out+=static_cast<char>(0x80|(cp&63));}
    else if(cp<0x10000){out+=static_cast<char>(0xe0|(cp>>12));out+=static_cast<char>(0x80|((cp>>6)&63));out+=static_cast<char>(0x80|(cp&63));}
    else{out+=static_cast<char>(0xf0|(cp>>18));out+=static_cast<char>(0x80|((cp>>12)&63));out+=static_cast<char>(0x80|((cp>>6)&63));out+=static_cast<char>(0x80|(cp&63));}
}
std::string quote(std::string_view s) {
    const char* hex="0123456789abcdef";
    std::string out="\"";
    for(std::size_t i=0;i<s.size();) {
        unsigned c=static_cast<unsigned char>(s[i]);
        if(c=='"'||c=='\\'){out+='\\';out+=s[i++];}
        else if(c<32){out+="\\u00";out+=hex[c>>4];out+=hex[c&15];++i;}
        else { auto n=utf8Length(s,i); if(!n){out+="\\ufffd";++i;}else{out.append(s.substr(i,n));i+=n;} }
    }
    out+='"';return out;
}
bool validUtf8(std::string_view s) {
    for(std::size_t i=0;i<s.size();){auto n=utf8Length(s,i);if(!n)return false;i+=n;}return true;
}
// A small strict JSON reader, with bounded nesting and node count. No
// dependency or runtime installation is needed in the C++ Docker image.
struct Value {
    enum Kind {Null, Boolean, Number, String, Object, Array} kind=Null;
    std::string text;
    std::map<std::string,Value> fields;
    std::vector<Value> items;
    const Value* get(const char* key)const {
        auto i=fields.find(key);return kind==Object&&i!=fields.end()?&i->second:nullptr;
    }
};
class Parser {
    std::string_view s;std::size_t p=0,nodes=0;
    [[noreturn]] void bad(){throw std::invalid_argument("Invalid JSON.");}
    void ws(){while(p<s.size()&&(s[p]==' '||s[p]=='\t'||s[p]=='\r'||s[p]=='\n'))++p;}
    bool take(char c){ws();if(p<s.size()&&s[p]==c){++p;return true;}return false;}
    char next(){if(p>=s.size())bad();return s[p++];}
    unsigned hex4(){
        unsigned r=0;for(int i=0;i<4;++i){char c=next();unsigned d=c>='0'&&c<='9'?c-'0':c>='a'&&c<='f'?c-'a'+10:c>='A'&&c<='F'?c-'A'+10:16;if(d==16)bad();r=r*16+d;}return r;
    }
    std::string string(){
        if(!take('"'))bad();
        std::string result;
        while(p<s.size()){
            unsigned c=static_cast<unsigned char>(next());
            if(c=='"')return result;
            if(c<32)bad();
            if(c=='\\'){
                switch(next()){
                    case '"':result+='"';break;case '\\':result+='\\';break;case '/':result+='/';break;
                    case 'b':result+='\b';break;case 'f':result+='\f';break;case 'n':result+='\n';break;case 'r':result+='\r';break;case 't':result+='\t';break;
                    case 'u':{unsigned cp=hex4();if(cp>=0xd800&&cp<=0xdbff){if(next()!='\\'||next()!='u')bad();unsigned low=hex4();if(low<0xdc00||low>0xdfff)bad();cp=0x10000+((cp-0xd800)<<10)+(low-0xdc00);}else if(cp>=0xdc00&&cp<=0xdfff)bad();appendCodePoint(result,cp);break;}
                    default:bad();
                }
            }else if(c<128)result+=static_cast<char>(c);
            else {--p;auto n=utf8Length(s,p);if(!n)bad();result.append(s.substr(p,n));p+=n;}
        }
        bad();
    }
    bool digit(){return p<s.size()&&s[p]>='0'&&s[p]<='9';}
    Value read(unsigned depth){
        if(depth>32||++nodes>16384)bad();
        ws();if(p>=s.size())bad();Value v;
        if(s[p]=='{'){
            ++p;v.kind=Value::Object;
            if(!take('}')){do{auto k=string();if(!take(':'))bad();auto child=read(depth+1);if(!v.fields.emplace(std::move(k),std::move(child)).second)bad();}while(take(','));if(!take('}'))bad();}
        }else if(s[p]=='['){
            ++p;v.kind=Value::Array;if(!take(']')){do{v.items.push_back(read(depth+1));}while(take(','));if(!take(']'))bad();}
        }else if(s[p]=='"'){v.kind=Value::String;v.text=string();}
        else if(s.substr(p,4)=="null"){p+=4;}
        else if(s.substr(p,4)=="true"){p+=4;v.kind=Value::Boolean;}
        else if(s.substr(p,5)=="false"){p+=5;v.kind=Value::Boolean;}
        else{
            std::size_t start=p;if(s[p]=='-')++p;
            if(!digit())bad();
            if(s[p]=='0')++p;else while(digit())++p;
            if(p<s.size()&&s[p]=='.'){++p;if(!digit())bad();while(digit())++p;}
            if(p<s.size()&&(s[p]=='e'||s[p]=='E')){++p;if(p<s.size()&&(s[p]=='+'||s[p]=='-'))++p;if(!digit())bad();while(digit())++p;}
            v.kind=Value::Number;v.text=std::string(s.substr(start,p-start));
        }
        return v;
    }
public:
    explicit Parser(std::string_view input):s(input){}
    Value parse(){auto v=read(0);ws();if(p!=s.size())bad();return v;}
};
bool uintValue(const Value* v,std::uint64_t& n){
    if(!v||v->kind!=Value::Number||v->text.empty()||v->text[0]=='-')return false;
    auto r=std::from_chars(v->text.data(),v->text.data()+v->text.size(),n);
    return r.ec==std::errc{}&&r.ptr==v->text.data()+v->text.size();
}
bool strValue(const Value* v,std::string& out){if(!v||v->kind!=Value::String)return false;out=v->text;return true;}
std::string opt(const std::optional<std::string>& s){return s?quote(*s):"null";}
template<class T> std::string num(const std::optional<T>& n){return n?std::to_string(*n):"null";}
const char* typeName(RequestType t){
    switch(t){case RequestType::Health:return "HEALTH_REQUEST";case RequestType::Submit:return "SUBMIT_REQUEST";case RequestType::Status:return "STATUS_REQUEST";case RequestType::Result:return "RESULT_REQUEST";}return "";
}
std::string envelope(const char* type,const std::optional<std::string>& rid,const std::optional<std::string>& sid){
    return "{\"version\":1,\"type\":"+quote(type)+",\"request_id\":"+opt(rid)+",\"submission_id\":"+opt(sid);
}
const char* state(JobStatus s){
    switch(s){case JobStatus::QUEUED:return "QUEUED";case JobStatus::COMPILING:return "COMPILING";case JobStatus::RUNNING:return "RUNNING";case JobStatus::COMPLETED:return "COMPLETED";case JobStatus::FAILED:return "FAILED";}return "UNKNOWN";
}
const char* verdict(Verdict v){
    switch(v){case Verdict::PENDING:return "PENDING";case Verdict::AC:return "AC";case Verdict::WA:return "WA";case Verdict::CE:return "CE";case Verdict::TLE:return "TLE";case Verdict::RE:return "RE";case Verdict::IE:return "IE";}return "IE";
}
const char* description(Verdict v){
    switch(v){case Verdict::AC:return "Accepted";case Verdict::WA:return "Wrong Answer";case Verdict::CE:return "Compilation Error";case Verdict::TLE:return "Time Limit Exceeded";case Verdict::RE:return "Runtime Error";case Verdict::IE:return "Internal Error";case Verdict::PENDING:return "Pending";}return "Unknown";
}
const char* compilation(CompilationStatus s){
    switch(s){case CompilationStatus::NOT_STARTED:return "NOT_STARTED";case CompilationStatus::SUCCESS:return "SUCCESS";case CompilationStatus::COMPILE_ERROR:return "COMPILE_ERROR";case CompilationStatus::TIMEOUT:return "TIMEOUT";case CompilationStatus::INTERNAL_ERROR:return "INTERNAL_ERROR";}return "UNKNOWN";
}
std::string response(const Request& r,const char* type,const char* status,std::string payload){
    return envelope(type,r.requestId,r.submissionId)+",\"status\":"+quote(status)+",\"payload\":"+std::move(payload)+"}";
}
}
FrameDecoder::FrameDecoder(std::size_t maxMessage):maximum(maxMessage){}
bool FrameDecoder::incomplete()const{return headerSize!=0;}
bool FrameDecoder::feed(std::string_view bytes,std::vector<std::string>& frames,ProtocolError& e){
    e={};
    if(failed){setError(e,"INVALID_MESSAGE","Frame decoder is closed.");return false;}
    while(!bytes.empty()){
        while(headerSize<4&&!bytes.empty()){header[headerSize++]=static_cast<unsigned char>(bytes.front());bytes.remove_prefix(1);}
        if(headerSize<4)break;
        if(!expected){
            expected=(std::uint32_t(header[0])<<24)|(std::uint32_t(header[1])<<16)|(std::uint32_t(header[2])<<8)|header[3];
            if(!expected||expected>maximum){failed=true;setError(e,expected?"MESSAGE_TOO_LARGE":"INVALID_MESSAGE",expected?"Message exceeds configured limit.":"Zero-length frame.");return false;}
        }
        auto count=std::min(expected-payload.size(),bytes.size());
        payload.append(bytes.substr(0,count));bytes.remove_prefix(count);
        if(payload.size()==expected){frames.push_back(std::move(payload));payload.clear();headerSize=expected=0;}
    }
    return true;
}
bool encodeFrame(std::string_view payload,std::string& frame,ProtocolError& e,std::size_t maximum){
    e={};frame.clear();
    if(payload.empty()||payload.size()>maximum||payload.size()>std::numeric_limits<std::uint32_t>::max()){
        setError(e,payload.empty()?"INVALID_MESSAGE":"MESSAGE_TOO_LARGE","Invalid frame payload length.");return false;
    }
    auto n=static_cast<std::uint32_t>(payload.size());
    for(int shift=24;shift>=0;shift-=8)frame+=static_cast<char>((n>>shift)&255);
    frame.append(payload);return true;
}
bool decodeRequest(std::string_view json,Request& request,ProtocolError& e,std::size_t maximum){
    e={};request={};
    if(json.size()>maximum){setError(e,"MESSAGE_TOO_LARGE","Message exceeds configured limit.");return false;}
    Value root;
    try{root=Parser(json).parse();}catch(const std::invalid_argument&){setError(e,"INVALID_MESSAGE","Malformed UTF-8 JSON message.");return false;}
    auto invalid=[&](const char* msg){setError(e,"INVALID_REQUEST",msg);return false;};
    if(root.kind!=Value::Object)return invalid("Request must be a JSON object.");
    std::string s;
    if(!strValue(root.get("request_id"),s)||!validId(s))return invalid("Invalid request_id.");
    request.requestId=s;e.requestId=s;
    if(auto sid=root.get("submission_id");sid&&sid->kind!=Value::Null){
        if(!strValue(sid,s)||!validId(s))return invalid("Invalid submission_id.");
        request.submissionId=s;e.submissionId=s;
    }
    std::uint64_t version;
    if(!uintValue(root.get("version"),version))return invalid("Missing or invalid version.");
    if(version!=VERSION){setError(e,"UNSUPPORTED_VERSION","Unsupported protocol version.");return false;}
    if(!strValue(root.get("type"),s))return invalid("Missing message type.");
    if(s=="HEALTH_REQUEST"||s=="PING")request.type=RequestType::Health;
    else if(s=="SUBMIT_REQUEST"||s=="SUBMIT_JOB")request.type=RequestType::Submit;
    else if(s=="STATUS_REQUEST"||s=="GET_STATUS")request.type=RequestType::Status;
    else if(s=="RESULT_REQUEST"||s=="GET_RESULT")request.type=RequestType::Result;
    else{setError(e,"UNSUPPORTED_REQUEST","Unsupported request type.");return false;}
    auto body=root.get("payload");
    if(body&&body->kind!=Value::Object)return invalid("Payload must be an object.");
    if(request.type!=RequestType::Health&&!request.submissionId)return invalid("submission_id is required.");
    if(request.type==RequestType::Submit){
        if(!body||!strValue(body->get("language"),request.language)||request.language!="cpp"||
           !strValue(body->get("source_code"),request.sourceCode)||request.sourceCode.empty())
            return invalid("Submission requires cpp language and nonempty source_code.");
        const auto* testCases = body->get("test_cases");
        const auto* legacyInput = body->get("test_input");
        const auto* legacyExpected = body->get("expected_output");
        if (testCases) {
            if (testCases->kind != Value::Array || testCases->items.empty() || testCases->items.size() > 100)
                return invalid("test_cases must contain between 1 and 100 test cases.");
            for (const auto& item : testCases->items) {
                if (item.kind != Value::Object) return invalid("Each test case must be an object.");
                TestCase test;
                if (!strValue(item.get("input"), test.input) ||
                    !strValue(item.get("expected_output"), s))
                    return invalid("Each test case requires input and expected_output strings.");
                test.expectedOutput = s;
                for (const auto& field : item.fields)
                    if (field.first != "input" && field.first != "expected_output")
                        return invalid("Unknown test case field.");
                request.testCases.push_back(std::move(test));
            }
            if (legacyInput || legacyExpected) return invalid("Use either test_cases or the legacy single-test fields, not both.");
        } else if (!strValue(legacyInput,request.testInput) ||
                   !strValue(legacyExpected,request.expectedOutput)) {
            return invalid("Submission requires test_cases or test_input and expected_output strings.");
        }
        for(const auto& field:body->fields)if(field.first!="language"&&field.first!="source_code"&&field.first!="test_input"&&field.first!="expected_output"&&field.first!="test_cases"&&field.first!="limits")return invalid("Unknown submission payload field.");
        if(auto limits=body->get("limits")){
            if(limits->kind!=Value::Object){setError(e,"INVALID_LIMITS","limits must be an object.");return false;}
            for(const auto& f:limits->fields){
                const auto& key=f.first;
                std::uint64_t value;
                if((key!="compilation_timeout_ms"&&key!="cpu_time_seconds"&&key!="wall_time_ms"&&key!="memory_mib"&&key!="file_size_bytes"&&key!="max_file_descriptors")||
                   !uintValue(&f.second,value)||!value||value>9007199254740991ULL){
                    setError(e,"INVALID_LIMITS","Unknown or invalid resource limit.");return false;
                }
                request.limits.emplace(key,value);
            }
        }
    }else if(body&&!body->fields.empty())return invalid("Unexpected request payload fields.");
    e={};return true;
}
std::string encodeRequest(const Request& r){
    std::string body="{}";
    if(r.type==RequestType::Submit){
        body="{\"language\":"+quote(r.language)+",\"source_code\":"+quote(r.sourceCode);
        if (!r.testCases.empty()) {
            body+=",\"test_cases\":[";
            for (std::size_t i=0;i<r.testCases.size();++i) {
                if (i) body+=',';
                body+="{\"input\":"+quote(r.testCases[i].input)+",\"expected_output\":"+quote(r.testCases[i].expectedOutput.value_or(""))+"}";
            }
            body+="]";
        } else {
            body+=",\"test_input\":"+quote(r.testInput)+",\"expected_output\":"+quote(r.expectedOutput);
        }
        body+=",\"limits\":{";
        bool first=true;for(const auto& f:r.limits){if(!first)body+=',';first=false;body+=quote(f.first)+":"+std::to_string(f.second);}body+="}}";
    }
    return envelope(typeName(r.type),r.requestId,r.submissionId)+",\"payload\":"+body+"}";
}
std::string errorResponse(const ProtocolError& e){return envelope("ERROR_RESPONSE",e.requestId,e.submissionId)+",\"status\":\"ERROR\",\"error\":{\"code\":"+quote(e.code)+",\"message\":"+quote(e.message)+"}}";}
std::string healthResponse(const Request& r,bool ready){return response(r,"HEALTH_RESPONSE","SUCCESS",std::string("{\"ready\":")+(ready?"true}":"false}"));}
std::string submissionAck(const Request& r){return response(r,"SUBMIT_ACK","ACCEPTED","{\"job_state\":\"QUEUED\"}");}
std::string statusResponse(const Request& r,JobStatus s){return response(r,"STATUS_RESPONSE","SUCCESS","{\"job_state\":"+quote(state(s))+"}");}
std::string resultResponse(const Request& r,const EvaluationResult& v){
    if(!r.submissionId||*r.submissionId!=v.jobId)
        return errorResponse({"INTERNAL_ERROR","Result identifier does not match request.",r.requestId,r.submissionId});
    if((v.status!=JobStatus::COMPLETED&&v.status!=JobStatus::FAILED)||v.verdict==Verdict::PENDING)
        return errorResponse({"RESULT_NOT_READY","Final result is unavailable.",r.requestId,r.submissionId});
    // The wire API returns a bounded preview; full first-case output remains
    // available to the trusted core CLI. Bounding before JSON escaping keeps
    // the worst-case multi-case response within the default frame size.
    constexpr std::size_t previewBytes = 4096;
    const auto stdoutPreview = v.execution.stdoutData.substr(0, previewBytes);
    const auto stderrPreview = v.execution.stderrData.substr(0, previewBytes);
    return response(r,"RESULT_RESPONSE","SUCCESS","{\"job_state\":"+quote(state(v.status))+
        ",\"verdict\":"+quote(verdict(v.verdict))+",\"verdict_description\":"+quote(description(v.verdict))+
        ",\"compilation_status\":"+quote(compilation(v.compilation.status))+
        ",\"execution_duration_ms\":"+num(v.execution.wallTimeMs)+",\"exit_code\":"+num(v.execution.exitCode)+
        ",\"termination_signal\":"+num(v.execution.terminationSignal)+
        ",\"worker_id\":"+num(v.workerId)+",\"cpu_time_ms\":"+num(v.execution.cpuTimeMs)+
        ",\"peak_memory_bytes\":"+num(v.execution.peakMemoryBytes)+",\"total_time_ms\":"+num(v.totalTimeMs)+
        ",\"wall_time_exceeded\":"+(v.execution.wallTimeExceeded?"true":"false")+
        ",\"cpu_time_exceeded\":"+(v.execution.cpuTimeExceeded?"true":"false")+
        ",\"actual_output\":"+quote(stdoutPreview)+
        ",\"compiler_diagnostics\":"+quote(v.compilation.diagnostics)+",\"runtime_diagnostics\":"+quote(stderrPreview)+
        ",\"output_encoding_loss\":"+((validUtf8(v.execution.stdoutData)&&validUtf8(v.execution.stderrData)&&validUtf8(v.compilation.diagnostics))?"false":"true")+
        ",\"stdout_truncated\":"+((v.execution.stdoutTruncated||v.execution.stdoutData.size()>previewBytes)?"true":"false")+
        ",\"stderr_truncated\":"+((v.execution.stderrTruncated||v.execution.stderrData.size()>previewBytes)?"true":"false")+
        ",\"compiler_diagnostics_truncated\":"+(v.compilation.diagnosticsTruncated?"true":"false")+
        ",\"test_case_count\":"+std::to_string(v.testCaseResults.size())+
        ",\"test_cases\":"+[&](){
            std::string cases="[";
            for(std::size_t i=0;i<v.testCaseResults.size();++i){
                const auto& t=v.testCaseResults[i];
                if(i)cases+=",";
                cases+="{\"index\":"+std::to_string(t.index)+
                    ",\"verdict\":"+quote(verdict(t.verdict))+
                    ",\"execution_duration_ms\":"+num(t.execution.wallTimeMs)+
                    ",\"cpu_time_ms\":"+num(t.execution.cpuTimeMs)+
                    ",\"peak_memory_bytes\":"+num(t.execution.peakMemoryBytes)+
                    ",\"exit_code\":"+num(t.execution.exitCode)+
                    ",\"termination_signal\":"+num(t.execution.terminationSignal)+
                    ",\"wall_time_exceeded\":"+(t.execution.wallTimeExceeded?"true":"false")+
                    ",\"cpu_time_exceeded\":"+(t.execution.cpuTimeExceeded?"true":"false")+
                    ",\"actual_output\":"+(t.execution.status==ExecutionStatus::NOT_STARTED?"null":quote(t.execution.stdoutData))+
                    ",\"runtime_diagnostics\":"+(t.execution.status==ExecutionStatus::NOT_STARTED?"null":quote(t.execution.stderrData))+
                    ",\"stdout_truncated\":"+(t.execution.stdoutTruncated?"true":"false")+
                    ",\"stderr_truncated\":"+(t.execution.stderrTruncated?"true":"false")+"}";
            }
            return cases+"]";
        }()+"}");
}
}
