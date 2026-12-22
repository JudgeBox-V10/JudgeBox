CXX := g++

CXXFLAGS := -std=c++17 -Wall -Wextra -g -pthread
CPPFLAGS := -Iinclude
DEPFLAGS := -MMD -MP
LDLIBS := -pthread

TARGET := judgebox
BUILD_DIR := build

# All source files for compilation checks
ALL_SRC := $(wildcard src/*.cpp)

# Link the complete OS core by default.
SRC := $(ALL_SRC)

OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(SRC))
ALL_OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(ALL_SRC))
DEPS := $(ALL_OBJ:.o=.d)

# Test executables
COMPILER_TEST := $(BUILD_DIR)/compiler_test
PROCESS_STATUS_TEST := $(BUILD_DIR)/test_process_status
WATCHDOG_TEST := $(BUILD_DIR)/test_watchdog
TIMEOUT_TEST := $(BUILD_DIR)/test_timeout
LIMITS_TEST := $(BUILD_DIR)/test_limits
COMPARATOR_TEST := $(BUILD_DIR)/test_comparator

COMPILER_TEST_SRC := tests/compiler_test.cpp src/compiler.cpp

.PHONY: all run clean check rebuild test \
        test-compiler test-process-status \
        test-watchdog test-timeout test-limits \
        test-comparator

# Build main application
all: $(TARGET)

$(TARGET): $(OBJ)
	$(CXX) $(OBJ) $(LDLIBS) -o $@

$(BUILD_DIR)/%.o: src/%.cpp
	mkdir -p $(dir $@)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(DEPFLAGS) -c $< -o $@

# Compile all OS core modules
check: $(ALL_OBJ)
	@echo "All source files compiled successfully."

run: $(TARGET)
	./$(TARGET)

# Run all test suites
test: test-compiler test-process-status test-watchdog \
      test-timeout test-limits test-comparator test-verdict
	@echo "All test suites passed successfully."

# US-05 automatic compilation tests
test-compiler: $(COMPILER_TEST)
	timeout 180s ./$(COMPILER_TEST)
$(COMPILER_TEST): $(COMPILER_TEST_SRC) include/compiler.hpp include/types.hpp include/workspace.hpp include/cleanup.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(COMPILER_TEST_SRC) $(LDLIBS) -o $@

# TECH-13 process status tests
test-process-status: $(PROCESS_STATUS_TEST)
	./$(PROCESS_STATUS_TEST)

$(PROCESS_STATUS_TEST): tests/test_process_status.cpp src/process_status.cpp include/process_status.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_process_status.cpp src/process_status.cpp $(LDLIBS) -o $@

# TECH-03 watchdog tests
test-watchdog: $(WATCHDOG_TEST)
	timeout 15s ./$(WATCHDOG_TEST)

$(WATCHDOG_TEST): tests/test_watchdog.cpp src/watchdog.cpp include/watchdog.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_watchdog.cpp src/watchdog.cpp $(LDLIBS) -o $@

# TECH-03 timeout tests
test-timeout: $(TIMEOUT_TEST)
	timeout 15s ./$(TIMEOUT_TEST)

$(TIMEOUT_TEST): tests/test_timeout.cpp src/watchdog.cpp src/process_control.cpp include/watchdog.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_timeout.cpp src/watchdog.cpp src/process_control.cpp $(LDLIBS) -o $@

# TECH-04 resource limit tests
test-limits: $(LIMITS_TEST)
	timeout 15s ./$(LIMITS_TEST)

$(LIMITS_TEST): tests/test_limits.cpp src/limits.cpp src/watchdog.cpp include/limits.hpp include/watchdog.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_limits.cpp src/limits.cpp src/watchdog.cpp $(LDLIBS) -o $@

# TECH-14 output comparator tests
test-comparator: $(COMPARATOR_TEST)
	./$(COMPARATOR_TEST)

$(COMPARATOR_TEST): tests/test_comparator.cpp src/comparator.cpp include/comparator.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_comparator.cpp src/comparator.cpp $(LDLIBS) -o $@

# Cleanup
clean:
	rm -rf $(BUILD_DIR) $(TARGET)

rebuild:
	$(MAKE) clean
	$(MAKE) all

-include $(DEPS)

# TECH-15 verdict generation tests
.PHONY: test-verdict

test: test-verdict

test-verdict: $(BUILD_DIR)/test_verdict
	./$(BUILD_DIR)/test_verdict

$(BUILD_DIR)/test_verdict: tests/test_verdict.cpp src/verdict.cpp src/comparator.cpp include/verdict.hpp include/comparator.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_verdict.cpp src/verdict.cpp src/comparator.cpp $(LDLIBS) -o $@


# TECH-18 regression tests
.PHONY: test-regression

test: test-regression

test-regression:
	bash tests/run_tests.sh

# TECH-19 submission job tests
.PHONY: test-job
test: test-job

test-job: $(BUILD_DIR)/test_job
	timeout 15s ./$(BUILD_DIR)/test_job

$(BUILD_DIR)/test_job: tests/test_job.cpp src/job.cpp src/limits.cpp src/watchdog.cpp include/job.hpp include/types.hpp include/limits.hpp include/watchdog.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_job.cpp src/job.cpp src/limits.cpp src/watchdog.cpp $(LDLIBS) -o $@

# TECH-20 FIFO submission queue tests
.PHONY: test-job-queue
test: test-job-queue

test-job-queue: $(BUILD_DIR)/test_job_queue
	timeout 15s ./$(BUILD_DIR)/test_job_queue

$(BUILD_DIR)/test_job_queue: tests/test_job_queue.cpp src/job_queue.cpp src/job.cpp src/limits.cpp src/watchdog.cpp include/job_queue.hpp include/job.hpp include/types.hpp include/limits.hpp include/watchdog.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_job_queue.cpp src/job_queue.cpp src/job.cpp src/limits.cpp src/watchdog.cpp $(LDLIBS) -o $@

# TECH-21 worker availability and FIFO dispatch tests
.PHONY: test-dispatcher
test: test-dispatcher

test-dispatcher: $(BUILD_DIR)/test_dispatcher
	timeout 15s ./$(BUILD_DIR)/test_dispatcher

DISPATCHER_TEST_SRC := tests/test_dispatcher.cpp src/dispatcher.cpp src/job_queue.cpp src/job.cpp src/limits.cpp src/watchdog.cpp
$(BUILD_DIR)/test_dispatcher: $(DISPATCHER_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(DISPATCHER_TEST_SRC) $(LDLIBS) -o $@

# TECH-22 configuration and submission lifecycle tests
.PHONY: test-config test-job-status
test: test-config test-job-status

test-config: $(BUILD_DIR)/test_config
	timeout 15s ./$(BUILD_DIR)/test_config

CONFIG_TEST_SRC := tests/test_config.cpp src/config.cpp src/job.cpp src/limits.cpp src/watchdog.cpp
$(BUILD_DIR)/test_config: $(CONFIG_TEST_SRC) $(wildcard include/*.hpp) config/judgebox.conf
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(CONFIG_TEST_SRC) $(LDLIBS) -o $@

test-job-status: $(BUILD_DIR)/test_job_status
	timeout 15s ./$(BUILD_DIR)/test_job_status

$(BUILD_DIR)/test_job_status: tests/test_job_status.cpp src/job_status.cpp include/job_status.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_job_status.cpp src/job_status.cpp $(LDLIBS) -o $@

# TECH-24 terminal command and result presentation tests
.PHONY: test-cli
test: test-cli

test-cli: $(BUILD_DIR)/test_cli $(TARGET)
	timeout 15s ./$(BUILD_DIR)/test_cli
	./$(TARGET) --help >/dev/null
	printf 'help\nconfig\nexit\n' | timeout 10s ./$(TARGET) --config config/judgebox.conf >/dev/null

CLI_TEST_SRC := tests/test_cli.cpp src/cli.cpp src/job.cpp src/job_queue.cpp src/job_status.cpp src/config.cpp src/limits.cpp src/watchdog.cpp
$(BUILD_DIR)/test_cli: $(CLI_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(CLI_TEST_SRC) $(LDLIBS) -o $@

# TECH-23 workspace creation and cleanup tests
.PHONY: test-workspace
test: test-workspace

test-workspace: $(BUILD_DIR)/test_workspace
	timeout 30s ./$(BUILD_DIR)/test_workspace

WORKSPACE_TEST_SRC := tests/test_workspace.cpp src/workspace.cpp src/compiler.cpp src/cleanup.cpp src/job.cpp src/limits.cpp src/watchdog.cpp
$(BUILD_DIR)/test_workspace: $(WORKSPACE_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(WORKSPACE_TEST_SRC) $(LDLIBS) -o $@

# TECH-02 execution engine with shared TECH-08/09 I/O interfaces
.PHONY: test-executor
test: test-executor

EXECUTOR_TEST_SRC := tests/test_executor.cpp src/executor.cpp src/pipes.cpp src/io_handler.cpp src/limits.cpp src/watchdog.cpp src/process_control.cpp src/process_status.cpp src/cleanup.cpp src/compiler.cpp src/workspace.cpp
$(BUILD_DIR)/test_executor: $(EXECUTOR_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(EXECUTOR_TEST_SRC) $(LDLIBS) -o $@

test-executor: $(BUILD_DIR)/test_executor
	timeout 60s ./$(BUILD_DIR)/test_executor

# TECH-05 persistent real worker evaluation and IPC integration
.PHONY: test-worker-pool
test: test-worker-pool

WORKER_TEST_SRC := tests/test_worker_pool.cpp src/worker_pool.cpp src/worker_ipc.cpp src/dispatcher.cpp src/dispatcher_ipc.cpp src/job_queue.cpp src/job.cpp src/config.cpp src/compiler.cpp src/executor.cpp src/pipes.cpp src/io_handler.cpp src/limits.cpp src/watchdog.cpp src/process_control.cpp src/process_status.cpp src/cleanup.cpp src/workspace.cpp src/verdict.cpp src/comparator.cpp
$(BUILD_DIR)/test_worker_pool: $(WORKER_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(WORKER_TEST_SRC) $(LDLIBS) -o $@

test-worker-pool: $(BUILD_DIR)/test_worker_pool
	timeout 120s ./$(BUILD_DIR)/test_worker_pool

# TECH-06 real daemon, signal shutdown and process-group integration
.PHONY: test-core-integration test-signal-handler
test: test-core-integration test-signal-handler

CORE_TEST_OBJ := $(filter-out $(BUILD_DIR)/main.o,$(ALL_OBJ))
$(BUILD_DIR)/test_core_integration: tests/test_core_integration.cpp $(CORE_TEST_OBJ) $(wildcard include/*.hpp)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $< $(CORE_TEST_OBJ) $(LDLIBS) -o $@

test-core-integration: $(BUILD_DIR)/test_core_integration
	timeout 90s ./$(BUILD_DIR)/test_core_integration

$(BUILD_DIR)/test_signal_handler: tests/test_signal_handler.cpp src/signal_handler.cpp include/signal_handler.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_signal_handler.cpp src/signal_handler.cpp $(LDLIBS) -o $@

test-signal-handler: $(BUILD_DIR)/test_signal_handler
	./$(BUILD_DIR)/test_signal_handler

# TECH-25 Unix socket listener and versioned JSON framing
.PHONY: test-socket test-socket-protocol test-socket-server
test: test-socket
test-socket: test-socket-protocol test-socket-server

$(BUILD_DIR)/test_socket_protocol: tests/test_socket_protocol.cpp src/socket_protocol.cpp include/socket_protocol.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_socket_protocol.cpp src/socket_protocol.cpp $(LDLIBS) -o $@

$(BUILD_DIR)/test_socket_server: tests/test_socket_server.cpp src/socket_server.cpp src/socket_protocol.cpp include/socket_server.hpp include/socket_protocol.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_socket_server.cpp src/socket_server.cpp src/socket_protocol.cpp $(LDLIBS) -o $@

test-socket-protocol: $(BUILD_DIR)/test_socket_protocol
	timeout 15s ./$(BUILD_DIR)/test_socket_protocol

test-socket-server: $(BUILD_DIR)/test_socket_server
	timeout 15s ./$(BUILD_DIR)/test_socket_server

# TECH-26 concurrent connection manager
.PHONY: test-socket-connections
test: test-socket-connections
SOCKET_CONNECTION_TEST_SRC := tests/test_socket_connections.cpp src/socket_event_loop.cpp src/socket_connection.cpp src/socket_server.cpp src/socket_protocol.cpp
$(BUILD_DIR)/test_socket_connections: $(SOCKET_CONNECTION_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(SOCKET_CONNECTION_TEST_SRC) $(LDLIBS) -o $@
test-socket-connections: $(BUILD_DIR)/test_socket_connections
	timeout 20s ./$(BUILD_DIR)/test_socket_connections

# TECH-27 socket requests through the real daemon and worker pool
.PHONY: test-socket-integration test-socket-node
test: test-socket-integration
$(BUILD_DIR)/test_socket_integration: tests/test_socket_integration.cpp $(CORE_TEST_OBJ) $(wildcard include/*.hpp)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $< $(CORE_TEST_OBJ) $(LDLIBS) -o $@
test-socket-integration: $(BUILD_DIR)/test_socket_integration
	timeout 90s ./$(BUILD_DIR)/test_socket_integration

# Optional cross-language filesystem socket smoke test (requires Node.js).
test-socket-node: $(TARGET)
	timeout 60s node tests/test_backend_core_integration.js

# TECH-27 cross-language integration independent of filesystem listener access.
.PHONY: test-socket-node-pair
$(BUILD_DIR)/test_socketpair_daemon: tests/test_socketpair_daemon.cpp $(CORE_TEST_OBJ) $(wildcard include/*.hpp)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $< $(CORE_TEST_OBJ) $(LDLIBS) -o $@
test-socket-node-pair: $(BUILD_DIR)/test_socketpair_daemon
	timeout 90s python3 tests/test_node_socketpair.py
	.PHONY: test-multi

MULTI_TEST_SRC := tests/test_multi_test_evaluator.cpp \
    $(filter-out src/main.cpp,$(wildcard src/*.cpp))

$(BUILD_DIR)/test_multi: $(MULTI_TEST_SRC) $(wildcard include/*.hpp)
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(MULTI_TEST_SRC) $(LDLIBS) -o $@

test-multi: $(BUILD_DIR)/test_multi
	timeout 60s ./$(BUILD_DIR)/test_multi

test: test-multi
