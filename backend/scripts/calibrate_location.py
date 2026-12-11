"""Collect a measured location fingerprint; never invent or infer coordinates.

From backend: python -m scripts.calibrate_location --address MAC --check
At a marked point: add --x 0.5 --y 1 --label 'midpoint plus 1m forward'.
Coordinates are fractions of a measured local rectangle, not RSSI-derived metres.
"""
import argparse
import http.cookiejar
import json
import math
from statistics import median
import time
import urllib.parse
import urllib.request

from orbit.config.settings import AUTH_USERNAME, AUTH_PASSWORD
from orbit.detection.heatmap import add_calibration_point, load_grid
from orbit.storage.db import get_conn


def summarize(samples, minimum=5):
    if any(len(samples[n]) < minimum for n in ("A", "B")):
        raise ValueError(f"Not enough fresh readings: A={len(samples['A'])}, B={len(samples['B'])}; point not saved")
    return tuple(round(median(samples[n].values())) for n in ("A", "B"))


def collect(read, duration=20, minimum=5, focus=None):
    samples = {"A": {}, "B": {}}
    start = time.time()
    end = time.monotonic() + duration
    last_focus = 0.0
    while time.monotonic() < end:
        if focus and time.monotonic() - last_focus >= 10:
            focus()
            last_focus = time.monotonic()
        result = read()
        if result["ready"]:
            for node in ("A", "B"):
                data = result["nodes"][node]
                if data["timestamp"] is not None and data["timestamp"] >= start and data["age_s"] <= 5:
                    value = data["rssi"]
                    if isinstance(value, (float, int)) and math.isfinite(value) and -127 <= value <= 0:
                        samples[node][data["timestamp"]] = value
        time.sleep(.25)
    return summarize(samples, minimum), {node: len(values) for node, values in samples.items()}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--address", required=True)
    p.add_argument("--api-url", default="http://localhost:8000")
    p.add_argument("--check", action="store_true")
    p.add_argument("--x", type=float)
    p.add_argument("--y", type=float)
    p.add_argument("--label", default="")
    p.add_argument("--channel", type=int, help="target's observed 2.4 GHz channel (required when saving)")
    args = p.parse_args()
    if not args.check and any(v is None or not math.isfinite(v) or not 0 <= v <= 1 for v in (args.x, args.y)):
        p.error("Supply measured --x and --y coordinates between 0 and 1")
    if not args.check and (args.channel is None or not 1 <= args.channel <= 11):
        p.error("Supply the target's observed --channel (1–11)")
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    try:
        client.open(args.api_url.rstrip("/") + "/login", urllib.parse.urlencode({"username": AUTH_USERNAME, "password": AUTH_PASSWORD}).encode(), timeout=5).read()
        url = args.api_url.rstrip("/") + "/calibration/readings/" + urllib.parse.quote(args.address, safe="")
        def read():
            result = json.load(client.open(url, timeout=5))
            if args.channel is not None and any(result["nodes"][node]["channel"] != args.channel for node in ("A", "B")):
                result["ready"] = False
            return result
        if args.check:
            print(json.dumps(read(), indent=2))
            return
        print("Keep the phone still at the measured point for 20 seconds.", flush=True)
        def focus():
            endpoint = args.api_url.rstrip("/") + f"/calibration/focus/{args.channel}"
            client.open(urllib.request.Request(endpoint, data=b"", method="POST"), timeout=5).read()
        (a, b), counts = collect(read, focus=focus)
        conn = get_conn()
        load_grid(conn)
        if conn.execute("SELECT 1 FROM calibration_grid WHERE x=? AND y=? AND channel=?", (args.x, args.y, args.channel)).fetchone():
            raise ValueError("A calibration point already exists here; existing measurements were not overwritten")
        add_calibration_point(conn, args.x, args.y, a, b, f"{args.label}; transmitter={args.address}; samples={counts}", channel=args.channel)
        print(json.dumps({"saved": True, "x": args.x, "y": args.y, "channel": args.channel, "rssi_a": a, "rssi_b": b, "samples": counts}))
    except (OSError, ValueError) as exc:
        p.exit(1, f"Calibration not saved: {exc}\n")


if __name__ == "__main__":
    main()
