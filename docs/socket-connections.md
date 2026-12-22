# TECH-26: concurrent socket communication

SocketEventLoop is owned by a single daemon event loop. Each connection owns
its nonblocking descriptor, versioned frame decoder, bounded response queue,
request ID set and steady-clock deadlines. poll() waits at most 10 ms, accepts
at most eight connections per tick, reads at most 16 KiB per client, processes
at most eight requests per client and writes at most 64 KiB per client.
Pending frames prevent further reads until processed. No threads are used.
MSG_NOSIGNAL protects the daemon from disconnected peers; EINTR and EAGAIN
return to the next event step. EOF, errors and expired deadlines close the
connection. A handler must be short and must not wait for evaluation.

Defaults: 16 clients, 8 MiB frames, 8 MiB + 4 bytes of queued output per
connection, 4096 unique requests per connection, 60-second idle timeout,
5-second incomplete-frame and write deadlines. All are configurable through
SocketConnectionConfig. Excess clients are closed; excess queued output closes
the affected connection. Duplicate request IDs on a connection return
INVALID_REQUEST; reconnects must use new request IDs and the original submission
ID for status lookup. TECH-27 handles session-level admission and duplicate jobs.

A disconnected client does not cancel an accepted submission. Frame errors
are returned where possible; a malformed stream header prevents further reads.
The connection manager owns all accepted descriptors and releases them on stop.

Run `make test-socket-connections`. Tests exercise real AF_UNIX socketpairs,
fragmentation, concurrent request handling, backpressure, connection limits,
timeouts, duplicate request IDs and descriptor cleanup. TECH-27 adds the
real daemon handler and worker scheduling.
