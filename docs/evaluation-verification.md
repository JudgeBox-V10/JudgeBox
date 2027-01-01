# Evaluation and D1 acceptance verification

The following commands exercise the implementation, not mock results.

## Run the classroom demonstration

Keep the existing database credentials and volume. Start the local stack:

```sh
sudo env JUDGEBOX_DEMO_MODE=true FRONTEND_BIND_ADDRESS=127.0.0.1 docker compose up -d --build
sudo docker compose ps
```

Open http://localhost:8080 inside the Linux VM. Enter as a guest student. Submit a correct C++ solution to **Sum of Two Numbers**, then one that always prints 5. Expect Accepted (5/5) and Wrong Answer (1/5). Try a compile error, nonzero exit and controlled infinite loop. The result receipt and history show the verdict, passed count, public case input/expected/actual output, wall time, CPU time and peak resident memory. The instructor can filter by student, problem, verdict and status, then review every recorded case.

If only the verdict appears for submissions recorded before this release, submit again: old records never had the per-case output or CPU/memory measurements to display.

For reproducible automated acceptance, run (Node 22+ on the Linux host):

```sh
node scripts/demo-smoke.js
```

This uses the frontend's HTTP entry point, creates a guest and demo instructor, submits five real C++ programs, checks Accepted, Wrong Answer, Compilation Error, Runtime Error and Time Limit, verifies output and resource measurements, and checks hidden-case access on each role. It does not clear your database. A fresh demo problem set is expected. CI runs the same check against a disposable Compose stack.

## Evidence and limitations

| D1 area | Evidence in repository | Remaining checks / limits |
| --- | --- | --- |
| Registration, separate roles, CRUD and test management | Role-enforced APIs, React portals, database and frontend tests | Ordinary instructor provisioning remains administrator-controlled; demo accounts are local only. |
| FIFO queue, worker pool, compilation and execution | C++ integration, worker-pool, process and resource-limit tests; real COMPILING/RUNNING progress IPC | The native integration suite exercises these even on environments without a Unix listener. |
| Judging and verdicts | Full captured stdout compared before any preview truncation; per-case verdict and aggregate; AC, WA, CE, RE, TLE, IE | RLIMIT_AS restricts virtual memory, but it does not reliably identify allocations that fail; memory-related runtime failures are RE, not a fabricated MLE. |
| Resource reporting | wait4 with per-child rusage; Linux peak RSS converted from KiB to bytes; CPU user + system time | RSS includes the execution process lifetime (including child setup), not total process-tree memory or virtual address space. |
| History, analytics, leaderboard, review | PostgreSQL records and owner-scoped reports; demo submissions excluded from normal ranking | Guest identity changes each new session. |
| Deployment | Docker Compose, local health and smoke commands | Public AWS EC2 URL, HTTPS, account eligibility and cost require team-side confirmation. |
| Security / cleanup | Unprivileged container, resource limits, watchdog and process-group cleanup; no judge networking in Compose, 128-PID and 768 MiB container ceilings | Container limits are defense in depth, not a verified per-submission filesystem sandbox. Shared service UID and compiler access remain risks. Do not expose untrusted public access until independently hardened and tested. Chroot is a stretch item. |

## Feedback privacy

The judge returns actual output previews up to 4096 bytes per test (verdict comparison uses full bounded capture before truncation). The database stores preview availability and truncation flags; an empty captured output is different from missing data. Public results select only public-at-submission and currently public test cases. Instructor review selects only submissions to problems that instructor owns, with bounded snapshot input and expected output. Raw compiler output is never returned to the UI; the API extracts only bounded source.cpp error lines, redacting paths. NUL output bytes are stored as printable escapes because PostgreSQL text cannot hold NUL.

Core CLI results retain full first-case capture for trusted local debugging. Hidden expected outputs and program output must not be included in student API responses.
