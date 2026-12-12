import json
import socket
import threading

from orbit.ingestion.frame_source import NetworkFrameSource
from orbit.ingestion.serial_reader import IngestionQueue, NodeReaderThread
from scripts.run_pipeline import make_focus_callback
from types import SimpleNamespace


def test_forwarded_node_b_line_reaches_reader_after_reconnect():
    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    listener.close()
    source = NetworkFrameSource("B", "127.0.0.1", port)
    reader = NodeReaderThread(source, IngestionQueue())
    lines = []
    def receive_two():
        stream = source.lines()
        lines.extend((next(stream), next(stream)))

    thread = threading.Thread(target=receive_two, daemon=True)
    thread.start()
    for _ in range(20):
        try:
            for rssi in (-60, -61):
                with socket.create_connection(("127.0.0.1", port), timeout=0.1) as sock:
                    sock.sendall(json.dumps({"node": "B", "type": "ble", "addr": "021122334455", "rssi": rssi}).encode() + b"\n")
            break
        except ConnectionRefusedError:
            threading.Event().wait(0.01)
    thread.join(2)
    source.close()
    assert len(lines) == 2
    assert [reader._parse_line(line)["rssi"] for line in lines] == [-60, -61]


def test_suspicious_node_a_ap_focuses_remote_b_once():
    source = NetworkFrameSource("B")
    commands = []
    source.send_command = lambda command: commands.append(command) or True
    focus = make_focus_callback(source, home_channel=6)
    ap = SimpleNamespace(device_type="AP")
    observed = SimpleNamespace(node_id="A", subtype=8, channel_reported=11)
    focus(ap, observed)
    focus(ap, observed)
    focus(ap, SimpleNamespace(node_id="A", subtype=8, channel_reported=6))
    focus(ap, SimpleNamespace(node_id="B", subtype=8, channel_reported=3))
    assert commands == ["FOCUS 11 10000"]


def test_network_focus_command_requires_connection():
    source = NetworkFrameSource("B")
    assert not source.send_command("FOCUS 11 10000")
    sent = []
    source._conn = SimpleNamespace(sendall=sent.append)
    assert source.send_command("FOCUS 11 10000")
    assert sent == [b"FOCUS 11 10000\n"]


def test_discovery_focus_samples_named_aps_and_shares_alert_cooldown():
    import time
    source = NetworkFrameSource("B")
    commands = []
    source.send_command = lambda command: commands.append(command) or True
    focus = make_focus_callback(source, home_channel=6)
    target = SimpleNamespace(device_type="AP", ssid="ORBIT_SECURE", channel=11, score=0, last_seen=time.time())
    focus.survey([target])
    focus.survey([target])
    assert commands == ["FOCUS 11 10000"]
