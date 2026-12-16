#include "workspace.hpp"
#include "compiler.hpp"
#include "job.hpp"
#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>

using namespace judgebox;
namespace fs = std::filesystem;

void require(bool condition, const std::string& message) {
    if (!condition) {
        std::cerr << "FAIL: " << message << '\n';
        std::exit(EXIT_FAILURE);
    }
}

struct Fixture {
    fs::path path;
    Fixture() {
        auto pattern = (fs::temp_directory_path() / "judgebox-workspace-XXXXXX").string();
        auto* result = ::mkdtemp(pattern.data());
        require(result != nullptr, "temporary fixture");
        path = result;
    }
    ~Fixture() { std::error_code ec; fs::remove_all(path, ec); }
};

void writeFile(const fs::path& path, const std::string& data) {
    std::ofstream out(path);
    out << data;
    require(static_cast<bool>(out), "write fixture");
}

std::string readFile(const fs::path& path) {
    std::ifstream in(path);
    require(static_cast<bool>(in), "read fixture");
    return {std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>()};
}

int main() {
    Fixture fixture;
    auto source = fixture.path / "source.cpp";
    auto other = fixture.path / "other";
    fs::create_directory(other);
    writeFile(source, "int main() { return 0; }\n");
    writeFile(other / "source.cpp", "int main() { return 1; }\n");
    writeFile(other / "sentinel", "keep");
    JudgeConfig config;
    config.workspaceRoot = (fixture.path / "workspaces").string();
    std::string error;
    auto newJob = [&](const fs::path& file) {
        Job input;
        input.sourcePath = file.string();
        input.expectedOutput = "";
        input.limits = config.defaultLimits;
        auto job = createJob(input, config, error);
        require(job.has_value(), "create job: " + error);
        return *job;
    };
    auto init = [&](Job& job) {
        require(initializeWorkspace(job, config, error), "initialize workspace: " + error);
    };
    auto cleanup = [&](const Job& job) {
        require(removeWorkspace(job, config, WorkspaceProcessState::NoProcessesStarted, error),
                "cleanup: " + error);
        require(!fs::exists(job.workspacePath), "workspace removed");
    };
    Job a = newJob(source), b = newJob(other / "source.cpp"), c = newJob(source);
    bool success[3]{};
    std::string errors[3];
    Job* jobs[]{&a,&b,&c};
    std::thread threads[3];
    for (int i = 0; i < 3; ++i)
        threads[i] = std::thread([&, i] { success[i] = initializeWorkspace(*jobs[i], config, errors[i]); });
    for (auto& thread : threads) thread.join();
    for (int i = 0; i < 3; ++i) require(success[i], errors[i]);
    require(a.workspacePath != b.workspacePath && a.workspacePath != c.workspacePath &&
            b.workspacePath != c.workspacePath, "unique concurrent workspaces");
    require(readFile(a.sourcePath) == readFile(source) &&
            readFile(b.sourcePath) == readFile(other / "source.cpp"), "source copying");
    struct stat info {};
    require(::stat(a.workspacePath.c_str(), &info) == 0 && (info.st_mode & 0777) == 0700,
            "private workspace");
    require(::stat(a.sourcePath.c_str(), &info) == 0 && (info.st_mode & 0777) == 0600,
            "private source");
    require(std::distance(fs::directory_iterator(a.workspacePath), fs::directory_iterator{}) == 1,
            "no expected output file stored");
    auto executable = workspaceExecutablePath(a, error);
    require(executable && *executable == (fs::path(a.workspacePath) / "judgebox_submission").string(),
            "compiler executable path");
    std::cout << "PASS: concurrent workspaces, copied source, private permissions\n";

    Job forged = a;
    forged.workspacePath = b.workspacePath;
    require(!removeWorkspace(forged, config, WorkspaceProcessState::NoProcessesStarted, error),
            "reject another job's directory");
    forged.workspacePath = other.string();
    require(!removeWorkspace(forged, config, WorkspaceProcessState::NoProcessesStarted, error),
            "reject outside root");
    require(!removeWorkspace(a, config, error), "no cleanup without evidence");
    require(!removeWorkspace(a, config, WorkspaceProcessState::ActiveOrUnknown, error),
            "reject active cleanup");
    auto duplicate = a;
    duplicate.workspacePath.clear();
    require(!createWorkspace(duplicate, config, error), "reject duplicate active workspace");
    Job bad = newJob(source);
    bad.id = "../escape";
    require(!createWorkspace(bad, config, error), "reject traversal");
    bad = newJob(source);
    auto invalidConfig = config;
    invalidConfig.workspaceRoot = source.string();
    require(!createWorkspace(bad, invalidConfig, error), "reject regular file root");
    invalidConfig.workspaceRoot = (fixture.path / "workspaces/../other").string();
    require(!createWorkspace(bad, invalidConfig, error), "reject root traversal");
    fs::create_directory_symlink(other, fixture.path / "linked-root");
    invalidConfig.workspaceRoot = (fixture.path / "linked-root").string();
    require(!createWorkspace(bad, invalidConfig, error), "reject symlink root");

    auto original = fs::path(b.workspacePath);
    auto moved = original.string() + "-moved";
    fs::rename(original, moved);
    fs::create_directory_symlink(other, original);
    require(!removeWorkspace(b, config, WorkspaceProcessState::NoProcessesStarted, error),
            "reject replaced workspace symlink");
    fs::remove(original);
    fs::create_directory(original);
    require(!removeWorkspace(b, config, WorkspaceProcessState::NoProcessesStarted, error),
            "reject replaced workspace directory");
    fs::remove(original);
    fs::rename(moved, original);
    fs::create_directory_symlink(other, original / "outside");
    fs::create_directories(original / "nested" / "deep");
    writeFile(original / "nested" / "deep" / "file", "data");
    cleanup(b);
    require(fs::exists(a.workspacePath) && fs::exists(c.workspacePath) &&
            readFile(other / "sentinel") == "keep", "unrelated data preserved");
    std::cout << "PASS: ownership, path traversal, symlinks, unrelated data\n";

    auto before = std::distance(fs::directory_iterator(config.workspaceRoot), fs::directory_iterator{});
    auto missing = newJob(source);
    missing.sourcePath = (fixture.path / "missing.cpp").string();
    require(!initializeWorkspace(missing, config, error) && missing.workspacePath.empty(),
            "missing source rolls back");
    auto linked = newJob(source);
    fs::create_symlink(source, fixture.path / "linked.cpp");
    linked.sourcePath = (fixture.path / "linked.cpp").string();
    require(!initializeWorkspace(linked, config, error) && linked.workspacePath.empty(),
            "symlink source rolls back");
    auto oversized = newJob(source);
    auto small = config;
    small.maxSourceBytes = 1;
    require(!initializeWorkspace(oversized, small, error) && oversized.workspacePath.empty(),
            "oversized source rolls back");
    require(before == std::distance(fs::directory_iterator(config.workspaceRoot), fs::directory_iterator{}),
            "no partial workspace remains");
    std::cout << "PASS: partial initialization rollback\n";

    auto compiled = compile(a, config);
    require(compiled.status == CompilationStatus::SUCCESS && compiled.executablePath == *executable &&
            fs::exists(*executable), "real compiler uses workspace");
    require(removeWorkspace(a, config, WorkspaceProcessState::AllProcessesTerminated, error),
            "successful compilation cleanup");
    auto invalid = fixture.path / "invalid.cpp";
    writeFile(invalid, "int main( {\n");
    Job failed = newJob(invalid);
    init(failed);
    require(compile(failed, config).status == CompilationStatus::COMPILE_ERROR,
            "real compilation failure");
    require(removeWorkspace(failed, config, WorkspaceProcessState::AllProcessesTerminated, error),
            "compilation failure cleanup");
    std::cout << "PASS: compiler integration and successful/failed compilation cleanup\n";

    pid_t pid = ::fork();
    require(pid >= 0, "fork controlled child");
    if (pid == 0) { for (;;) ::pause(); }
    ManagedChild child(pid);
    CleanupResources resources;
    auto callback = [&] { return removeWorkspaceAfterReaping(c, config, {&child}, true, error); };
    require(!cleanup_resources(resources, callback).succeeded && fs::exists(c.workspacePath),
            "cleanup callback refuses active child");
    require(::kill(pid, SIGKILL) == 0, "terminate controlled child");
    require(reap_child(child, ReapMode::Blocking).status == ReapStatus::Reaped, "reap child");
    require(!removeWorkspaceAfterReaping(c, config, {&child}, false, error),
            "reject unconfirmed group completion");
    require(cleanup_resources(resources, callback).succeeded && !fs::exists(c.workspacePath),
            "cleanup callback after termination and reaping");
    std::cout << "PASS: active-child rejection and reaping integration\n";

    for (int i = 0; i < 100; ++i) {
        auto job = newJob(source);
        init(job);
        cleanup(job);
    }
    require(fs::is_empty(config.workspaceRoot), "no remaining workspaces");
    std::cout << "PASS: 100 repeated create/remove cycles\nAll workspace tests passed.\n";
}
