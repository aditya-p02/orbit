from orbit.detection.engine import DetectionEngine
from orbit.ingestion.serial_reader import IngestedFrame, IngestionQueue, NodeReaderThread
from scripts.mock.mock_sniffer import emit_ble
from test_detection import beacon_frame, make_whitelist, TRUSTED_SSID, TRUSTED_BSSID, EVIL_BSSID


def test_ble_envelope_reaches_engine(capsys):
    emit_ble("B", "02:11:22:33:44:55", -63)
    line = capsys.readouterr().out
    reader = NodeReaderThread(type("Source", (), {"node_id": "B"})(), IngestionQueue())
    envelope = reader._parse_line(line)
    assert envelope is not None
    persisted = []
    engine = DetectionEngine(on_ble=persisted.append)
    engine._process(IngestedFrame(envelope, 123.0, "B"))
    devices = engine.registry.all_devices()
    assert len(devices) == 1
    assert devices[0].device_type == "BLE"
    assert devices[0].bssid == "021122334455"
    assert [(frame.address, frame.laptop_recv_ts) for frame in persisted] == [("02:11:22:33:44:55", 123.0)]


def test_malformed_ble_does_not_enter_engine():
    engine = DetectionEngine()
    engine._process(IngestedFrame({"type": "ble", "addr": "invalid", "rssi": "bad"}, 123.0, "B"))
    assert engine._frames_processed == 0


def test_invalid_ble_address_is_rejected():
    engine = DetectionEngine()
    engine._process(IngestedFrame({"type": "ble", "node": "B", "addr": "not-a-mac", "rssi": -63}, 123.0, "B"))
    assert engine.registry.all_devices() == []


def test_reader_rejects_wrong_node(capsys):
    emit_ble("A", "02:11:22:33:44:55", -63)
    reader = NodeReaderThread(type("Source", (), {"node_id": "B"})(), IngestionQueue())
    assert reader._parse_line(capsys.readouterr().out) is None


def test_ble_correlation_scores_the_observed_wifi_ap_once():
    engine = DetectionEngine(whitelist=make_whitelist())
    engine.feed(beacon_frame(TRUSTED_SSID, TRUSTED_BSSID, 6))
    for i, rssi in enumerate((-75, -62, -48)):
        frame = beacon_frame(TRUSTED_SSID, EVIL_BSSID, 11, rssi=rssi, open_net=True)
        frame.laptop_recv_ts = 100 + i
        engine.feed(frame)
    for i, rssi in enumerate((-80, -65, -50)):
        engine._process(IngestedFrame(
            {"type": "ble", "node": "B", "addr": "02:11:22:33:44:55", "rssi": rssi},
            103 + i, "B"))
    ap = next(dev for dev in engine.registry.all_devices() if dev.bssid == EVIL_BSSID.replace(":", ""))
    assert [rule for rule, _ in ap.evidence].count("ble_wifi_correlation") == 1
