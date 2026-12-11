import sys
from pathlib import Path
import pytest
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from scripts.calibrate_location import summarize


def test_near_node_readings_outside_the_measured_range_do_not_get_a_distance():
    from orbit.detection.heatmap import GridPoint, LocationTracker
    tracker = LocationTracker()
    address = "C27AD63F15C3"
    grid = [GridPoint(0, .5, -65, -69), GridPoint(1, .5, -70, -67), GridPoint(.5, 1, -40, -64)]
    tracker.update_rssi(address, "A", -65)
    tracker.update_rssi(address, "B", -69)
    assert tracker.estimate(address, grid) is not None
    tracker.update_rssi(address, "A", -24)
    tracker.update_rssi(address, "B", -65)
    assert tracker.estimate(address, grid) is None
    assert address not in tracker.all_estimates()


@pytest.mark.parametrize("rssi_a,rssi_b,age_a,status", [
    (-65, -69, 0, "estimated"),
    (-24, -65, 0, "outside_calibration"),
    (-65, -69, 6, "waiting_for_nodes"),
])
def test_map_keeps_live_signals_when_position_is_unavailable(monkeypatch, rssi_a, rssi_b, age_a, status):
    import asyncio
    import time
    from types import SimpleNamespace
    from orbit.api import main
    from orbit.detection import heatmap
    from orbit.storage import db
    address = "C27AD63F15C3"
    tracker = heatmap.LocationTracker()
    tracker.update_rssi(address, "A", rssi_a, time.time() - age_a, channel=6)
    tracker.update_rssi(address, "B", rssi_b, channel=6)
    monkeypatch.setattr(main, "LOCATION_TARGET", address)
    monkeypatch.setattr(db, "get_conn", lambda: None)
    monkeypatch.setattr(heatmap, "load_grid", lambda conn: [
        heatmap.GridPoint(0, .5, -65, -69, 6), heatmap.GridPoint(1, .5, -70, -67, 6), heatmap.GridPoint(.5, 1, -40, -64, 6),
    ])
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(pipeline=SimpleNamespace(engine=SimpleNamespace(heatmap=tracker)))))
    result = asyncio.run(main.get_heatmap(request, "admin"))
    reading, = result["readings"]
    assert reading["rssi_a"] == rssi_a and reading["rssi_b"] == rssi_b
    assert reading["age_a_s"] >= age_a and reading["position_status"] == status
    assert bool(result["estimates"]) == (status == "estimated")


def test_medians_need_independent_fresh_readings_from_each_node():
    assert summarize({"A": {i: -50 for i in range(5)}, "B": {i: -70 for i in range(5)}}) == (-50, -70)
    with pytest.raises(ValueError, match="point not saved"):
        summarize({"A": {1: -50}, "B": {}})


def test_readings_are_authenticated_and_report_freshness():
    import time
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from orbit.api.main import current_user
    from orbit.api.auth import make_token
    from orbit.api.calibration import make_calibration_router
    from orbit.detection.heatmap import LocationTracker
    app = FastAPI()
    app.include_router(make_calibration_router(current_user))
    tracker = LocationTracker()
    app.state.pipeline = SimpleNamespace(engine=SimpleNamespace(heatmap=tracker))
    client = TestClient(app)
    url = "/calibration/readings/C27AD63F15C3"
    assert client.get(url).status_code == 401
    client.cookies.set("orbit_token", make_token("admin"))
    assert not client.get(url).json()["ready"]
    tracker.update_rssi("C27AD63F15C3", "A", -50)
    tracker.update_rssi("C27AD63F15C3", "B", -60)
    data = client.get(url).json()
    assert data["ready"] and data["nodes"]["B"]["rssi"] == -60
    tracker.update_rssi("C27AD63F15C3", "B", -60, time.time() - 60)
    assert not client.get(url).json()["ready"]
    assert client.get("/calibration/readings/invalid").status_code == 422


