CXX := g++

CXXFLAGS := -std=c++17 -Wall -Wextra -g -pthread

CPPFLAGS := -Iinclude

DEPFLAGS := -MMD -MP

LDLIBS := -pthread

TARGET := judgebox

BUILD_DIR := build

# Temporary architecture-stage executable
SRC := src/main.cpp

# All modules for compilation checks
ALL_SRC := $(wildcard src/*.cpp)

OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(SRC))

ALL_OBJ := $(patsubst src/%.cpp,$(BUILD_DIR)/%.o,$(ALL_SRC))

DEPS := $(ALL_OBJ:.o=.d)

.PHONY: all run clean check rebuild

all: $(TARGET)

$(TARGET): $(OBJ)
	$(CXX) $(OBJ) $(LDLIBS) -o $@

$(BUILD_DIR)/%.o: src/%.cpp
	mkdir -p $(dir $@)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) $(DEPFLAGS) -c $< -o $@

check: $(ALL_OBJ)
	@echo "All source files compiled successfully."

run: $(TARGET)
	./$(TARGET)

clean:
	rm -rf $(BUILD_DIR) $(TARGET)

rebuild:
	$(MAKE) clean
	$(MAKE) all

-include $(DEPS)

.PHONY: test

test: $(BUILD_DIR)/test_process_status
	./$(BUILD_DIR)/test_process_status

$(BUILD_DIR)/test_process_status: tests/test_process_status.cpp src/process_status.cpp include/process_status.hpp
	mkdir -p $(BUILD_DIR)
	$(CXX) $(CPPFLAGS) $(CXXFLAGS) tests/test_process_status.cpp src/process_status.cpp $(LDLIBS) -o $@
