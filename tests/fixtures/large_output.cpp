#include <iostream>

int main() {
    const char chunk[4096] = {};

    for (int i = 0; i < 256; ++i) {
        std::cout.write(chunk, sizeof(chunk));
        if (!std::cout) {
            return 1;
        }
    }

    return 0;
}