def test_phone_specific_calibration_does_not_locate_other_transmitters(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from orbit.api import main
    from orbit.detection import heatmap
    from orbit.storage import db
    tracker = heatmap.LocationTracker()
    for address in ("C27AD63F15C3", "001122334455"):
        tracker.update_rssi(address, "A", -50, channel=6)
        tracker.update_rssi(address, "B", -60, channel=6)
    monkeypatch.setattr(main, "LOCATION_TARGET", "C27AD63F15C3")
    monkeypatch.setattr(db, "get_conn", lambda: None)
    monkeypatch.setattr(heatmap, "load_grid", lambda conn: [heatmap.GridPoint(0, 0, -50, -60, 6)] * 3)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(pipeline=SimpleNamespace(engine=SimpleNamespace(heatmap=tracker)))))
    result = asyncio.run(main.get_heatmap(request, "admin"))
    assert [e["bssid"] for e in result["estimates"]] == ["C27AD63F15C3"]


def test_cross_channel_readings_never_get_a_position(monkeypatch):
    import asyncio
    from types import SimpleNamespace
    from orbit.api import main
    from orbit.detection import heatmap
    from orbit.storage import db
    tracker = heatmap.LocationTracker()
    address = "C27AD63F15C3"
    tracker.update_rssi(address, "A", -50, channel=11)
    tracker.update_rssi(address, "B", -60, channel=6)
    assert address not in tracker.ready_bssids()
    monkeypatch.setattr(main, "LOCATION_TARGET", address)
    monkeypatch.setattr(db, "get_conn", lambda: None)
    monkeypatch.setattr(heatmap, "load_grid", lambda conn: [heatmap.GridPoint(0, 0, -50, -60, 6)] * 3)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(pipeline=SimpleNamespace(engine=SimpleNamespace(heatmap=tracker)))))
    result = asyncio.run(main.get_heatmap(request, "admin"))
    assert not result["estimates"]
    assert result["readings"][0]["position_status"] == "different_channels"
    tracker.update_rssi(address, "B", -60, channel=11)
    result = asyncio.run(main.get_heatmap(request, "admin"))
    assert result["readings"][0]["position_status"] == "uncalibrated_channel"


def test_calibration_grid_keeps_channels_separate():
    import sqlite3
    from orbit.detection.heatmap import add_calibration_point, load_grid
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    add_calibration_point(conn, 0, 0, -50, -60, channel=6)
    add_calibration_point(conn, 0, 0, -55, -65, channel=11)
    assert [point.channel for point in load_grid(conn)] == [6, 11]


def test_legacy_grid_is_unassigned_to_any_measured_channel():
    import sqlite3
    from orbit.detection.heatmap import load_grid
    conn = sqlite3.connect(":memory:")
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE calibration_grid (x REAL, y REAL, rssi_a INTEGER, rssi_b INTEGER, label TEXT, added_at REAL)")
    conn.execute("INSERT INTO calibration_grid VALUES (0, 0, -50, -60, '', 0)")
    assert load_grid(conn)[0].channel == 0


def test_manual_focus_is_authenticated_and_requires_calibration_mode(monkeypatch):
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from orbit.api.main import current_user
    from orbit.api.auth import make_token
    from orbit.api import calibration
    commands = []
    app = FastAPI()
    app.include_router(calibration.make_calibration_router(current_user))
    app.state.pipeline = SimpleNamespace(node_b_source=SimpleNamespace(send_command=lambda command: commands.append(command) or True))
    client = TestClient(app)
    assert client.post("/calibration/focus/11").status_code == 401
    client.cookies.set("orbit_token", make_token("admin"))
    assert client.post("/calibration/focus/11").status_code == 403
    monkeypatch.setattr(calibration, "CALIBRATION_ENABLED", True)
    assert client.post("/calibration/focus/12").status_code == 422
    assert client.post("/calibration/focus/11").json() == {"channel": 11, "duration_s": 15}
    assert commands == ["FOCUS 11 15000"]
