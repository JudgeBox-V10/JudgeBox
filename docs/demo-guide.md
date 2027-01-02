# Demonstration guide

## Start

Follow [Compose deployment](deployment-docker-compose.md) and open the frontend on the configured port. Check `docker compose ps` and the judge health endpoint. For a local setup, use the instructions in the [README](../README.md).

## Local password-free classroom demo

Only on a trusted local VM, keep your existing `.env` and database volume:

```sh
JUDGEBOX_DEMO_MODE=true FRONTEND_BIND_ADDRESS=127.0.0.1 docker compose up -d --build
```

Open http://localhost:8080, enter as a guest student and select **Sum of Two Numbers**. Submit the addition solution below; the seeded public case and four hidden cases should produce AC, 5/5. A program printing only 5 should produce WA, 1/5. Open submission history and inspect the public evidence. Exit the demo session and open the demo instructor workspace to review the earlier guest submission, create an exercise, add tests and publish it. See [evaluation verification](evaluation-verification.md) for all five tested verdicts and limits.

The team's CI ran this workflow using the full Compose stack and real C++ daemon. Run the same smoke test with Node.js 24 on the local host:

```sh
node scripts/demo-smoke.js
```

The smoke test creates demo sessions/submissions, but does not erase data. It expects the unchanged starter fixtures. When finished, explicitly disable the demo: `JUDGEBOX_DEMO_MODE=false docker compose up -d`. Do not expose demo instructor access to a network or reverse proxy.

## Publish and submit with normal accounts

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

For command-line API examples, see [API examples](api/examples.md) and [the Compose smoke test](deployment-docker-compose.md#submit-a-sample-c-program). The earlier local standalone run was not a browser test. The current Compose smoke workflow was verified in CI; interactive screenshots and instructor acceptance on the team VM remain to be captured.

## Verified standalone demonstration

On Linux, run `make` followed by `python3 scripts/demo-core.py`. This uses the tracked addition fixture, a temporary workspace and the real standalone judge. The recorded [terminal output](evidence/core-demo.txt) shows the accepted submission, compilation, execution and AC result. The [first attempt](evidence/core-demo-first-attempt.txt) illustrates why a suitable Linux workspace is needed when the checkout is on a Windows-mounted drive.
