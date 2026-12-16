#include <cstddef>
#include <iostream>
#include <new>

int main() {
    constexpr std::size_t allocation_size =
        256ULL * 1024ULL * 1024ULL;

    char* memory = new (std::nothrow) char[allocation_size];

    if (memory == nullptr) {
        std::cout << "allocation restricted\n";
        return 0;
    }

    // Touch each page so the allocation uses memory, then release it.
    for (std::size_t i = 0; i < allocation_size; i += 4096) {
        memory[i] = 1;
    }

    delete[] memory;
    std::cout << "allocation succeeded\n";
    return 0;
}
