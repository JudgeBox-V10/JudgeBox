CXX = g++
CXXFLAGS = -std=c++17 -Wall -Wextra -pthread -Iinclude

SRC = $(wildcard src/*.cpp)
TARGET = judgebox

.PHONY: all run clean

all: $(TARGET)

$(TARGET): $(SRC)
	$(CXX) $(CXXFLAGS) $(SRC) -o $(TARGET)

run: $(TARGET)
  ./$(TARGET)

clean:
	rm -f $(TARGET)
