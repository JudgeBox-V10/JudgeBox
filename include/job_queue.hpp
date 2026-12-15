#ifndef JUDGEBOX_JOB_QUEUE_HPP
#define JUDGEBOX_JOB_QUEUE_HPP

#include <queue>
#include <cstddef>
#include "types.hpp"

namespace judgebox {

    class JobQueue {

    private:

        std::queue<Job> jobs;

        std::size_t capacity;

    public:

        explicit JobQueue(std::size_t maxCapacity);

        bool enqueue(
            const Job& job,
            std::string& errorMessage
        );

        std::optional<Job> dequeue();

        const Job* front() const;

        bool empty() const;

        bool full() const;

        std::size_t size() const;

        void clear();
    };

}

#endif
