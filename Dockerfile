
# Install C++ compilation and testing tools with retries
RUN set -eu; \
    for attempt in 1 2 3; do \
        rm -rf /var/lib/apt/lists/*; \
        if apt-get -o Acquire::Retries=3 update && \
           apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
               build-essential \
               g++ \
               make \
               procps \
               valgrind \
               gdb \
               strace \
               ca-certificates; then \
            break; \
        fi; \
        if [ "$attempt" -eq 3 ]; then \
            echo "Package installation failed after 3 attempts."; \
            exit 1; \
        fi; \
        sleep 5; \
    done; \
    rm -rf /var/lib/apt/lists/*

