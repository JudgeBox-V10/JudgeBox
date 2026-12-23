# TECH-39 evaluation integration

A new submission is accepted only for a PUBLISHED problem with 1–100 test cases. The creation transaction records the ordered input/output pairs and problem resource limits in server-only storage. Eligibility is evaluated at submission time, so archiving a problem does not invalidate a previously accepted submission. The snapshot keeps results associated with the original test IDs even if cases are edited later. Referenced cases cannot be deleted.

The collector sends the snapshot to the daemon over the trusted socket. Wall time is in milliseconds, memory is converted from bytes to MiB, and CPU seconds are the wall limit rounded up. Results are mapped by ordered index and validated before an atomic, idempotent PostgreSQL write. The aggregate follows the OS-core precedence AC < WA < RE < TLE < CE < IE. Missing or malformed results fail safely with IE. Compilation and internal failures without case results are recorded against the snapshot cases with null execution measurements. Transient socket failures are retried by the collector.

Counts are stored on the submission. Per-case duration, CPU and memory measurements are stored when supplied. Student status and result endpoints retain their existing shapes and expose only public case details, with aggregate counts covering all cases. Inputs, expected outputs, captured output and internal diagnostics remain server-side.

Deploy migration 008 before starting the updated backend. Pending submissions created before this migration have no trusted snapshot and are marked FAILED with IE when collected. Students can resubmit them. Completed historical submissions remain readable.
