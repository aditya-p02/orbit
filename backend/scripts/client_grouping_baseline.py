"""Replay grouping fixtures through the unchanged detector, without SQLite writes."""
import json
from orbit.detection.engine import DetectionEngine
from orbit.ingestion.serial_reader import IngestedFrame
from scripts.mock.client_grouping_scenarios import scenario


def replay(frames, observer=None):
    engine = DetectionEngine()
    alerts = []
    engine.on_alert = lambda dev, hits, frame, narration: alerts.append({
        "address": dev.bssid, "score": dev.score,
        "evidence": [(h.rule, h.points, h.detail) for h in hits], "narration": narration})
    for row in frames:
        if observer is not None:
            observer(row, row["timestamp"], row["node"])
        engine._process(IngestedFrame(row, row["timestamp"], row["node"]))
    return {"clients": sum(d.device_type == "Client" for d in engine.registry.all_devices()),
            "alerts": alerts, "karma_sources": len(engine.karma._records),
            "devices": [{"address": d.bssid, "score": d.score, "state": d.state.value,
                         "evidence": [(rule, points) for rule, points in d.evidence]}
                        for d in engine.registry.all_devices()]}


if __name__ == "__main__":
    print(json.dumps(replay(scenario()), sort_keys=True))
