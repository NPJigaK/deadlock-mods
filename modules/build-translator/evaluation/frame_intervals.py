"""Compare two simultaneous PresentMon captures of one Deadlock swap chain."""

import argparse
import csv
from heapq import merge
import json
import math
from pathlib import Path


TOLERANCE_MS = 0.25


def read_capture(path, *, process_id=None):
    if process_id is not None and (type(process_id) is not int or process_id <= 0):
        raise ValueError("Expected a positive process ID")
    times = []
    stream = None
    finished = False
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            if process_id is not None:
                # A recorder can flush after the next launch. Never bridge
                # separate spans of a selected PID or combine swap chains.
                pid = row["ProcessID"]
                if not pid or not pid.isdecimal():
                    raise ValueError("Invalid process ID in capture")
                if pid != str(process_id):
                    finished = stream is not None
                    continue
                if finished:
                    raise ValueError("Selected process is not contiguous")
            identity = (row["Application"].lower(), row["ProcessID"],
                        row["PresentRuntime"], row["SwapChainAddress"])
            if identity[0] != "deadlock.exe" or identity[2] != "DXGI":
                raise ValueError("Expected a Deadlock DXGI capture")
            if stream is not None and identity != stream:
                raise ValueError("Capture spans multiple processes or swap chains")
            stream = identity
            t = float(row["CPUStartQPCTime"])
            if not math.isfinite(t) or (times and t - times[-1] <= TOLERANCE_MS):
                raise ValueError("Invalid timestamp, order or resolution. Use --qpc_time_ms")
            times.append(t)
    if len(times) < 2:
        raise ValueError("Insufficient samples")
    return stream, times


def summarize(times, start, end):
    intervals = sorted(b - a for a, b in zip(times, times[1:]) if start <= a and b <= end)
    n = len(intervals)
    if not n:
        raise ValueError("No complete interval in this window")
    return {
        "intervals": n,
        "p50_ms": round(intervals[n // 2], 3),
        "p95_ms": round(intervals[math.ceil(n * 0.95) - 1], 3),
        "p99_ms": round(intervals[math.ceil(n * 0.99) - 1], 3),
        "max_ms": round(intervals[-1], 3),
        "over_33_33_ms": sum(t > 1000 / 30 for t in intervals),
    }


def compare(first, second, start, duration, *, process_id=None):
    end = start + duration
    if not math.isfinite(start) or not math.isfinite(end) or duration <= 0:
        raise ValueError("Invalid time window")
    if first.samefile(second):
        raise ValueError("Use separate simultaneous captures")
    stream, a = read_capture(first, process_id=process_id)
    other, b = read_capture(second, process_id=process_id)
    if stream != other:
        raise ValueError("Expected the same process and swap chain")
    if max(a[0], b[0]) > start or min(a[-1], b[-1]) < end:
        raise ValueError("Both captures must cover the requested window")

    # Count a nearly simultaneous event only once. Leave a gap in both
    # captures intact. This gives no information about scanout.
    combined = []
    for t in merge(a, b):
        if not combined or t - combined[-1] > TOLERANCE_MS:
            combined.append(t)
    return {label: summarize(times, start, end)
            for label, times in (("first", a), ("second", b), ("combined", combined))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("--start-qpc-ms", type=float, required=True)
    parser.add_argument("--duration-ms", type=float, default=20000)
    parser.add_argument("--process-id", type=int,
                        help="Select the recorded game PID when a trace includes an adjacent launch")
    args = parser.parse_args()
    print(json.dumps(compare(args.first, args.second, args.start_qpc_ms, args.duration_ms,
                             process_id=args.process_id),
                     indent=2))


if __name__ == "__main__":
    main()
