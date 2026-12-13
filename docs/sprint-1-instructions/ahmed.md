# Sprint 1 — Ahmed Majid

## 1. Sprint Information

| Field | Details |
|---|---|
| Role | OS Core and Infrastructure Developer |
| Duration | 2–8 December 2026 |
| Technical Tasks | 6 |
| Story Points | 24 |
| Estimated Hours | 20 |

## 2. Your Responsibility

You are responsible for compiling submitted programs,
transferring data between processes and establishing
the development environment.

Your modules will allow JudgeBox to communicate with
running programs and worker processes.

You are also responsible for Docker and automated
build verification.

## 3. Task Priorities

| Order | Issue | Task | Hours |
|---:|---|---|---:|
| 1 | TECH-11 | Docker Environment | 2 |
| 2 | TECH-12 | GitHub Actions CI | 2 |
| 3 | TECH-07 | Compilation Engine | 5 |
| 4 | TECH-08 | Input and Output Pipes | 4 |
| 5 | TECH-09 | Non-blocking I/O | 3 |
| 6 | TECH-10 | Worker IPC | 4 |

## 4. Getting Started

Use Ubuntu or a suitable Linux environment.

Install the required tools:

```bash
sudo apt update
sudo apt install git g++ make valgrind
```

Clone and build the repository:

```bash
git clone https://github.com/JudgeBox-V10/JudgeBox.git
cd JudgeBox
git switch develop
git pull origin develop
make
```

Install Docker Engine or use an existing working
Docker Desktop environment.

If the repository is already cloned, skip the clone step.

Create an issue-specific branch from develop before
starting each task.

Start with TECH-11 and TECH-12 because they do not
require the other OS modules to be completed.

## 5. Implementation Instructions

### TECH-11 — Docker Environment

Create a consistent Linux development environment
that every team member can use.

What to do:

- Create a Dockerfile using Ubuntu as the base image.
- Install g++, Make and Valgrind inside the image.
- Copy the required project files into the image.
- Configure the project build.
- Verify that the existing project runs inside Docker.
- Document the Docker build and run commands.

Do not use privileged containers or expose the Docker
socket to submitted programs.

Expected files:

- Dockerfile
- .dockerignore
- docs/docker-setup.md

Testing:

- Build the Docker image successfully.
- Run make inside the container.
- Verify that the project executable runs.

### TECH-12 — GitHub Actions CI

Automatically check whether the project builds when
team members submit changes.

What to do:

- Create a GitHub Actions workflow.
- Configure a Linux build environment.
- Run the workflow on pull requests.
- Build the project using make.
- Add make test when automated tests become available.
- Add Docker build verification.
- Ensure failed builds are reported correctly.

Expected files:

- .github/workflows/ci.yml
- docs/ci.md

Testing:

- Verify a successful workflow run.
- Verify that a deliberately failing build fails CI.
- Confirm that pull requests trigger the workflow.

### TECH-07 — Compilation Engine

Develop the module that converts submitted C++ source
code into an executable program.

What to do:

- Receive the source file and workspace information.
- Create a compiler child process using fork().
- Execute g++ using execve().
- Pass compiler arguments without using a shell.
- Generate the executable inside the job workspace.
- Capture compiler diagnostic messages.
- Detect compilation success and failure.
- Integrate the compiler timeout mechanism.
- Ensure the compiler process is reaped.

Coordinate the compiler interface with Emaan before
implementing the final module.

Expected files:

- src/compiler.cpp
- include/compiler.hpp
- tests/test_compiler.cpp

Testing:

- Compile a valid C++ program.
- Compile a program containing syntax errors.
- Test missing source files.
- Distinguish compiler invocation failure from
  ordinary compilation errors.

### TECH-08 — Input and Output Pipes

Allow JudgeBox to provide input to submitted programs
and capture their output.

Create three separate pipes for:

- Standard input.
- Standard output.
- Standard error.

What to do:

- Create the required pipes before fork().
- Redirect child streams using dup2().
- Close unused pipe ends in both processes.
- Send input from the parent to the child.
- Capture output from the child.
- Keep standard output and standard error separate.
- Handle pipe creation and redirection failures.

Start with a program that reads two integers and
prints their sum.

Expected files:

- src/pipes.cpp
- include/pipes.hpp
- tests/test_pipes.cpp

Testing:

- Verify that the child receives the correct input.
- Verify that stdout and stderr are captured separately.
- Verify that EOF is handled correctly.

### TECH-09 — Non-blocking I/O

Prevent the judge from becoming stuck while reading
or writing through pipes.

What to do:

- Configure appropriate pipe ends using fcntl().
- Use poll() to monitor multiple descriptors.
- Handle partial reads and writes.
- Handle EINTR and EAGAIN.
- Prevent pipe deadlocks.
- Enforce output capture limits.
- Handle closed pipes and early child termination.
- Coordinate timeout handling with Emaan.

Keep the submitted program's standard streams
blocking unless the agreed design requires otherwise.

Expected files:

- src/io_handler.cpp
- include/io_handler.hpp
- tests/test_io_handler.cpp

Testing:

- Test a program producing large amounts of output.
- Test a program that terminates early.
- Test a program that writes output before reading input.
- Verify that the judge does not become stuck.

### TECH-10 — Worker IPC

Allow the judge daemon and worker processes to
exchange jobs and evaluation results.

What to do:

- Create dedicated communication pipes for each worker.
- Send submission information to workers.
- Receive evaluation results from workers.
- Define a length-prefixed message format.
- Support job, result, error and shutdown messages.
- Validate message sizes and submission IDs.
- Handle incomplete messages.
- Close unnecessary inherited pipe descriptors.

Agree on the message format with Emaan and Fatima.

Use a simple mock worker before integrating the
actual worker-process pool.

Expected files:

- src/worker_ipc.cpp
- include/worker_ipc.hpp
- tests/test_worker_ipc.cpp

Testing:

- Send a job to a mock worker.
- Receive a matching evaluation result.
- Test incomplete and invalid messages.
- Verify EOF and shutdown handling.

## 6. Concepts to Revise

- fork() and execve()
- pipe(), read() and write()
- dup2() and close()
- File descriptors
- Blocking and non-blocking I/O
- fcntn() and poll()
- Inter-process communication
- Docker fundamentals
- GitHub Actions

## 7. Coordination With Other Members

| Member | Coordination Required |
|---|---|
| Emaan | Compiler interface, execution pipes and worker IPC |
| Abdul Qavi | Process status and descriptor cleanup |
| Fatima | Workspace paths, job structures and dispatch messages |

## 8. Development Rules

- Work on a separate branch for each issue.
- Use the actual GitHub issue number in branch names.
- Move an issue to In Progress when starting it.
- Commit regularly using conventional commit messages.
- Write tests for each implemented module.
- Coordinate Makefile changes with Emaan.
- Open reviewed pull requests into develop.
- Do not push directly to main or develop.
- Report blockers through the stand-up issue.
- Execute only controlled local test submissions.

## 9. Completion Checklist

- [ ] Docker environment functional.
- [ ] GitHub Actions workflow passing.
- [ ] Compilation engine functional.
- [ ] Compiler errors captured correctly.
- [ ] Standard input and output pipes functional.
- [ ] Non-blocking I/O implemented.
- [ ] Worker IPC functional.
- [ ] File descriptors closed correctly.
- [ ] Module tests passed.
- [ ] Integration with the OS core verified.
- [ ] Reviewed changes merged into main.
- [ ] Ready for the sprint demonstration.

The task order, filenames and estimated hours are
planning targets. Follow the detailed acceptance
criteria in the assigned GitHub issues.
