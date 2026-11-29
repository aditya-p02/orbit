"""Sidecar logic tests. Synthetic results are not real-phone accuracy measurements."""
import base64
import copy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from orbit.client_grouping.config import Settings
from orbit.client_grouping.core import Grouper
from orbit.client_grouping.fingerprint import parse
from scripts.mock.client_grouping_scenarios import probe, scenario


def process(rows, settings=Settings()):
    g = Grouper(settings)
    for row in rows:
        g.observe(row, row["timestamp"], row["node"])
    return g, g.snapshot(g.now + 2)


def raw_frame(raw):
    return {"data": base64.b64encode(raw).decode()}


def test_fingerprint_stability_and_order():
    a = probe("02:11:22:00:00:01", 100, 1)
    b = probe("02:11:22:00:00:02", 200, 99, ssid="other", channel=11)
    raw = base64.b64decode(b["data"]) + b"\x03\x01\x0b"
    b["data"] = base64.b64encode(raw).decode()
    assert parse(a).fine_hash == parse(b).fine_hash
    raw = bytes(24) + b"\x01\x01\x82\x7f\x01\x00\x01\x01\x84"
    fp = parse(raw_frame(raw))
    assert [i[0] for i in fp.fields["ies"]] == [1, 127, 1]
    assert fp.fine_hash != parse(raw_frame(bytes(24) + raw[27:] + raw[24:27])).fine_hash
    ext = parse(raw_frame(bytes(24) + b"\x01\x01\x82\xff\x03\x23\x01\x02"))
    assert ext.fields["ies"][-1][1] == 35


def test_fcs_and_truncation():
    raw = base64.b64decode(probe("02:11:22:00:00:01", 100, 1)["data"])
    assert parse(raw_frame(raw)).fields["fcs"] == "no_fcs"
    assert parse(raw_frame(raw + b"\xff\xff\xff\xff")).fields["fcs"] == "fcs_present"
    ambiguous = parse(raw_frame(bytes(24) + b"\x01\x01\x82\x00\x02ab"))
    assert ambiguous.fields["fcs"] == "fcs_unknown" and not ambiguous.complete
    assert not parse(raw_frame(raw + b"\xdd\xffabc")).complete
    assert not parse({"data": "!!!"}).complete
    fp = parse(probe("02:11:22:00:00:01", 100, 1, truncated=True))
    assert not fp.complete and fp.fields["truncated"]


def test_ht_and_wps():
    raw = bytes(24) + bytes([45, 26]) + b"\xff\xff" + bytes(24)
    uuid = bytes(range(16))
    value = bytes.fromhex("0050f20410470010") + uuid
    fp = parse(raw_frame(raw + bytes([221, len(value)]) + value))
    assert fp.fields["ht"][0]["short_gi_20"]
    assert fp.fields["wps_uuid_e"] == [uuid.hex()]


def test_bursts_and_cross_node_duplicate():
    a = probe("02:11:22:00:00:01", 100, 1)
    b = dict(a, node="B", timestamp=101.8, rssi=-60)
    g, _ = process([a, b])
    assert len(g.bursts) == 1 and g.bursts[0].count == 1
    assert set(g.bursts[0].samples) == {"A", "B"}
    g.observe(dict(a, seq=2), 105, "A")
    assert len(g.bursts) == 2


def test_scenarios_and_determinism():
    for name, addresses, groups, lower, upper in [
        ("rotating", 30, 1, 1, 1), ("different", 60, 2, 2, 2),
        ("identical", 60, 0, 2, 60), ("truncated", 30, 0, 1, 30),
        ("global", 1, 0, 1, 1)]:
        g, s = process(scenario(name))
        assert s == process(scenario(name))[1]
        assert s["observed_addresses"] == addresses and len(s["groups"]) == groups
        assert s["estimated_devices"] == {"lower": lower, "upper": upper}
        assert all(c["lower"] <= c["upper"] for c in s["classes"])
    assert not g.bursts[0].randomized


def test_no_fine_match_overlap_or_tie_links():
    a = probe("02:11:22:00:00:01", 100, 1)
    b = probe("02:11:22:00:00:02", 103, 2, profile=1)
    assert not process([a, b])[1]["groups"]
    b = dict(b, **probe("02:11:22:00:00:02", 103, 2))
    c = probe("02:11:22:00:00:03", 103, 2)
    assert not process([a, b, c])[1]["groups"]
    rows = [a, dict(a, timestamp=104, seq=2), dict(b, timestamp=101), dict(b, timestamp=105, seq=3)]
    assert not process(sorted(rows, key=lambda r: r["timestamp"]), Settings(burst_gap=5))[1]["groups"]


