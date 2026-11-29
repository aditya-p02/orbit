import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def run(code, enabled):
    env = dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parents[1]),
               ORBIT_CLIENT_GROUPING_ENABLED=str(enabled).lower())
    subprocess.run([sys.executable, "-c", code], env=env, check=True, timeout=20)


def test_flag_off_inert():
    run('''
import sys, threading
from orbit.api.main import app
from orbit.ingestion.serial_reader import IngestionQueue, start_readers
q=IngestionQueue()
assert start_readers([],q)==[]
assert not hasattr(q,"client_observer")
assert "orbit.client_grouping.runtime" not in sys.modules
assert not any(t.name=="orbit-client-grouping" for t in threading.enumerate())
assert not any(p.startswith("/api/client-groups") for p in app.openapi()["paths"])
''', False)


def test_router_auth_detail_and_remove():
    run('''
import time
from fastapi.testclient import TestClient
from orbit.api.main import app, current_user
from orbit.client_grouping.runtime import get_runtime
from scripts.mock.client_grouping_scenarios import scenario
c=TestClient(app)
assert c.get("/api/client-groups/status").status_code==401
app.dependency_overrides[current_user]=lambda:"test"
r=get_runtime()
with r.lock:
 rows=scenario()
 shift=time.time()-rows[-1]["timestamp"]-3
 for e in rows: r.grouper.observe(e,e["timestamp"]+shift,e["node"])
 r.grouper.evict(time.time())
assert c.get("/api/client-groups/status").json()["enabled"]
s=c.get("/api/client-groups").json()
assert s["observed_addresses"]==30
g=s["groups"][0]
assert c.get("/api/client-groups/"+g["id"]).status_code==200
assert c.get("/api/client-groups/annotation/"+g["addresses"][0]).json()["group_id"]==g["id"]
assert c.get("/api/client-groups/annotation/bad").status_code==422
assert c.get("/api/client-groups/missing").status_code==404
edge=g["edges"][0]
assert c.post("/api/client-groups/remove-edge",json={"source":edge["source"],"target":edge["target"]}).status_code==200
r.close()
''', True)


def test_evaluation_metrics_and_csv(tmp_path):
    import csv
    from orbit.client_grouping.evaluate import evaluate, metrics, read
    from scripts.mock.client_grouping_scenarios import scenario
    assert metrics(["a", "a", "b", "b"], [1, 1, 2, 2])["v_measure"] == 1
    assert metrics(["a", "a", "b", "b"], [1, 2, 3, 4])["completeness"] < 1
    assert metrics(["a", "a", "b", "b"], [1, 1, 1, 1])["homogeneity"] == 0
    for name in ("rotating", "different", "identical", "truncated", "global"):
        result = evaluate(scenario(name))
        assert result["range_contains_truth"]
    path = tmp_path / "capture.csv"
    rows = scenario()
    with path.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    assert evaluate(read(path)) == evaluate(rows)
    result = subprocess.run([sys.executable, "-m", "orbit.client_grouping.evaluate", str(path)],
                            env=dict(os.environ, PYTHONPATH=str(Path(__file__).resolve().parents[1])),
                            text=True, capture_output=True, check=True, timeout=20)
    import json
    assert json.loads(result.stdout)["range_contains_truth"]
