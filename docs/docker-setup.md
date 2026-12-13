# JudgeBox Docker Setup

## 1. Overview

JudgeBox uses an Ubuntu-based Docker development
environment to provide consistent tools for building,
testing and debugging the standalone C++ OS core.

The container includes:

- Ubuntu 24.04 LTS
- G++ with C++17 support
- GNU Make
- Procps
- Valgrind
- GDB
- Strace

The Docker environment uses the existing JudgeBox
Makefile and is compatible with the TECH-01 architecture.

## 2. Prerequisites

Install Docker Desktop or Docker Engine.

For Ubuntu users, Docker Engine can be installed using:

```bash
sudo apt update
sudo apt install docker.io -y
sudo systemctl enable --now docker
```

Verify the installation:

```bash
docker --version
sudo docker info
sudo docker run --rm hello-world
```

Linux users may need to prefix Docker commands with
sudo depending on their Docker permissions.

## 3. Build the Docker Image

Run from the repository root:

```bash
docker build -t judgebox-core:dev .
```

Verify that the image exists:

```bash
docker images
```

## 4. Run JudgeBox

```bash
docker run --rm -it judgebox-core:dev
```

Expected output during the architecture stage:

```text
Welcome to JudgeBox
Execution engine initialized.
```

Check the exit status:

```bash
echo $?
```

Expected exit status: 0.

## 5. Open a Development Shell

```bash
docker run --rm -it --entrypoint /bin/bash judgebox-core:dev
```

Verify the development environment:

```bash
whoami
pwd
cat /etc/os-release
g++ --version
make --version
valgrind --version
gdb --version
strace -V
ps aux
```

Expected user: judgebox
Expected working directory: /app
Expected operating system: Ubuntu 24.04 LTS

Some debugging operations may be restricted by
Docker's default security policies.

Changes made inside a temporary container are
discarded when the container is removed.

## 6. Build and Check the OS Core

Inside the container:

```bash
make clean
make
make check
./judgebox
```

The make command builds the current executable.

The make check command compiles all available
OS-core source files individually to detect
compilation errors during module development.

## 7. Runtime Directories

The Docker image creates:

- /app/runtime
- /app/submissions

Verify their permissions:

```bash
ls -ld runtime submissions
touch runtime/test.txt
touch submissions/test.txt
```

Both directories must be writable by the
non-root judgebox user.

## 8. Resource-Limited Execution

Example:

```bash
docker run --rm --memory=256m --cpus=1 judgebox-core:dev
```

These restrictions apply to the entire container,
including the judge daemon and its child processes.

Individual submission-level CPU, memory and
execution limits must also be implemented by
the OS core.

## 9. Security

- The container runs as the non-root user judgebox.
- Do not use privileged container mode.
- Do not mount the host Docker socket.
- Do not include credentials or sensitive files.
- Use controlled test submissions during development.
- Docker alone is not a complete security boundary
  for untrusted programs.
- Additional submission isolation is required
  before public deployment.

Verify non-root execution:

```bash
docker run --rm --entrypoint id judgebox-core:dev
```

Expected UID and GID: 10001.

## 10. Shutdown

The container exits when the JudgeBox process finishes.

For an interactive development shell, use:

```bash
exit
```

The --rm option automatically removes the stopped
container without deleting the Docker image.

## 11. Acceptance Testing

| Test | Expected Result |
|---|---|
| Docker image build | Successful build |
| Container execution | JudgeBox starts successfully |
| Exit status | 0 |
| Non-root execution | UID 10001 |
| Development tools | Available |
| Runtime directories | Writable |
| make clean | Build artifacts removed |
| make | Successful compilation |
| make check | All current modules compile |

Further integration testing will cover:

- C++ submission compilation.
- Submission evaluation.
- Process creation and cleanup.
- Inter-process communication.
- Worker pool management.
- Timeout enforcement.
- Resource limit enforcement.
- Valgrind memory analysis.

These tests depend on the corresponding OS-core
modules being implemented.

## 12. Reproducibility

Team members can create a consistent development
environment by cloning the repository, installing
Docker and following the documented commands.

Exact package versions may change because the base
image and installed packages are not fully pinned.
