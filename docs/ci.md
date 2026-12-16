# JudgeBox Continuous Integration (CI)

## Overview

JudgeBox uses GitHub Actions for automated continuous integration.

The CI workflow automatically builds the OS core to detect compilation and integration problems before changes are merged.

## Workflow Location

.github/workflows/ci.yml

## Environment

- Platform: GitHub Actions
- Runner: Ubuntu 24.04
- Build system: GNU Make
- Compiler: GNU G++
- Language standard: C++17
- Container platform: Docker

## Workflow Triggers

The workflow runs on:

- Pull requests targeting main.
- Pull requests targeting develop.
- Pushes to main.
- Pushes to develop.

## Build Process

### 1. Repository Checkout

GitHub Actions checks out the repository using actions/checkout.

### 2. Install Dependencies

The workflow installs the required C++ development tools using build-essential.

### 3. Clean Previous Build

The workflow executes:

make clean

### 4. Compile JudgeBox

The OS core is compiled using:

make

Compilation failures automatically fail the workflow.

### 5. Verify Executable

The workflow checks whether the judgebox executable was generated successfully.

### 6. Automated Tests

If a test target exists in the Makefile, the workflow executes:

make test

If the target is unavailable, the test stage is skipped with an explanatory message.

Once automated OS-core tests are introduced, failures will fail the workflow.

### 7. Docker Image Verification

If a Dockerfile exists, the workflow executes:

docker build -t judgebox-core:ci .

Docker build failures automatically fail the workflow.

If the Dockerfile is unavailable, this stage is skipped.

## Permissions and Security

The workflow uses minimum repository permissions:

- contents: read

No credentials or secrets are committed to the repository.

## Failure Handling

The workflow automatically reports failures involving:

- Repository checkout.
- Dependency installation.
- Compilation.
- Executable generation.
- Automated tests.
- Docker image building.

Build logs are available in the GitHub Actions run.

## Branch Protection

The successful CI status check should be configured as a required status check in repository branch protection settings.

This prevents merging when the required check fails, provided the repository's protection rules enforce it.

## Verification

The workflow should be verified using:

- A successful pull request build.
- A controlled compilation failure on a temporary branch.
- Automated test success and failure once tests exist.
- Docker build success and failure once the Dockerfile is available.

## Troubleshooting

### Compilation Failure

Inspect the GitHub Actions build logs and verify the Makefile and source files.

### Missing Test Target

Ensure the Makefile contains a test target before expecting automated tests to execute.

### Docker Build Failure

Verify that the Dockerfile and required build dependencies are available.

### Workflow Failure

Open the failed GitHub Actions run and inspect the step that reported the error.

## Maintenance

Update the workflow when new OS-core modules, automated tests, or Docker configurations become available.
