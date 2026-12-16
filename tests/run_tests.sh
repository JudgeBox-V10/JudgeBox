#!/usr/bin/env bash

set -uo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FIXTURE_DIR="$ROOT_DIR/tests/fixtures"
BUILD_DIR="$(mktemp -d)"
PASSED=0
FAILED=0

cd "$ROOT_DIR" || exit 1
ulimit -c 0

cleanup() {
    rm -rf "$BUILD_DIR"
}
trap cleanup EXIT

pass() {
    PASSED=$((PASSED + 1))
    printf 'PASS: %s\n' "$1"
}

fail() {
    FAILED=$((FAILED + 1))
    printf 'FAIL: %s\n' "$1"
}

run_test() {
    local name="$1"
    shift

    if "$@"; then
        pass "$name"
    else
        fail "$name"
    fi
}

compile_fixture() {
    local source="$1"
    local output="$2"

    g++ -std=c++17 -Wall -Wextra -Wpedantic -O0 \
        "$FIXTURE_DIR/$source" -o "$BUILD_DIR/$output"
}

expect_compile_failure() {
    [[ -f "$FIXTURE_DIR/compilation_error.cpp" ]] || return 1

    if g++ -std=c++17 -Wall -Wextra -Wpedantic -O0 \
        "$FIXTURE_DIR/compilation_error.cpp" \
        -o "$BUILD_DIR/compilation_error" \
        >"$BUILD_DIR/compile_error.log" 2>&1; then
        return 1
    fi

    return 0
}

check_hello_output() {
    timeout 5s "$BUILD_DIR/hello_world" >"$BUILD_DIR/hello.actual" &&
        cmp -s "$FIXTURE_DIR/hello_world.out" "$BUILD_DIR/hello.actual"
}

check_addition_output() {
    timeout 5s "$BUILD_DIR/addition" \
        <"$FIXTURE_DIR/addition.in" \
        >"$BUILD_DIR/addition.actual" &&
        cmp -s "$FIXTURE_DIR/addition.out" "$BUILD_DIR/addition.actual"
}

check_wrong_answer_fixture() {
    [[ -f "$FIXTURE_DIR/wrong_answer.out" ]] || return 1

    timeout 5s "$BUILD_DIR/wrong_answer" \
        >"$BUILD_DIR/wrong_answer.actual" || return 1

    cmp -s "$FIXTURE_DIR/wrong_answer.out" \
        "$BUILD_DIR/wrong_answer.actual"

    [[ $? -eq 1 ]]
}

check_runtime_failure() {
    timeout 5s "$BUILD_DIR/runtime_error" \
        >"$BUILD_DIR/runtime.actual" 2>&1
    local status=$?

    # A signal-terminated process normally returns a status >= 128.
    [[ "$status" -ge 128 ]]
}

check_infinite_loop_timeout() {
    timeout --signal=TERM --kill-after=1s 1s \
        "$BUILD_DIR/infinite_loop" >/dev/null 2>&1
    local status=$?

    [[ "$status" -eq 124 ]]
}

check_memory_restriction() {
    local output

    output="$(
        bash -c 'ulimit -v 131072; exec "$1"' _ \
            "$BUILD_DIR/memory_limit"
    )" || return 1

    [[ "$output" == "allocation restricted" ]]
}

check_large_output() {
    local byte_count

    byte_count="$(
        timeout 10s "$BUILD_DIR/large_output" | wc -c
    )" || return 1

    [[ "$byte_count" =~ ^[[:space:]]*1048576[[:space:]]*$ ]]
}

build_and_run_module_test() {
    local test_name="$1"
    shift

    local test_binary="$BUILD_DIR/$test_name"

    if g++ -std=c++17 -Wall -Wextra -Wpedantic \
        -I"$ROOT_DIR/include" "$@" -o "$test_binary"; then
        timeout 15s "$test_binary"
    else
        return 1
    fi
}

run_optional_module_test() {
    local label="$1"
    shift

    local missing_file=""
    local source

    for source in "$@"; do
        if [[ ! -f "$ROOT_DIR/$source" ]]; then
            missing_file="$source"
            break
        fi
    done

    if [[ -n "$missing_file" ]]; then
        printf 'SKIP: %s (not present yet: %s)\n' "$label" "$missing_file"
        return
    fi

    run_test "$label" build_and_run_module_test "$label" "$@"
}

run_test "compile hello-world fixture" \
    compile_fixture hello_world.cpp hello_world

run_test "hello-world output matches expected output" \
    check_hello_output

run_test "compile addition fixture" \
    compile_fixture addition.cpp addition

run_test "addition reads stdin and prints expected output" \
    check_addition_output

run_test "compile wrong-answer fixture" \
    compile_fixture wrong_answer.cpp wrong_answer

run_test "wrong-answer fixture differs from expected output" \
    check_wrong_answer_fixture

run_test "invalid source fails compilation" \
    expect_compile_failure

run_test "compile infinite-loop fixture" \
    compile_fixture infinite_loop.cpp infinite_loop

run_test "infinite loop is stopped by timeout" \
    check_infinite_loop_timeout

run_test "compile runtime-failure fixture" \
    compile_fixture runtime_error.cpp runtime_error

run_test "runtime failure terminates abnormally" \
    check_runtime_failure

run_test "compile memory-limit fixture" \
    compile_fixture memory_limit.cpp memory_limit

run_test "memory limit restricts allocation" \
    check_memory_restriction

run_test "compile large-output fixture" \
    compile_fixture large_output.cpp large_output

run_test "large output drains through a pipe without deadlock" \
    check_large_output

run_test "integration smoke test" \
    g++ -std=c++17 -Wall -Wextra -Wpedantic \
        -I"$ROOT_DIR/include" \
        tests/test_integration.cpp \
        -o "$BUILD_DIR/test_integration"

run_test "integration smoke test executes a child and checks its output" \
    timeout 10s "$BUILD_DIR/test_integration" "$BUILD_DIR/hello_world"

run_optional_module_test "process_status" \
    tests/test_process_status.cpp src/process_status.cpp

run_optional_module_test "comparator" \
    tests/test_comparator.cpp src/comparator.cpp

run_optional_module_test "verdict" \
    tests/test_verdict.cpp src/verdict.cpp src/comparator.cpp

run_optional_module_test "cleanup" \
    tests/test_cleanup.cpp src/cleanup.cpp

printf '\nTests passed: %d\nTests failed: %d\n' "$PASSED" "$FAILED"

if [[ "$FAILED" -ne 0 ]]; then
    exit 1
fi

