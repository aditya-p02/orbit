"""Regression coverage for trailing capture bytes overwriting a real SSID."""
import base64
from pathlib import Path
import subprocess
import sys
import os

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.mock.frame_builders import build_beacon_or_probe_resp
from orbit.parsing.frame_parser import parse_frame, _walk_ies
from orbit.detection.state_machine import DeviceRegistry


def test_trailing_ssid_cannot_overwrite_real_name():
    raw = build_beacon_or_probe_resp(is_probe_resp=False, bssid="C2:7A:D6:3F:15:C3",
                                    ssid="ORBIT_SECURE", channel=11, seq_num=1)
    for tail in (b"\x00\x00\x78\x56", b"\x00\x02V\xff", b"\x00\x20bad"):
        f = parse_frame({"node": "A", "subtype": 8, "seq": 1, "rssi": -33, "ch": 11,
                         "a1": "FFFFFFFFFFFF", "a2": "C27AD63F15C3", "a3": "C27AD63F15C3",
                         "data": base64.b64encode(raw + tail).decode()}, 100)
        assert f.ssid == "ORBIT_SECURE"


def test_hidden_and_partial_ssids():
    assert _walk_ies(b"\x00\x00\x00\x02xx", 0)[0] == b""
    assert 0 not in _walk_ies(b"\x00\x10short", 0)
    assert 0 not in _walk_ies(b"\x00\x21" + bytes(33), 0)


def test_registry_recovers_corrupt_label_without_accepting_new_corruption():
    registry = DeviceRegistry()
    device = registry.get_or_create("C27AD63F15C3", "V\ufffd")
    registry.get_or_create(device.bssid, "ORBIT_SECURE")
    assert device.ssid == "ORBIT_SECURE"
    registry.get_or_create(device.bssid, "bad\ufffd")
    assert device.ssid == "ORBIT_SECURE"


def test_baseline_preload_isolates_database(tmp_path):
    baseline = Path("/tmp/orbit-grouping-baseline")
    if not (baseline / "api_main.py").exists():
        import pytest
        pytest.skip("Saved pre-feature source only exists on the development host")
    code = '''from scripts.verify_client_grouping_regression import preload
import os
original=os.environ['ORBIT_DB_PATH']
preload('/tmp/orbit-grouping-baseline')
from orbit.storage.db import _DB_PATH
assert str(_DB_PATH)!=original
assert 'orbit-regression-' in str(_DB_PATH)
'''
    subprocess.run([sys.executable, "-c", code], check=True, timeout=20,
                   env=dict(os.environ, ORBIT_DB_PATH=str(tmp_path / "must-not-touch.db"),
                            PYTHONPATH=str(Path(__file__).resolve().parents[1])))
    assert not (tmp_path / "must-not-touch.db").exists()
