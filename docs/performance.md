# Performance observations

## Measured locally

The standalone addition demonstration in [core-demo.txt](evidence/core-demo.txt) completed with AC. The judge reported 2 ms execution time and 1791 ms total time for that submission. Compilation duration, CPU time and peak memory were not separately available in that output.

The existing core integration test was then run three times using [the timing script](../scripts/measure-performance.py). The measured wall times were 4.397 s, 3.347 s and 3.227 s. The process reported a cumulative child peak RSS of 70,156 KiB. Raw measurements are in [performance.jsonl](evidence/performance.jsonl).

## Method

The environment was Ubuntu 24.04 under WSL, x86-64, four visible CPUs on an Intel Core i3-1005G1, approximately 3.7 GiB available to WSL, GCC 13.3 and Python 3.12.3. The checkout was on a Windows-mounted drive. Build artifacts and test fixtures affect timings.

```sh
make
make test-core-integration
python3 scripts/measure-performance.py --runs 3
python3 scripts/demo-core.py
```

Each timing covers one complete execution of the existing core integration test, which exercises multiple submissions and lifecycle scenarios. RSS is Linux's cumulative child high-water mark, not an isolated per-submission measurement. Queue latency, compilation time, CPU time and resource-limit overhead were not independently profiled. These are local observations, not production capacity estimates.

## Current measurement plan (TECH-56)

The observations above are historical, not measured on the current merged release candidate. The develop CI smoke test verifies real per-case wall/CPU time and peak RSS, but does not quantify sustained throughput or queue wait. To finish TECH-56, run a small, controlled batch of representative accepted and bounded failing solutions on the isolated local stack; record host/CPU/memory, daemon worker count, configured limits, revision, submission count and client concurrency. Measure submit-to-terminal wall time, judge-execution metrics, successful submissions per second, and queue waiting separately only if measured by instrumentation. Record sequential and concurrent runs for comparable workload/limits, repeat at least three times, and report variability and limitations. Never infer precise queue latency by subtracting child execution time from total HTTP latency; compiler, IPC and polling overhead are included. Do not publish performance/capacity claims before collecting the raw data.
