"""Offline labeled JSONL/CSV evaluation; no dependencies or persistence by default.

Run: python -m orbit.client_grouping.evaluate capture.jsonl
Rows use the firmware envelope plus timestamp (laptop receipt) and true_device.
CSV numeric fields are converted; data remains base64. Results are corpus metrics,
not a claim about real phones unless evaluated on labeled real-phone captures.
"""
import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path

from .core import Grouper, normalize


def entropy(counts):
    total = sum(counts)
    return -sum(n / total * math.log(n / total) for n in counts if n) if total else 0.0


def metrics(truth, predicted):
    pairs = Counter(zip(truth, predicted))
    tc, pc = Counter(truth), Counter(predicted)
    n = len(truth)
    ht, hp = entropy(tc.values()), entropy(pc.values())
    conditional_t = sum(count / n * entropy([v for (t, p), v in pairs.items() if p == cluster])
                        for cluster, count in pc.items()) if n else 0
    conditional_p = sum(count / n * entropy([v for (t, p), v in pairs.items() if t == label])
                        for label, count in tc.items()) if n else 0
    h = max(0., 1 - conditional_t / ht) if ht else 1.
    c = max(0., 1 - conditional_p / hp) if hp else 1.
    return {"homogeneity": h, "completeness": c, "v_measure": 2 * h * c / (h + c) if h + c else 0.}


def evaluate(rows):
    rows = sorted(rows, key=lambda r: float(r["timestamp"]))
    if not rows:
        raise ValueError("capture is empty")
    if len({int(r["subtype"]) for r in rows}) != 1 or int(rows[0]["subtype"]) != 4:
        raise ValueError("evaluation rows must be labeled probe requests")
    if float(rows[-1]["timestamp"]) - float(rows[0]["timestamp"]) > 1800:
        raise ValueError("evaluate one retention window (<=1800 seconds) per capture")
    g = Grouper()
    for row in rows:
        g.observe(row, float(row["timestamp"]), row["node"])
    snapshot = g.snapshot(g.now + g.settings.burst_gap + .01)
    membership = {a: group["id"] for group in snapshot["groups"] + snapshot["unresolved"] for a in group["addresses"]}
    truth, prediction = [], []
    for row in rows:
        address = normalize(row["a2"])
        if address not in membership:
            raise ValueError("capture includes an unsupported/evicted source")
        truth.append(str(row["true_device"]))
        prediction.append(membership[address])
    lower, upper = snapshot["estimated_devices"].values()
    actual = len(set(truth))
    return {**metrics(truth, prediction), "true_devices": actual,
            "estimated_range": [lower, upper], "range_contains_truth": lower <= actual <= upper,
            "device_count_error": upper - actual,
            "device_count_error_definition": "unlinked-component estimate minus labeled device count",
            "lower_bound_error": lower - actual, "upper_bound_error": upper - actual,
            "observed_addresses": snapshot["observed_addresses"], "counters": snapshot["counters"],
            "qualification": "Corpus evaluation only; synthetic captures are logic tests, not real-phone accuracy"}


def read(path):
    with open(path, encoding="utf-8", newline="") as stream:
        rows = list(csv.DictReader(stream)) if Path(path).suffix.lower() == ".csv" else [json.loads(line) for line in stream if line.strip()]
    for row in rows:
        for name in ("subtype", "seq", "ch", "rssi", "len"):
            if name in row:
                row[name] = int(row[name])
        row["timestamp"] = float(row["timestamp"])
        if "true_device" not in row:
            raise ValueError("true_device labels required")
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture")
    args = parser.parse_args()
    try:
        print(json.dumps(evaluate(read(args.capture)), indent=2))
    except (ValueError, KeyError, OSError, TypeError) as exc:
        parser.exit(2, f"Invalid labeled capture: {exc}\n")


if __name__ == "__main__":
    main()