def test_cannot_link_transitive_and_edge_removal():
    # A returns while C is active: A->B->C must not collapse concurrent A/C.
    rows = [probe("02:11:22:00:00:01", 100, 1),
            probe("02:11:22:00:00:02", 103, 100),
            probe("02:11:22:00:00:03", 106, 200),
            probe("02:11:22:00:00:03", 109, 201),
            probe("02:11:22:00:00:01", 107, 300),
            probe("02:11:22:00:00:01", 110, 301)]
    rows.sort(key=lambda r: r["timestamp"])
    g, s = process(rows, Settings(burst_gap=3.1))
    s = g.snapshot(g.now + 6)
    assert g.contradictions
    assert s["estimated_devices"]["lower"] <= s["estimated_devices"]["upper"]
    g, s = process(scenario())
    e = s["groups"][0]["edges"][0]
    g.removed.add((e["source"], e["target"]))
    assert len(g.snapshot()["groups"]) != 1 or len(g.snapshot()["groups"][0]["addresses"]) < 30


def test_ttl_annotations_and_exact_labels():
    rows = scenario()
    g = Grouper(labels={rows[0]["a2"]: "demo phone"})
    for e in rows:
        g.observe(e, e["timestamp"], e["node"])
    s = g.snapshot(g.now + 2)
    assert len(s["identities"]) == 1
    assert g.annotation(rows[-1]["a2"])["addresses_in_class_in_window"] == 30
    assert g.annotation(rows[-1]["a2"])["aggregate_probe_rate"] > 0
    g.evict(g.now + 1801)
    assert not g.bursts and not g.snapshot()["groups"]


def test_subscriber_exception_isolation():
    from orbit.ingestion.serial_reader import IngestionQueue, NodeReaderThread
    from orbit.ingestion.frame_source import FrameSource
    import json
    class Source(FrameSource):
        node_id = "A"
        def lines(self):
            yield json.dumps(scenario()[0])
    sink = IngestionQueue()
    sink.client_observer = lambda item: (_ for _ in ()).throw(RuntimeError("boom"))
    reader = NodeReaderThread(Source(), sink)
    reader.run()
    assert reader.frames_read == 1 and sink.qsize() == 1
    from scripts.client_grouping_baseline import replay
    item = sink.get()
    assert replay([dict(item.envelope, timestamp=item.laptop_recv_ts)])["clients"] == 1


def test_runtime_copies_and_drop_oldest():
    from orbit.client_grouping.runtime import Runtime
    from orbit.ingestion.serial_reader import IngestedFrame
    import queue
    runtime = object.__new__(Runtime)
    runtime.queue = queue.Queue(1)
    runtime.dropped = 0
    row = scenario()[0]
    original = copy.deepcopy(row)
    runtime.submit(IngestedFrame(row, 100, "A"))
    row["nested"] = [1]
    assert runtime.queue.queue[0][0] == original
    runtime.submit(IngestedFrame(row, 101, "A"))
    assert runtime.dropped == 1 and runtime.queue.get()[1] == 101


def test_supporting_evidence_and_neutral_sequence():
    a = probe("02:11:22:00:00:01", 100, 300)
    b = probe("02:11:22:00:00:02", 104, 1)
    # Sequence discontinuity is neutral: two-node RSSI alone can support a link.
    rows = [a, dict(a, node="B", rssi=-60), b, dict(b, node="B", rssi=-60)]
    g, s = process(rows)
    assert s["groups"][0]["edges"][0]["points"] == 3
    b["seq"] = 301
    _, s = process([a, dict(a, node="B", rssi=-60), b, dict(b, node="B", rssi=-60)])
    assert s["groups"][0]["label"] == "probable"
    assert s["groups"][0]["edges"][0]["points"] == 5
    assert not process([a, dict(b, rssi=-90, seq=1)])[1]["groups"]
    g.observe(dict(a, subtype=8), 110, "A")
    assert all(b.randomized for b in g.bursts)  # beacon did not create a candidate


def test_modulo_sequence_window_and_timing_boundary():
    a = probe("02:11:22:00:00:01", 100, 4095)
    b = probe("02:11:22:00:00:02", 101, 1)
    assert process([a, b])[1]["groups"]
    assert not process([a, dict(b, timestamp=131)])[1]["groups"]
    _, s = process(scenario("identical"))
    assert s["classes"][0]["description"].startswith("2+")


def test_active_burst_cannot_retain_samples_past_ttl():
    g = Grouper(Settings(ttl=5, burst_gap=10))
    row = probe("02:11:22:00:00:01", 100, 1)
    g.observe(row, 100, "A")
    g.observe(dict(row, seq=2), 104, "A")
    g.evict(106)
    assert not g.bursts


def test_startup_failure_does_not_break_subscription_caller(monkeypatch):
    from orbit.client_grouping import runtime
    from orbit.ingestion.serial_reader import IngestionQueue
    monkeypatch.setattr(runtime, "client_grouping", Settings(enabled=True))
    def fail():
        raise ValueError("invalid labels file")
    monkeypatch.setattr(runtime, "get_runtime", fail)
    sink = IngestionQueue()
    runtime.subscribe(sink)
    assert not hasattr(sink, "client_observer")
