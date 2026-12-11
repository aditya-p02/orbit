from orbit.detection.engine import DetectionEngine
from orbit.detection.evidence import ManagementFloodTracker
from scripts.mock.frame_builders import build_probe_req
from orbit.parsing.frame_parser import parse_frame

from test_detection import beacon_frame, TRUSTED_SSID, TRUSTED_BSSID


def test_normal_beacons_and_cross_node_copies_do_not_flood():
    tracker = ManagementFloodTracker()
    for seq in range(50):
        frame = beacon_frame(TRUSTED_SSID, TRUSTED_BSSID, 6)
        frame.seq_num = seq
        assert tracker.observe(frame, 100 + seq / 10) is None
        assert tracker.observe(frame, 100 + seq / 10 + 0.01) is None


def test_beacon_flood_reaches_suspicious_state():
    engine = DetectionEngine()
    for seq in range(80):
        frame = beacon_frame("LabFlood", "02:11:22:33:44:55", 6)
        frame.seq_num = seq
        frame.laptop_recv_ts = 100 + seq / 20
        engine.feed(frame)
    dev = engine.registry.get_or_create("02:11:22:33:44:55")
    assert ("beacon_flood", 40) in dev.evidence
    assert dev.state.value == "Suspicious"


def test_probe_flood_reaches_suspicious_client_state():
    engine = DetectionEngine()
    for seq in range(50):
        raw = build_probe_req(client_mac="02:11:22:33:44:66", ssid="", seq_num=seq)
        frame = parse_frame({"node": "A", "rssi": -50, "ch": 6, "subtype": 4,
                             "seq": seq, "a1": "FFFFFFFFFFFF", "a2": "021122334466",
                             "a3": "FFFFFFFFFFFF", "data": base64.b64encode(raw).decode()},
                            100 + seq / 20)
        engine.feed(frame)
    dev = next(dev for dev in engine.registry.all_devices() if dev.bssid == "021122334466")
    assert ("probe_flood", 40) in dev.evidence
    assert dev.device_type == "Client"
import base64

