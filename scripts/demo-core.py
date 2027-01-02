#!/usr/bin/env python3
"""Run the tracked addition fixture through the standalone Linux judge."""
import os
import re
import select
import subprocess
import tempfile
import time
from pathlib import Path


def main():
    temporary = tempfile.TemporaryDirectory(prefix='judgebox-demo-')
    config = Path(temporary.name) / 'judgebox.conf'
    config.write_text(f'workspaceRoot={temporary.name}/workspaces\n')
    process = subprocess.Popen(['./judgebox', '--config', str(config)], stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    output = bytearray()

    def send(command):
        process.stdin.write((command + '\n').encode())
        process.stdin.flush()

    def receive_until(predicate, timeout=20):
        deadline = time.monotonic() + timeout
        while not predicate():
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([process.stdout], [], [], remaining)[0]:
                raise TimeoutError('Judge response timed out')
            chunk = os.read(process.stdout.fileno(), 4096)
            if not chunk:
                raise RuntimeError('Judge exited before returning the expected response')
            output.extend(chunk)
            print(chunk.decode(errors='replace'), end='', flush=True)

    try:
        send('submit tests/fixtures/addition.cpp tests/fixtures/addition.in tests/fixtures/addition.out')
        pattern = rb'Submission accepted\. Submission ID: (job-[0-9]+-[0-9]+)'
        receive_until(lambda: re.search(pattern, output))
        job_id = re.search(pattern, output).group(1).decode()
        deadline = time.monotonic() + 20
        while b'Verdict: AC' not in output:
            if time.monotonic() >= deadline:
                raise TimeoutError('Evaluation did not complete')
            offset = len(output)
            send('result ' + job_id)
            receive_until(lambda: b'Verdict:' in output[offset:] or
                          b'Result not yet available.' in output[offset:])
            if b'Verdict:' in output[offset:] and b'Verdict: AC' not in output[offset:]:
                raise RuntimeError('Unexpected verdict')
            if b'Verdict: AC' not in output:
                time.sleep(0.5)
        send('exit')
        rest, _ = process.communicate(timeout=10)
        print(rest.decode(errors='replace'), end='')
        if process.returncode != 0:
            raise RuntimeError('Judge exited unsuccessfully')
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
        temporary.cleanup()


if __name__ == '__main__':
    main()
