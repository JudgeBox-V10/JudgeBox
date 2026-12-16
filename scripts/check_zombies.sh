#!/usr/bin/env bash

set -uo pipefail

usage() {
    echo "Usage: $0 PID_FILE [--shutdown]" >&2
    echo "PID_FILE must contain only confirmed JudgeBox daemon/worker PIDs." >&2
    exit 2
}

[[ $# -ge 1 && $# -le 2 ]] || usage

PID_FILE="$1"
MODE="${2:-}"

[[ -f "$PID_FILE" ]] || {
    echo "PID file not found: $PID_FILE" >&2
    exit 2
}

if [[ -n "$MODE" && "$MODE" != "--shutdown" ]]; then
    usage
fi

if [[ ! -s "$PID_FILE" ]]; then
    echo "PID file is empty: $PID_FILE" >&2
    exit 2
fi

failed=0
checked=0

while IFS= read -r pid || [[ -n "$pid" ]]; do
    [[ -z "$pid" ]] && continue

    if [[ ! "$pid" =~ ^[1-9][0-9]*$ ]]; then
        echo "Invalid PID in file: $pid" >&2
        failed=1
        continue
    fi

    checked=$((checked + 1))
    state="$(ps -o stat= -p "$pid" 2>/dev/null | tr -d ' ')"

    if [[ -z "$state" ]]; then
        echo "PID $pid is no longer present."
        continue
    fi

    if [[ "$state" == Z* ]]; then
        echo "FAIL: JudgeBox PID $pid is a zombie (state $state)."
        failed=1
    elif [[ "$MODE" == "--shutdown" ]]; then
        echo "FAIL: PID $pid still exists after shutdown (state $state)."
        failed=1
    else
        echo "OK: PID $pid exists with state $state."
    fi
done < "$PID_FILE"

if [[ "$checked" -eq 0 ]]; then
    echo "No PIDs were checked." >&2
    exit 2
fi

if [[ "$failed" -ne 0 ]]; then
    exit 1
fi

echo "Zombie check passed for $checked listed PID(s)."
