#ifndef JUDGEBOX_COMPARATOR_HPP
#define JUDGEBOX_COMPARATOR_HPP

#include <string>

namespace judgebox {

    std::string normalizeOutput(
        const std::string& output
    );

    bool compareOutput(
        const std::string& expected,
        const std::string& actual
    );

}

#endif
