# JudgeBox Docker Setup

## 1. Overview

JudgeBox uses an Ubuntu-based Docker environment to provide consistent tools for building and testing the standalone C++ OS core.

The container includes:
- Ubuntu 24.04 LTS
- G++ with C++17 support
- GNU Make
- Procps
- Valgrind
- GDB
- Strace

The OS core is built using the existing project Makefile.

## 2. Prerequisites

Install Docker Desktop and ensure Docker Engine is running.

Verify the installation:

```bash
docker --version
docker info
```

## 3. Build the Docker Image

Run from the repository root:

```bash
docker build -t judgebox-core:dev .
```

## 4. Run JudgeBox

```bash
docker run --rm -it judgebox-core:dev
```

## 5. Open a Development Shell

```bash
docker run --rm -it --entrypoint /bin/bash judgebox-core:dev
```

Check installed tools:

```bash
g++ --version
make --version
valgrind --version
ps aux
```

## 6. Rebuild the OS Core

Inside the container:

```bash
make clean
make
./judgebox
```

## 7. Runtime Directories

The Docker image creates:
- `/app/runtime`
- `/app/submissions`

## 8. Resource-Limited Execution

Example:

```bash
docker run --rm --memory=256m --cpus=1 judgebox-core:dev
```

Application-level CPU and memory limits must also be implemented by the OS core.

## 9. Security

- The container runs as the non-root user `judgebox`.
- Do not use privileged container mode.
- Do not mount the host Docker socket.
- Do not include credentials or sensitive environment variables in the image.
- Docker alone is not a complete security boundary for untrusted programs.
- Use controlled test submissions during development.

## 10. Shutdown

The container exits when the JudgeBox process finishes. Press `Ctrl + C` to stop an interactive container.

## 11. Testing and Integration

Further testing should cover:
- C++ submission compilation.
- Sample submission evaluation.
- Process creation and cleanup.
- Inter-process communication.
- Timeout enforcement.
- Valgrind memory analysis.

These tests depend on the corresponding OS-core modules being implemented.

## 12. Reproducibility

Another team member can reproduce the environment by cloning the repository, installing Docker Desktop and following the build and run commands above.