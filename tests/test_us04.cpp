
#include <iostream>
#include <string>
#include <vector>
#include <sstream>
#include <cstring>
#include <cerrno>
#include <chrono>
#include <thread>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

using namespace std;

const char* SOCKET_PATH = "/tmp/judgebox.sock";

struct TestCase {
    string id;
    string source;
    string input;
    string expected;
    string expectedVerdict;
};

bool sendAll(int sock, const string& data) {
    size_t sent = 0;

    while (sent < data.size()) {
        ssize_t n = send(
            sock,
            data.data() + sent,
            data.size() - sent,
            MSG_NOSIGNAL
        );

        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }

        sent += static_cast<size_t>(n);
    }

    return true;
}

string receiveAll(int sock) {
    string response;
    char buffer[4096];

    while (true) {
        ssize_t n = recv(sock, buffer, sizeof(buffer), 0);

        if (n == 0) break;

        if (n < 0) {
            if (errno == EINTR) continue;
            break;
        }

        response.append(buffer, static_cast<size_t>(n));
    }

    return response;
}

string communicate(const string& request) {
    int sock = socket(AF_UNIX, SOCK_STREAM, 0);

    if (sock < 0) {
        cerr << "Socket creation failed\n";
        return "";
    }

    sockaddr_un address{};
    address.sun_family = AF_UNIX;

    strncpy(
        address.sun_path,
        SOCKET_PATH,
        sizeof(address.sun_path) - 1
    );

    if (connect(
        sock,
        reinterpret_cast<sockaddr*>(&address),
        sizeof(address)
    ) < 0) {
        cerr << "Connection failed: "
             << strerror(errno) << "\n";

        close(sock);
        return "";
    }

    if (!sendAll(sock, request)) {
        cerr << "Sending request failed\n";
        close(sock);
        return "";
    }

    string response = receiveAll(sock);

    close(sock);
    return response;
}

bool submit(const TestCase& test) {
    string header =
        "SUBMIT " + test.id + " " +
        to_string(test.source.size()) + " " +
        to_string(test.input.size()) + " " +
        to_string(test.expected.size()) + "\n";

    string request = header +
                     test.source +
                     test.input +
                     test.expected;

    cout << "\nSubmitting: " << test.id << "\n";

    string response = communicate(request);

    if (response.find("ACCEPTED " + test.id) == 0) {
        cout << "[PASS] Submission accepted\n";
        return true;
    }

    cout << "[FAIL] Submission rejected\n";
    cout << response << "\n";

    return false;
}

string getResult(const string& id) {
    return communicate("GET " + id + "\n");
}

string getVerdict(const string& response) {
    if (response.rfind("OK\n", 0) != 0) {
        return "";
    }

    istringstream stream(response);
    string line;

    // Line 1: OK
    // Line 2: Job ID
    // Line 3: Status
    // Line 4: Verdict

    getline(stream, line);
    getline(stream, line);
    getline(stream, line);
    getline(stream, line);

    return line;
}

bool waitForResult(const TestCase& test) {
    cout << "\nChecking result: " << test.id << "\n";

    for (int attempt = 0; attempt < 90; attempt++) {
        string response = getResult(test.id);

        if (response.rfind("OK\n", 0) == 0) {
            string verdict = getVerdict(response);

            if (response.find("\nCOMPLETED\n") != string::npos ||
                response.find("\nFAILED\n") != string::npos) {

                cout << "Submission ID: " << test.id << "\n";
                cout << "Actual verdict: " << verdict << "\n";
                cout << "Expected verdict: "
                     << test.expectedVerdict << "\n";

                cout << "\nFull result:\n";
                cout << response << "\n";

                if (verdict == test.expectedVerdict) {
                    cout << "[PASS] " << test.id << "\n";
                    return true;
                }

                cout << "[FAIL] " << test.id << "\n";
                return false;
            }
        }

        this_thread::sleep_for(chrono::seconds(1));
    }

    cout << "[FAIL] Result retrieval timed out\n";
    return false;
}

int main() {
    vector<TestCase> tests = {

        {
            "US04_AC",

            "#include <iostream>\n"
            "using namespace std;\n"
            "int main(){ int a,b; cin>>a>>b;"
            "cout<<a+b; return 0; }\n",

            "5 10",

            "15",

            "AC"
        },

        {
            "US04_WA",

            "#include <iostream>\n"
            "using namespace std;\n"
            "int main(){ cout<<100; return 0; }\n",

            "",

            "50",

            "WA"
        },

        {
            "US04_CE",

            "#include <iostream>\n"
            "int main(){ cout << \"Hello\" return 0; }\n",

            "",

            "",

            "CE"
        },

        {
            "US04_RE",

            "int main(){ return 1; }\n",

            "",

            "",

            "RE"
        },

        {
            "US04_TLE",

            "#include <unistd.h>\n"
            "int main(){ sleep(7); return 0; }\n",

            "",

            "",

            "TLE"
        }
    };

    int passed = 0;
    int failed = 0;
// Generate unique IDs for every test run
auto timestamp =
    chrono::duration_cast<chrono::milliseconds>(
        chrono::system_clock::now().time_since_epoch()
    ).count();

for (auto& test : tests) {
    test.id += "_" + to_string(timestamp);
}
    cout << "====================================\n";
    cout << "       JUDGEBOX US-04 TESTS\n";
    cout << "====================================\n";

    cout << "\nPHASE 1: SUBMISSION TESTING\n";

    vector<TestCase> acceptedTests;

    for (const auto& test : tests) {
        if (submit(test)) {
            acceptedTests.push_back(test);
        } else {
            failed++;
        }
    }

    cout << "\nPHASE 2: RESULT RETRIEVAL\n";

    for (const auto& test : acceptedTests) {
        if (waitForResult(test)) {
            passed++;
        } else {
            failed++;
        }
    }

    cout << "\n====================================\n";
    cout << "          TEST SUMMARY\n";
    cout << "====================================\n";

    cout << "Passed: " << passed << "\n";
    cout << "Failed: " << failed << "\n";
    cout << "Total:  " << passed + failed << "\n";

    if (failed == 0) {
        cout << "\nAll US-04 tests passed!\n";
    } else {
        cout << "\nSome tests need investigation.\n";
    }

    return failed == 0 ? 0 : 1;
}
