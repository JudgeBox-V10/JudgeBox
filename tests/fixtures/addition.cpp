#include <iostream>

int main() {
    int first = 0;
    int second = 0;

    if (!(std::cin >> first >> second)) {
        return 2;
    }

    std::cout << first + second << '\n';
    return 0;
}
