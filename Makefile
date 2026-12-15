
CXX = g++
CXXFLAGS = -std=c++17 -Wall -Wextra -pthread -Iinclude

SRC = $(wildcard src/*.cpp)
TARGET = judgebox

TEST_TARGET = compiler_test
TEST_SRC = tests/compiler_test.cpp src/compiler.cpp

.PHONY: all run clean check test

# Build the main application
all: $(TARGET)

$(TARGET): $(SRC)
	$(CXX) $(CXXFLAGS) $(SRC) -o $(TARGET)

# Run the main application
run: $(TARGET)
	./$(TARGET)

# Build the compiler test executable
$(TEST_TARGET): $(TEST_SRC)
	$(CXX) $(CXXFLAGS) $(TEST_SRC) -o $(TEST_TARGET)

# Build and execute compiler tests
check: $(TEST_TARGET)
	./$(TEST_TARGET)

# Alias for check
test: check

# Remove generated executables
clean:
	rm -f $(TARGET) $(TEST_TARGET)

