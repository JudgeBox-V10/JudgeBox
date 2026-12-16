#ifndef JUDGEBOX_WORKSPACE_HPP
#define JUDGEBOX_WORKSPACE_HPP

#include "types.hpp"
#include "cleanup.hpp"

namespace judgebox {

    // Keep the executable convention already used by TECH-07.
    inline constexpr const char* WORKSPACE_EXECUTABLE_NAME = "judgebox_submission";
    inline constexpr const char* WORKSPACE_SOURCE_NAME = "source.cpp";

    // The trusted evaluation owner must attest there are no active managed
    // children/descendants before removal. JobStatus alone is not proof.
    enum class WorkspaceProcessState {
        ActiveOrUnknown,
        NoProcessesStarted,
        AllProcessesTerminated
    };

    // Workspaces are owned by the process that creates them. Keep creation,
    // preparation, evaluation and cleanup in that same evaluation owner.
    bool createWorkspace(Job& job, const JudgeConfig& config, std::string& errorMessage);
    bool prepareSourceFile(Job& job, std::string& errorMessage);
    bool initializeWorkspace(Job& job, const JudgeConfig& config, std::string& errorMessage);
    std::optional<std::string> workspaceExecutablePath(const Job& job, std::string& errorMessage);

    // Original architecture declaration is retained but fails closed:
    // it does not supply the required process-completion evidence.
    bool removeWorkspace(const Job& job, const JudgeConfig& config, std::string& errorMessage);
    bool removeWorkspace(const Job& job, const JudgeConfig& config,
                         WorkspaceProcessState state, std::string& errorMessage);

    // TECH-16 integration: all supplied children must have terminal wait
    // statuses collected by their designated reaper. The owner must also
    // confirm that managed process groups no longer contain active processes.
    bool removeWorkspaceAfterReaping(const Job& job, const JudgeConfig& config,
                                     const std::vector<ManagedChild*>& children,
                                     bool processGroupsTerminated,
                                     std::string& errorMessage);

}

#endif
