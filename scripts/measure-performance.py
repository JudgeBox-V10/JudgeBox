#!/usr/bin/env python3
"""Measure the existing Linux core integration test without changing its fixtures."""
import argparse
import json
import resource
import subprocess
import time


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--runs', type=int, default=3)
    args = parser.parse_args()
    if not 1 <= args.runs <= 100:
        parser.error('--runs must be between 1 and 100')
    for run in range(1, args.runs + 1):
        start = time.perf_counter()
        subprocess.run(['./build/test_core_integration'], check=True,
                       stdout=subprocess.DEVNULL)
        elapsed = time.perf_counter() - start
        print(json.dumps({'run': run, 'elapsed_seconds': round(elapsed, 3),
                          'children_peak_rss_kib': resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss}), flush=True)


if __name__ == '__main__':
    main()
