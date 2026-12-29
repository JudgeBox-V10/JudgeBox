# JudgeBox
OS-base concurrent code judging and execution system


## Architecture

For information about the OS core, module responsibilities,
process architecture and communication design, see the
[Architecture Documentation](docs/architecture.md).

For a full local deployment with Docker Compose, see the
[Docker Compose Deployment Guide](docs/deployment-docker-compose.md).

## Build Instructions

Build JudgeBox:

    make

Compile all existing modules:

    make check

Run JudgeBox:

    make run

Clean generated files:

    make clean
