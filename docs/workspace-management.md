# TECH-23 — Submission workspace management

Each validated job receives its own directory beneath `JudgeConfig::workspaceRoot`
(default: `workspaces`). The directory name is generated from the validated job
ID, creator PID and an atomic sequence. Existing directories are never reused.

```text
workspaces/
  <job-id>-ws-<pid>-<sequence>/
    source.cpp
    judgebox_submission   (created by the compiler)
```

The directory is created with mode 0700, and the copied source with mode 0600.
The source size is limited by `maxSourceBytes`. Test input and expected output
remain in the trusted Job record; neither is written by this module. The
executable name matches the existing US-05 compiler contract.

## Lifecycle and integration

1. Create and validate the Job using TECH-19.
2. In the evaluation owner process, call
   `initializeWorkspace(job, config, error)`. This creates the private
   directory, copies the source and sets `job.workspacePath` and
   `job.sourcePath`. Alternatively, call `createWorkspace` followed by
   `prepareSourceFile`. Do not start managed processes before preparation.
3. Pass the updated job to `compile(job, config)`. The compiler writes
   `WORKSPACE_EXECUTABLE_NAME` inside the workspace. The execution engine can
   use the returned executable path; `workspaceExecutablePath` exposes the
   same planned path.
4. Complete evaluation. The process owner must terminate the relevant process
   groups and collect all direct child statuses through their designated
   reaper before requesting removal.
5. Use `removeWorkspaceAfterReaping(job, config, children, groupsTerminated,
   error)` with the TECH-16 ManagedChild records. This function can be the
   workspace callback for `cleanup_resources`. If the owner has independently
   established completion, use `removeWorkspace(job, config,
   WorkspaceProcessState::AllProcessesTerminated, error)`. If no compiler or
   execution process was launched, use `NoProcessesStarted`.
   The original overload with no completion evidence always refuses cleanup.

The creator must perform preparation and cleanup in the same evaluation
process. Job status alone does not establish process termination.
The completion state/group flag is a trusted caller assertion; the module
does not independently discover descendants or validate whether supplied child
records are exhaustive. A worker crash can leave a workspace behind; recovery
by a separate daemon requires an explicit ownership-transfer or recovery
protocol. Do not delete unregistered directories automatically.

## Filesystem safety and limitations

- Accept only alphanumeric, underscore and hyphen submission IDs, at most
  96 characters. Reject caller-provided workspace paths and parent traversal.
- Open root path components and the registered workspace without following
  symbolic links. Require a root owned by the effective user and not writable
  by group or other users.
- Keep directory descriptors and device/inode identities until cleanup; verify
  the job ID, creator process, root and workspace identity before removing.
- Use exclusive source creation and no-follow file opens. A copy failure
  triggers rollback of the owned partial workspace.
- Delete entries relative to verified directory descriptors; unlink symbolic
  links without visiting their destinations and refuse different-device subdirs.
  Report failures instead of removing a replacement directory.
- This provides ordinary file separation, not a security sandbox for hostile
  code running with the same UID or access to other processes/files.
  Use only controlled submissions until proper execution isolation is available.

## Verification

Run from the repository root:

```bash
make
make check
make test-workspace
make test
```

The dedicated suite covers three concurrently initialized jobs, identical
source filenames, private permissions, missing/oversized/symlink source
rollback, traversal, root and workspace replacement rejection, preservation
of unrelated files, real compilation success and failure, reaper callback
integration, premature cleanup rejection, and 100 create/remove cycles.

The execution-engine and worker lifecycle integration must be connected when
their implementations are available in develop. The smoke test proves cleanup
after a controlled child has been killed and reaped, not an end-to-end
execution timeout through the judge daemon. Docker and CI results must be
recorded separately.
