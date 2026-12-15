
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
$(COMPILER_TEST): $(COMPILER_TEST_SRC)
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



rebuild:
	$(MAKE) clean
	$(MAKE) all

-include $(DEPS)
