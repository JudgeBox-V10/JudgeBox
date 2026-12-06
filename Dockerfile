FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

# Install C++ compilation and testing tools
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    g++ \
    make \
    procps \
    valgrind \
    gdb \
    strace \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Create a non-root user and required runtime directories
RUN groupadd --gid 10001 judgebox && \
    useradd --uid 10001 --gid judgebox --create-home \
    --shell /bin/bash judgebox && \
    mkdir -p /app/runtime /app/submissions && \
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
