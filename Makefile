
CXX := g++

CXXFLAGS := -std=c++17 -Wall -Wextra -g -pthread
CPPFLAGS := -Iinclude
DEPFLAGS := -MMD -MP
LDLIBS := -pthread

TARGET := judgebox
BUILD_DIR := build

# Main application
SRC := src/main.cpp

# All source files for compilation checks
ALL_SRC := $(wildcard src/*.cpp)

OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(SRC))
ALL_OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(ALL_SRC))
DEPS := $(ALL_OBJ:.o=.d)

# US-05 compiler tests
COMPILER_TEST := $(BUILD_DIR)/compiler_test
COMPILER_TEST_SRC := tests/compiler_test.cpp src/compiler.cpp

# Existing process status tests
PROCESS_STATUS_TEST := $(BUILD_DIR)/test_process_status

.PHONY: all run clean check test rebuild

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

# Build US-05 compiler tests
$(COMPILER_TEST): $(COMPILER_TEST_SRC) include/compiler.hpp include/types.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(COMPILER_TEST_SRC) $(LDLIBS) -o $@

# Build process status tests
$(PROCESS_STATUS_TEST): tests/test_process_status.cpp src/process_status.cpp include/process_status.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_process_status.cpp src/process_status.cpp $(LDLIBS) -o $@

# Run both test suites
test: $(COMPILER_TEST) $(PROCESS_STATUS_TEST)
	./$(COMPILER_TEST)
	./$(PROCESS_STATUS_TEST)

clean:
	rm -rf $(BUILD_DIR) $(TARGET)


rebuild:
	$(MAKE) clean
	$(MAKE) all

-include $(DEPS)


# Run both test suites
.PHONY: test-compiler test-process-status

test: test-compiler test-process-status

test-compiler: $(COMPILER_TEST)
	timeout 180s ./$(COMPILER_TEST)

test-process-status: $(PROCESS_STATUS_TEST)
	./$(PROCESS_STATUS_TEST)

# TECH-03 watchdog and timeout tests
.PHONY: test-watchdog test-timeout test-limits

test: test-watchdog test-timeout test-limits

test-watchdog: $(BUILD_DIR)/test_watchdog
	timeout 15s ./$(BUILD_DIR)/test_watchdog

$(BUILD_DIR)/test_watchdog: tests/test_watchdog.cpp src/watchdog.cpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $^ $(LDLIBS) -o $@

test-timeout: $(BUILD_DIR)/test_timeout
	timeout 15s ./$(BUILD_DIR)/test_timeout

$(BUILD_DIR)/test_timeout: tests/test_timeout.cpp src/watchdog.cpp src/process_control.cpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $^ $(LDLIBS) -o $@

# TECH-04 resource limits tests
test-limits: $(BUILD_DIR)/test_limits
	timeout 15s ./$(BUILD_DIR)/test_limits

$(BUILD_DIR)/test_limits: tests/test_limits.cpp src/limits.cpp src/watchdog.cpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $^ $(LDLIBS) -o $@
