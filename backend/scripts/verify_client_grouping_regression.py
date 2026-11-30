"""Compare pre-hook saved source with current code using injected replay times.

Before implementation save api/main.py and ingestion/serial_reader.py in a directory
as api_main.py and serial_reader.py. Pass that directory as --baseline.
This verifier never modifies repository source or the live database.
"""
import argparse
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def preload(directory):
    # API imports can precede test fixtures: isolate storage before any DB module loads.
    if "orbit.storage.db" in sys.modules:
        raise RuntimeError("Baseline preload requires a fresh process for database isolation")
    storage = tempfile.TemporaryDirectory(prefix="orbit-regression-")
    import atexit
    atexit.register(storage.cleanup)
    os.environ["ORBIT_DB_PATH"] = str(Path(storage.name) / "orbit.db")
    for module, name in [("orbit.ingestion.serial_reader", "serial_reader.py"), ("orbit.api.main", "api_main.py")]:
        spec = importlib.util.spec_from_file_location(module, Path(directory) / name)
        loaded = importlib.util.module_from_spec(spec)
        sys.modules[module] = loaded
        spec.loader.exec_module(loaded)


def result(capture):
    from orbit.api.main import app
    from scripts.client_grouping_baseline import replay
    rows = [json.loads(line) for line in Path(capture).read_text().splitlines()]
    sidecar = None
    if os.environ.get("ORBIT_CLIENT_GROUPING_ENABLED") == "true":
        from orbit.client_grouping.core import Grouper
        sidecar = Grouper()
    with contextlib.redirect_stdout(io.StringIO()):
        output = replay(rows, sidecar.observe if sidecar else None)
    return {"detection": output, "openapi": app.openapi(),
            "sidecar_probe_frames": sum(sidecar.counters[k] for k in ("no_fcs", "fcs_present", "fcs_unknown")) if sidecar else 0,
            "runtime_loaded": "orbit.client_grouping.runtime" in sys.modules}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--baseline")
    p.add_argument("--capture", required=True)
    p.add_argument("--child", action="store_true")
    p.add_argument("--original", action="store_true")
    p.add_argument("--record-default", action="store_true")
    args = p.parse_args()
    if args.record_default:
        process = subprocess.Popen([sys.executable, "-m", "scripts.mock.mock_sniffer", "--node", "A", "--speed", "100", "--seed", "42"], stdout=subprocess.PIPE)
        try:
            output, _ = process.communicate(timeout=2)
        except subprocess.TimeoutExpired:
            process.terminate()
            output, _ = process.communicate(timeout=5)
        rows = []
        for line in output.splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            row["timestamp"] = 1700000000 + len(rows) * .05
            rows.append(json.dumps(row))
        Path(args.capture).write_text("\n".join(rows) + "\n")
    if args.child:
        if args.original:
            preload(args.baseline)
        print(json.dumps(result(args.capture), sort_keys=True))
        return
    outputs = []
    for mode in ("original", "off", "on"):
        env = dict(os.environ, ORBIT_CLIENT_GROUPING_ENABLED="true" if mode == "on" else "false")
        command = [sys.executable, "-m", "scripts.verify_client_grouping_regression", "--child", "--capture", args.capture]
        if mode == "original":
            command += ["--original", "--baseline", args.baseline]
        outputs.append(json.loads(subprocess.check_output(command, env=env, text=True)))
    old, off, on = outputs
    assert old["detection"] == off["detection"] == on["detection"]
    assert old["openapi"] == off["openapi"]
    assert not off["runtime_loaded"]
    assert on["sidecar_probe_frames"] > 0
    print(json.dumps({"replay_equal_original_off_on": True, "openapi_equal_original_off": True,
                      "off_runtime_loaded": False, "sidecar_probe_frames": on["sidecar_probe_frames"],
                      "records": len(Path(args.capture).read_text().splitlines())}))


if __name__ == "__main__":
    main()
