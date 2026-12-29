# Demonstration guide

## Start

Follow [Compose deployment](deployment-docker-compose.md) and open the frontend on the configured port. Check `docker compose ps` and the judge health endpoint. For a local setup, use the instructions in the [README](../README.md).

## Publish and submit

1. Use the [deployment guide](deployment-docker-compose.md) to bootstrap a local instructor account, then register a separate student. The development seed can also create demo accounts; see [database setup](database-setup.md). Registration creates students.
2. As the instructor, create a problem titled **Addition**. Describe reading two integers and printing their sum. Set a public sample input of `4 6` and output `10`, each followed by a newline. The sample creates the first test case. Publish the problem.
3. As the student, open the published problem and submit the following C++ solution.

```cpp
#include <iostream>
int main() {
    int a, b;
    if (!(std::cin >> a >> b)) return 1;
    std::cout << a + b << '\n';
}
```

4. Open submission history and the result page. The expected verdict for this sample is AC. The backend queues the submission, the judge compiles and executes it, and the collector persists the result.
5. If the result stays pending, inspect the backend and judge logs and check `/api/health/judge`. Stop the stack with `docker compose down` when finished.

For command-line API examples, see [API examples](api/examples.md) and [the Compose smoke test](deployment-docker-compose.md#submit-a-sample-c-program). The full browser workflow requires a running database and judge and was not verified locally for this report.

## Verified standalone demonstration

On Linux, run `make` followed by `python3 scripts/demo-core.py`. This uses the tracked addition fixture, a temporary workspace and the real standalone judge. The recorded [terminal output](evidence/core-demo.txt) shows the accepted submission, compilation, execution and AC result. The [first attempt](evidence/core-demo-first-attempt.txt) illustrates why a suitable Linux workspace is needed when the checkout is on a Windows-mounted drive.
