#!/usr/bin/env bash

set -euo pipefail

usage() {
    echo "Usage:" >&2
    echo "  $0 capture PID BASELINE_FILE" >&2
    echo "  $0 compare PID BASELINE_FILE [ALLOWED_GROWTH]" >&2
    exit 2
}

[[ $# -ge 3 && $# -le 4 ]] || usage

MODE="$1"
PID="$2"
BASELINE_FILE="$3"
ALLOWED_GROWTH="${4:-0}"

[[ "$PID" =~ ^[1-9][0-9]*$ ]] || {
    echo "Invalid PID: $PID" >&2
    exit 2
}

[[ "$ALLOWED_GROWTH" =~ ^[0-9]+$ ]] || {
    echo "Allowed growth must be a non-negative integer." >&2
    exit 2
}

FD_DIR="/proc/$PID/fd"

[[ -d "$FD_DIR" ]] || {
    echo "Process $PID is not present, or /proc is unavailable." >&2
    exit 2
}

count_descriptors() {
    find "$FD_DIR" -mindepth 1 -maxdepth 1 -type l 2>/dev/null |
        wc -l |
        tr -d '[:space:]'
}

CURRENT_COUNT="$(count_descriptors)"

case "$MODE" in
    capture)
        printf '%s %s\n' "$PID" "$CURRENT_COUNT" > "$BASELINE_FILE"
        echo "Recorded baseline: PID $PID has $CURRENT_COUNT open descriptors."
        ;;

    compare)
        [[ -f "$BASELINE_FILE" ]] || {
            echo "Baseline file not found: $BASELINE_FILE" >&2
            exit 2
        }

        read -r BASELINE_PID BASELINE_COUNT < "$BASELINE_FILE"

        [[ "$BASELINE_PID" == "$PID" ]] || {
            echo "Baseline is for PID $BASELINE_PID, not PID $PID." >&2
            exit 2
        }

        [[ "$BASELINE_COUNT" =~ ^[0-9]+$ ]] || {
            echo "Baseline descriptor count is invalid." >&2
            exit 2
        }

        GROWTH=$((CURRENT_COUNT - BASELINE_COUNT))

        echo "Baseline: $BASELINE_COUNT descriptors"
        echo "Current:  $CURRENT_COUNT descriptors"
        echo "Growth:   $GROWTH descriptors"

        if (( GROWTH > ALLOWED_GROWTH )); then
            echo "FAIL: descriptor growth exceeded allowed growth $ALLOWED_GROWTH."
            exit 1
        fi

        echo "Descriptor check passed."
        ;;

    *)
        usage
        ;;
esac
