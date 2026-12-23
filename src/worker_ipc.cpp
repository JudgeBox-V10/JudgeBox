#include "worker_ipc.hpp"
#include <algorithm>
#include <cerrno>
#include <csignal>
#include <cstring>
#include <limits>
#include <pthread.h>
#include <unistd.h>

namespace judgebox {
namespace {
constexpr std::size_t headerSize = 9;
constexpr std::size_t ioChunk = 64 * 1024;
bool bad(std::string& error, const char* message) { error = message; return false; }
bool validType(std::uint8_t type) { return type >= 1 && type <= 5; }

// Fixed-width little-endian integers and length-prefixed binary strings.
// Never transfer object memory, pointer values, padding or ABI-dependent layouts.
struct Writer {
    std::string data;
    void u(std::uint64_t n) {
        for (int i = 0; i < 8; ++i) { data.push_back(static_cast<char>(n & 255)); n >>= 8; }
    }
    void b(bool v) { data.push_back(v ? 1 : 0); }
    void str(const std::string& s) { u(s.size()); data.append(s); }
    void val(int v) { u(static_cast<std::uint64_t>(static_cast<std::int64_t>(v))); }
    void val(std::uint64_t v) { u(v); }
    void val(const std::string& s) { str(s); }
    template<class T> void opt(const std::optional<T>& o) { b(o.has_value()); if (o) val(*o); }
    template<class E> void en(E e) { u(static_cast<std::uint64_t>(e)); }
};
struct Reader {
    const std::string& data;
    std::size_t pos = 0;
    bool ok = true;
    std::uint64_t u() {
        if (!ok || data.size() - pos < 8) { ok = false; return 0; }
        std::uint64_t n = 0;
        for (int i = 0; i < 8; ++i) n |= std::uint64_t(static_cast<unsigned char>(data[pos++])) << (i*8);
        return n;
    }
    bool b() {
        if (!ok || pos == data.size()) { ok = false; return false; }
        auto c = static_cast<unsigned char>(data[pos++]);
        if (c > 1) ok = false;
        return c == 1;
    }
    std::string str() {
        auto n = u();
        if (!ok || n > data.size() - pos) { ok = false; return {}; }
        auto s = data.substr(pos, static_cast<std::size_t>(n)); pos += static_cast<std::size_t>(n); return s;
    }
    void val(int& v) {
        auto n = u();
        if (n <= static_cast<std::uint64_t>(std::numeric_limits<int>::max())) v = static_cast<int>(n);
        else if (n >= std::numeric_limits<std::uint64_t>::max() - static_cast<std::uint64_t>(std::numeric_limits<int>::max()))
            v = -1 - static_cast<int>(std::numeric_limits<std::uint64_t>::max() - n);
        else ok = false;
    }
    void val(std::uint64_t& v) { v = u(); }
    void val(std::string& s) { s = str(); }
    template<class T> void opt(std::optional<T>& o) {
        if (!b()) { o.reset(); return; }
        T v{}; val(v); if (ok) o = std::move(v);
    }
    template<class E> void en(E& e, E maximum) {
        auto n = u(); if (n > static_cast<std::uint64_t>(maximum)) ok = false;
        else e = static_cast<E>(n);
    }
    bool complete() const { return ok && pos == data.size(); }
};
void writeLimits(Writer& w, const ResourceLimits& l) {
    w.u(l.cpuSoftSeconds); w.u(l.cpuHardSeconds); w.u(l.wallTimeMs);
    w.u(l.memoryBytes); w.u(l.fileSizeBytes); w.u(l.maxOpenFiles);
    w.u(l.maxStdoutBytes); w.u(l.maxStderrBytes);
}
void readLimits(Reader& r, ResourceLimits& l) {
    l.cpuSoftSeconds=r.u(); l.cpuHardSeconds=r.u(); l.wallTimeMs=r.u();
    l.memoryBytes=r.u(); l.fileSizeBytes=r.u(); l.maxOpenFiles=r.u();
    l.maxStdoutBytes=r.u(); l.maxStderrBytes=r.u();
}
void writeCompilation(Writer& w, const CompilationResult& c) {
    w.en(c.status); w.str(c.executablePath); w.str(c.diagnostics);
    w.opt(c.exitCode); w.opt(c.terminationSignal); w.u(c.durationMs);
    w.b(c.diagnosticsTruncated); w.str(c.errorMessage);
}
void readCompilation(Reader& r, CompilationResult& c) {
    r.en(c.status,CompilationStatus::INTERNAL_ERROR); c.executablePath=r.str(); c.diagnostics=r.str();
    r.opt(c.exitCode); r.opt(c.terminationSignal); c.durationMs=r.u();
    c.diagnosticsTruncated=r.b(); c.errorMessage=r.str();
}
void writeExecution(Writer& w, const ExecutionResult& e) {
    w.en(e.status); w.str(e.stdoutData); w.str(e.stderrData); w.opt(e.exitCode);
    w.opt(e.terminationSignal); w.opt(e.wallTimeMs); w.opt(e.cpuTimeMs); w.opt(e.peakMemoryBytes);
    w.b(e.wallTimeExceeded); w.b(e.cpuTimeExceeded); w.b(e.stdoutTruncated); w.b(e.stderrTruncated);
    w.str(e.errorMessage);
}
void readExecution(Reader& r, ExecutionResult& e) {
    r.en(e.status,ExecutionStatus::INTERNAL_ERROR); e.stdoutData=r.str(); e.stderrData=r.str();
    r.opt(e.exitCode); r.opt(e.terminationSignal); r.opt(e.wallTimeMs); r.opt(e.cpuTimeMs); r.opt(e.peakMemoryBytes);
    e.wallTimeExceeded=r.b(); e.cpuTimeExceeded=r.b(); e.stdoutTruncated=r.b(); e.stderrTruncated=r.b();
    e.errorMessage=r.str();
}
ssize_t safeWrite(int fd,const char* data,std::size_t n,int& code) {
    sigset_t set, old, pending; sigemptyset(&set); sigaddset(&set,SIGPIPE);
    int rc=pthread_sigmask(SIG_BLOCK,&set,&old);
    if(rc){code=rc;return -1;}
    if(sigpending(&pending)<0){code=errno; pthread_sigmask(SIG_SETMASK,&old,nullptr);return -1;}
    bool already=sigismember(&pending,SIGPIPE)==1;
    auto written=::write(fd,data,n); code=written<0?errno:0;
    if(written<0 && code==EPIPE && !already){
        timespec zero{}; while(sigtimedwait(&set,nullptr,&zero)<0 && errno==EINTR){}
    }
    rc=pthread_sigmask(SIG_SETMASK,&old,nullptr);
    if(rc){code=rc;return -1;}
    return written;
}
IPCStatus ioError(std::string& error, const char* action,int code) {
    error=std::string(action)+": "+std::strerror(code); return IPCStatus::ERROR;
}
}
bool serializeJob(const Job& j,std::string& payload,std::string& error) {
    error.clear(); Writer w;
    w.str(j.id);w.str(j.sourcePath);w.str(j.language);w.str(j.input);w.opt(j.expectedOutput);
    w.u(j.testCases.size());
    for (const auto& test : j.testCases) { w.str(test.input); w.opt(test.expectedOutput); }
    writeLimits(w,j.limits);w.str(j.workspacePath);w.en(j.status);w.u(j.submittedAtMs);w.opt(j.compileTimeoutMs);
    payload=std::move(w.data);return true;
    w.u(j.testCases.size());

for (const auto& tc : j.testCases) {
    w.str(tc.id);
    w.str(tc.input);
    w.str(tc.expectedOutput);
    w.b(tc.isHidden);
    w.val(tc.position);
}
}
bool deserializeJob(const std::string& payload,Job& j,std::string& error) {
    error.clear();Reader r{payload};Job value;
    value.id=r.str();value.sourcePath=r.str();value.language=r.str();value.input=r.str();r.opt(value.expectedOutput);
    const auto testCount = r.u();
    if (!r.ok || testCount > 100) return bad(error,"Invalid test case count.");
    value.testCases.reserve(static_cast<std::size_t>(testCount));
    for (std::uint64_t i = 0; i < testCount; ++i) {
        TestCase test; test.input = r.str(); r.opt(test.expectedOutput);
        value.testCases.push_back(std::move(test));
    }
    readLimits(r,value.limits);value.workspacePath=r.str();r.en(value.status,JobStatus::FAILED);value.submittedAtMs=r.u();r.opt(value.compileTimeoutMs);
    if(!r.complete()) return bad(error,"Invalid job payload.");
    j=std::move(value);return true;
    const auto count = r.u();

if (!r.ok || count > 1000) {
    return bad(error, "Invalid test case count.");
}

for (std::uint64_t i = 0; i < count; ++i) {

    TestCase tc;

    tc.id = r.str();
    tc.input = r.str();
    tc.expectedOutput = r.str();
    tc.isHidden = r.b();
    r.val(tc.position);

    if (!r.ok) {
        return bad(error, "Invalid test case payload.");
    }

    value.testCases.push_back(std::move(tc));
}
}
bool serializeResult(const EvaluationResult& result,std::string& payload,std::string& error) {
    error.clear();Writer w;
    w.str(result.jobId);w.en(result.verdict);w.en(result.status);writeCompilation(w,result.compilation);
    writeExecution(w,result.execution);w.opt(result.workerId);w.opt(result.totalTimeMs);w.str(result.message);
    w.u(result.testCaseResults.size());
    for (const auto& test : result.testCaseResults) {
        w.u(test.index); w.en(test.verdict); writeExecution(w,test.execution);
    }
    payload=std::move(w.data);return true;
    w.u(result.testResults.size());

for (const auto& tc : result.testResults) {

    w.str(tc.testCaseId);

    w.en(tc.verdict);

    writeExecution(w, tc.execution);
}

w.u(result.passedTests);
w.u(result.failedTests);
}
bool deserializeResult(const std::string& payload,EvaluationResult& result,std::string& error) {
    error.clear();Reader r{payload};EvaluationResult value;
    value.jobId=r.str();r.en(value.verdict,Verdict::IE);r.en(value.status,JobStatus::FAILED);
    readCompilation(r,value.compilation);readExecution(r,value.execution);
    r.opt(value.workerId);r.opt(value.totalTimeMs);value.message=r.str();
    const auto testCount = r.u();
    if (!r.ok || testCount > 100) return bad(error,"Invalid test result count.");
    value.testCaseResults.reserve(static_cast<std::size_t>(testCount));
    for (std::uint64_t i = 0; i < testCount; ++i) {
        TestCaseResult test; const auto index = r.u();
        if (index > 99) return bad(error,"Invalid test result index.");
        test.index = static_cast<std::size_t>(index);
        r.en(test.verdict,Verdict::IE); readExecution(r,test.execution);
        value.testCaseResults.push_back(std::move(test));
    }
    if(!r.complete()) return bad(error,"Invalid evaluation result payload.");
    result=std::move(value);return true;
    const auto count = r.u();

if (!r.ok || count > 1000) {
    return bad(error, "Invalid result count.");
}

for (std::uint64_t i = 0; i < count; ++i) {

    TestCaseResult tc;

    tc.testCaseId = r.str();

    r.en(tc.verdict, Verdict::IE);

    readExecution(r, tc.execution);

    if (!r.ok) {
        return bad(error, "Invalid test result.");
    }

    value.testResults.push_back(std::move(tc));
}

value.passedTests = r.u();
value.failedTests = r.u();
}
bool encodeMessage(const IPCMessage& m,IPCBuffer& b,std::string& error) {
    error.clear();
    if(!b.data.empty() || b.offset || !validType(static_cast<std::uint8_t>(m.type)) ||
        b.maxFrameBytes<headerSize || m.payload.size()>b.maxFrameBytes-headerSize)
        return bad(error,"Invalid IPC frame or frame size exceeds configured limit.");
    Writer w;w.u(m.payload.size());w.data.push_back(static_cast<char>(m.type));w.data+=m.payload;
    b.data=std::move(w.data);return true;
}
IPCStatus sendMessage(int fd,IPCBuffer& b,std::string& error) {
    error.clear();
    if(fd<0 || b.data.empty() || b.offset>b.data.size() || b.data.size()>b.maxFrameBytes)
        return ioError(error,"invalid send state",EINVAL);
    if(b.offset<b.data.size()) {
        int code=0;auto n=safeWrite(fd,b.data.data()+b.offset,std::min(ioChunk,b.data.size()-b.offset),code);
        if(n<0) {
            if(code==EINTR || code==EAGAIN || code==EWOULDBLOCK) return IPCStatus::WOULD_BLOCK;
            if(code==EPIPE) {error="IPC reader closed.";return IPCStatus::CLOSED;}
            return ioError(error,"write IPC",code);
        }
        if(n==0) return ioError(error,"zero-byte IPC write",EIO);
        b.offset+=static_cast<std::size_t>(n);
    }
    if(b.offset<b.data.size()) return IPCStatus::WOULD_BLOCK;
    b.data.clear();b.offset=0;return IPCStatus::SUCCESS;
}
IPCStatus receiveMessage(int fd,IPCBuffer& b,IPCMessage& m,std::string& error) {
    error.clear();
    if(fd<0 || b.offset || b.maxFrameBytes<headerSize || b.data.size()>b.maxFrameBytes)
        return ioError(error,"invalid receive state",EINVAL);
    std::size_t target=headerSize;
    auto parseHeader=[&]() {
        Reader r{b.data};auto n=r.u();
        if(!r.ok || n>b.maxFrameBytes-headerSize || n>std::string{}.max_size()-headerSize ||
            !validType(static_cast<unsigned char>(b.data[8]))) return false;
        target=headerSize+static_cast<std::size_t>(n);
        return b.data.size()<=target;
    };
    if(b.data.size()>=headerSize && !parseHeader()) {error="Invalid IPC header or oversized frame.";return IPCStatus::ERROR;}
    char block[ioChunk];
    // Never consume bytes from the next frame. Limit work to one bounded read.
    if(b.data.size()<target) {
        auto n=::read(fd,block,std::min(sizeof(block),target-b.data.size()));
        if(n<0) {
            if(errno==EINTR || errno==EAGAIN || errno==EWOULDBLOCK) return IPCStatus::WOULD_BLOCK;
            return ioError(error,"read IPC",errno);
        }
        if(n==0) {
            if(b.data.empty()) return IPCStatus::CLOSED;
            error="IPC channel closed mid-frame.";return IPCStatus::ERROR;
        }
        b.data.append(block,static_cast<std::size_t>(n));
    }
    if(b.data.size()<headerSize) return IPCStatus::WOULD_BLOCK;
    if(!parseHeader()) {error="Invalid IPC header or oversized frame.";return IPCStatus::ERROR;}
    if(b.data.size()<target) return IPCStatus::WOULD_BLOCK;
    m.type=static_cast<MessageType>(static_cast<unsigned char>(b.data[8]));
    m.payload=b.data.substr(headerSize);b.data.clear();return IPCStatus::SUCCESS;
}
}
