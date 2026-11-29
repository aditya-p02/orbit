"""Opt-in, deterministic grouping fixtures; never part of mock_sniffer defaults."""
import base64
import json
from scripts.mock.frame_builders import build_probe_req


def probe(address, ts, seq, profile=0, node="A", rssi=-50, channel=6,
          ssid="ORBIT_LAB", truncated=False):
    raw = build_probe_req(client_mac=address, ssid=ssid, seq_num=seq)
    raw += bytes.fromhex("010882848b960c121824")
    ht = bytes([profile + 1, 0]) + bytes(24)
    raw += bytes([45, len(ht)]) + ht
    raw += bytes.fromhex("7f080000000000000040dd080050f204104a0001")
    if truncated:
        raw += bytes([221, 255]) + bytes(255)
        raw = raw[:320]
    return {"node": node, "rssi": rssi, "ch": channel, "subtype": 4,
            "seq": seq, "a1": "FFFFFFFFFFFF", "a2": address.replace(":", ""),
            "a3": "FFFFFFFFFFFF", "len": len(raw),
            "data": base64.b64encode(raw).decode(), "timestamp": ts,
            "true_device": f"phone-{profile}"}


def scenario(name="rotating"):
    if name == "global":
        return [probe("00:11:22:33:44:55", 100, 1)]
    frames = []
    for i in range(30):
        profiles = (0, 1) if name == "different" else (0, 0) if name == "identical" else (0,)
        for phone, profile in enumerate(profiles):
            addr = f"02:11:22:{phone:02X}:00:{i:02X}"
            for j in range(3):
                row = probe(addr, 100 + i * 3 + j * .6, i * 100 + j,
                            profile, truncated=name == "truncated")
                row["true_device"] = f"phone-{phone}"
                frames.append(row)
    return sorted(frames, key=lambda f: f["timestamp"])


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--scenario", choices=["rotating", "different", "identical", "truncated", "global"], default="rotating")
    for frame in scenario(parser.parse_args().scenario):
        print(json.dumps(frame))
