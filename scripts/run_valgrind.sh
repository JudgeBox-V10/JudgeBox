#!/usr/bin/env bash

set -uo pipefail

JUDGEBOX_BIN="${JUDGEBOX_BIN:-./judgebox}"
VALGRIND_TIMEOUT="${VALGRIND_TIMEOUT:-300s}"
VALGRIND_LOG_PREFIX="${VALGRIND_LOG:-/tmp/judgebox-valgrind.log}.$$"
VALGRIND_LOG="${VALGRIND_LOG_PREFIX}.%p"

if ! command -v valgrind >/dev/null 2>&1; then
    echo "Valgrind is not installed. Install it with: sudo apt install valgrind" >&2
    exit 2
fi

if ! command -v timeout >/dev/null 2>&1; then
    echo "GNU timeout is required." >&2
    exit 2
fi

if [[ ! -x "$JUDGEBOX_BIN" ]]; then
    echo "JudgeBox executable not found or not executable: $JUDGEBOX_BIN" >&2
    echo "Set JUDGEBOX_BIN to the actual executable path." >&2
    exit 2
fi

echo "Running $JUDGEBOX_BIN under Valgrind."
echo "Valgrind log: $VALGRIND_LOG"

timeout --signal=TERM --kill-after=10s "$VALGRIND_TIMEOUT" \
    valgrind \
        --leak-check=full \
        --show-leak-kinds=all \
        --errors-for-leak-kinds=definite,indirect,possible \
        --track-fds=yes \
        --trace-children=yes \
        --error-exitcode=1 \
        --log-file="$VALGRIND_LOG" \
        "$JUDGEBOX_BIN" "$@"

STATUS=$?

for log in "${VALGRIND_LOG_PREFIX}".*; do
    [[ -f "$log" ]] || continue

    echo
    echo "Valgrind summary: $log"

    grep -E \
        'definitely lost:|indirectly lost:|ERROR SUMMARY:|FILE DESCRIPTORS:' \
        "$log" || true
done

if [[ "$STATUS" -eq 124 ]]; then
    echo "FAIL: Valgrind run exceeded $VALGRIND_TIMEOUT."
    exit 1
fi

if [[ "$STATUS" -ne 0 ]]; then
    echo "FAIL: Valgrind or JudgeBox returned status $STATUS."
    echo "Inspect: $VALGRIND_LOG"
    exit "$STATUS"
fi

echo "Valgrind command completed successfully."
echo "Review the full log before recording a pass."
