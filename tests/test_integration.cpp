#include <cerrno>
#include <iostream>
#include <string>
#include <sys/wait.h>
#include <unistd.h>

int main(int argc, char* argv[]) {
    if (argc != 2) {
        std::cerr << "Usage: test_integration <program>\n";
        return 2;
    }

    int output_pipe[2];
    if (pipe(output_pipe) == -1) {
        std::perror("pipe");
        return 1;
    }

    const pid_t child = fork();
    if (child == -1) {
        std::perror("fork");
        close(output_pipe[0]);
        close(output_pipe[1]);
        return 1;
    }

    if (child == 0) {
        close(output_pipe[0]);

        if (dup2(output_pipe[1], STDOUT_FILENO) == -1) {
            _exit(126);
        }

        close(output_pipe[1]);
        execl(argv[1], argv[1], static_cast<char*>(nullptr));
        _exit(127);
    }

    close(output_pipe[1]);

    std::string output;
    char buffer[256];
    bool read_failed = false;

    while (true) {
        const ssize_t count = read(output_pipe[0], buffer, sizeof(buffer));

        if (count > 0) {
            output.append(buffer, static_cast<std::size_t>(count));
        } else if (count == 0) {
            break;
        } else if (errno != EINTR) {
            read_failed = true;
            break;
        }
    }

    close(output_pipe[0]);

    int status = 0;
    pid_t waited;
    do {
        waited = waitpid(child, &status, 0);
    } while (waited == -1 && errno == EINTR);

    if (read_failed || waited != child) {
        std::cerr << "Failed to read output or collect child status.\n";
        return 1;
    }

    if (!WIFEXITED(status) || WEXITSTATUS(status) != 0) {
        std::cerr << "Child did not exit successfully.\n";
        return 1;
    }

    if (output != "Hello, JudgeBox!\n") {
        std::cerr << "Unexpected child output: " << output;
        return 1;
    }

    std::cout << "Child execution and output check passed.\n";
    return 0;
}
