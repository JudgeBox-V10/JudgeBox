ARG BASE_IMAGE=ubuntu:24.04
FROM ${BASE_IMAGE}

ENV DEBIAN_FRONTEND=noninteractive

# Install C++ compilation and testing tools
RUN set -e; \
    for attempt in 1 2 3; do \
        rm -rf /var/lib/apt/lists/*; \
        if apt-get -o Acquire::Retries=3 \
                   -o APT::Update::Error-Mode=any update && \
           apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
               build-essential \
               g++ \
               make \
               procps \
               valgrind \
               gdb \
               strace \
               ca-certificates; then \
            rm -rf /var/lib/apt/lists/*; \
            exit 0; \
        fi; \
        echo "Package installation attempt $attempt failed."; \
        if [ "$attempt" -lt 3 ]; then \
            sleep 30; \
        fi; \
    done; \
    exit 1

# Create a non-root user and required runtime directories
ARG JUDGE_SOCKET_GID=10001
RUN groupadd --gid ${JUDGE_SOCKET_GID} judgebox && \
    useradd --uid 10001 --gid judgebox --create-home \
    --shell /bin/bash judgebox && \
    mkdir -p /app/runtime /app/submissions && \
    mkdir -p /run/judgebox && \
    chown judgebox:judgebox /run/judgebox && chmod 2750 /run/judgebox && \
    chown -R judgebox:judgebox /app

# Set project working directory
WORKDIR /app

# Copy JudgeBox project files
COPY --chown=judgebox:judgebox . .

# Run the application as a non-root user
USER judgebox

# Build using the existing Makefile
RUN make

# Start JudgeBox
CMD ["./judgebox"]
