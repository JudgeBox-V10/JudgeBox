# TECH-22 — Configuration and Submission Lifecycle

## Configuration

The existing `JudgeConfig` and `ResourceLimits` in `include/types.hpp`
remain the single source of actual defaults. `getDefaultConfig()` constructs
that shared type; it does not duplicate any default settings. The configurable
worker count has a maximum of eight.

| Setting | Default | Unit |
|---|---:|---|
| workerCount | 3 | workers (1–8) |
| maxQueueSize | 100 | waiting jobs |
| compileTimeoutMs | 15000 | milliseconds |
| watchdogIntervalMs | 10 | milliseconds |
| cpuSoftSeconds | 2 | seconds |
| cpuHardSeconds | 3 | seconds |
| wallTimeMs | 5000 | milliseconds |
| memoryBytes | 134217728 | bytes (128 MiB) |
| fileSizeBytes | 5242880 | bytes (5 MiB) |
| maxOpenFiles | 64 | descriptors |
| maxStdoutBytes | 1048576 | bytes (1 MiB) |
| maxStderrBytes | 65536 | bytes (64 KiB) |
| maxCompilerOutputBytes | 65536 | bytes (64 KiB) |
| maxSourceBytes | 1048576 | bytes |
| maxInputBytes | 1048576 | bytes |
| maxExpectedOutputBytes | 1048576 | bytes |
| maxIpcMessageBytes | 8388608 | encoded frame bytes (8 MiB) |
| compilerPath | /usr/bin/g++ | path |
| workspaceRoot | workspaces | path |

### Optional configuration file

`config/judgebox.conf` is a commented example. Uncomment only settings
that should differ from the defaults. Use one case-sensitive `key=value`
override per line; blank lines and full-line comments starting with `#`
are ignored. Numeric values must be unsigned decimal text (no units,
signs or suffixes); paths may contain spaces. Duplicate or unknown keys,
malformed lines and out-of-range numbers are rejected. An existing output
configuration is never modified by a failed load.

Example:

```ini
workerCount=4
maxQueueSize=50
wallTimeMs=8000
memoryBytes=268435456
```

Call `loadConfigFile(path, config, error)` explicitly from a caller,
or `loadConfig(stream, config, error)` for an input stream. An empty
override file loads defaults. The current architecture-stage executable
does not automatically read the example file. TECH-24 can expose the
configuration path through its CLI.

`validateConfig()` checks worker/queue bounds, safe time conversions,
watchdog interval, the shared TECH-04 `validateLimits()` rules, capture
and admission limits, IPC frame budget and nonempty paths. The daemon
constructor rejects invalid configuration with an explanatory
`std::invalid_argument` before constructing its queue. Worker initialization
must use that same validated configuration. The compiler may consume
`compileTimeoutMs`, `compilerPath` and `maxCompilerOutputBytes` directly
from it. Submission construction can use `makeDefaultJob(config)` to seed
resource limits from the configured defaults, then `createJob()` validates
and preserves explicit per-job values. Existing callers that set per-job
limits explicitly retain them.

The configurable IPC budget bounds actual encoded outgoing JOB frames in
the TECH-21 adapter. Capture and communicated input/expected-output limits
must individually fit the configured budget; the final encoded size also
includes metadata and framing. The receiving side must enforce the
configured frame budget before allocating/decoding incoming messages when
TECH-10 is implemented. No new wire format is introduced here.

## Submission registry

`JobStatusRegistry` is a daemon-owned map keyed by the original submission
ID. It stores the current status, confirmed assigned worker ID and optional
terminal evaluation result. The daemon registers before enqueueing and rolls
back provisional records if admission fails. Accepted IDs stay registered
for the session, even after completion, preventing duplicate results or ID reuse.

| State | Valid next states |
|---|---|
| QUEUED | COMPILING, FAILED |
| COMPILING | RUNNING, COMPLETED, FAILED |
| RUNNING | COMPLETED, FAILED |
| COMPLETED | None |
| FAILED | None |

Assignment is not evidence of compilation. `markDispatched()` records
the worker ID but leaves status QUEUED (last confirmed stage).
`recordProgress()` accepts only matching, valid COMPILING/RUNNING
notifications. In particular RUNNING without the preceding COMPILING
notification is rejected rather than inventing intermediate progress.
The event loop should call `acceptWorkerProgress()` using the actual
worker channel's identity, not untrusted worker IDs alone.

The daemon validates terminal result identity and semantics before releasing
the dispatcher assignment. Student verdicts AC, WA, CE, TLE and RE use
COMPLETED. Infrastructure errors and controlled cancellation use FAILED/IE.
A terminal student verdict from a confirmed assignment can arrive without
live stage notifications; it provides evidence of completed evaluation.
The registry validates the implied QUEUED -> COMPILING -> COMPLETED path
and records COMPLETED atomically, without publishing synthetic live progress.
Unassigned successful results, mismatched workers, invalid or duplicate final
results are rejected. Final records cannot be changed. Daemon getters expose
status and full result to the future CLI; `jobStatusToString()` provides
human-readable labels.

## Testing

```bash
make
make check
make test-config
make test-job-status
make test
```

The configuration tests cover defaults, custom values, invalid ranges,
numeric overflow, parser errors, file loading, and rollback. Lifecycle
tests cover registration, confirmed progress, every student verdict,
internal failure, result identity, cancellation, duplicate and invalid
transitions, and 100 independently tracked jobs.

Docker verification:

```bash
docker build -t judgebox-core:tech22 .
docker run --rm judgebox-core:tech22 make test-config test-job-status
```

## Remaining integration

TECH-22 builds on TECH-21. The real worker pool, IPC source implementation,
daemon event loop and terminal CLI are not yet on this base. Their
integration hooks compile, but live progress, worker initialization and
incoming IPC validation need actual integration tests. Docker and GitHub
Actions results should be recorded only after execution.
