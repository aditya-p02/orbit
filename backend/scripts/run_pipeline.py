#!/usr/bin/env python3
"""
ORBIT — full pipeline runner.

Modes:
  mock (default)   — mock sniffer → ingestion → detection → console + API
  hardware         — two local serial nodes, or Node A serial + Node B network → detection → API

Usage:
    cd backend
    python -m scripts.run_pipeline                    # mock, console only
    python -m scripts.run_pipeline --api              # mock + FastAPI on :8000
    python -m scripts.run_pipeline --mode hardware --node-a-port /dev/ttyUSB0 \
        --node-b-port /dev/ttyUSB1 --api

Options:
    --evil-twin-at N   seconds before evil twin goes live (default 10)
    --speed N          simulation speed multiplier (default 5.0)
    --duration N       stop after N real seconds (default 60; 0=run forever)
    --api              also start uvicorn on port 8000
    --port N           API port (default 8000)
    --mode {mock,hardware}
    --node-a-port PATH
    --node-b-port PATH   use local USB for Node B; omit for network forwarder
"""

from __future__ import annotations

import argparse
import os
import asyncio
import threading
import time
from pathlib import Path
import sys

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from orbit.ingestion.frame_source import FrameSource, ProcessFrameSource
from orbit.ingestion.serial_reader import IngestionQueue, start_readers
from orbit.detection.engine import DetectionEngine
from orbit.detection.whitelist import build_default_whitelist
from orbit.storage.db import get_conn, init_db
from orbit.storage import queries as q
from orbit.config.settings import (
    DEVICE_ACTIVE_WINDOW_S,
    DEVICE_RETENTION_S,
    NODE_OFFLINE_AFTER_S,
    NODE_A_PORT,
    NODE_B_PORT,
    NODE_B_NETWORK_PORT,
    SERIAL_BAUD,
)


def make_on_alert(loop: asyncio.AbstractEventLoop | None, pipeline_state=None, on_focus=None):
    """
    Returns the callback passed to DetectionEngine(on_alert=...).
    Persists every alert to SQLite, updates the device row,
    inserts a timeline observation, and pushes over WebSocket.
    """
    from orbit.api.main import _push_alert, _push_device, _push_timeline_event

    def on_alert(dev, hits, frame, narration=None):
        if on_focus:
            on_focus(dev, frame)
        conn = get_conn()
        ts = frame.laptop_recv_ts or time.time()

        # build evidence list for storage
        evidence = [
            {"rule": rule, "points": pts,
             "detail": next((h.detail for h in hits if h.rule == rule), "")}
            for rule, pts in dev.evidence
        ]

        # upsert device
        q.upsert_device(
            conn,
            mac=dev.bssid, ssid=dev.ssid,
            state=dev.state.value, score=dev.score,
            vendor=dev.vendor or getattr(frame, "vendor_addr2", None),
            channel=dev.channel,
            rssi=dev.rssi,
            device_type=dev.device_type,
            ts=ts,
        )

        # insert alert
        alert_id = q.insert_alert(
            conn,
            device_mac=dev.bssid, ssid=dev.ssid, bssid=dev.bssid,
            score=dev.score, evidence=evidence, narration=narration, ts=ts,
        )

        # insert timeline observation for each new hit
        for hit in hits:
            obs_id = q.insert_observation(
                conn,
                device_mac=dev.bssid,
                event_type=hit.rule,
                detail=hit.detail,
                score=hit.points,
                ts=ts,
            )
            if loop:
                event_row = {"id": obs_id, "device_mac": dev.bssid,
                             "event_type": hit.rule, "detail": hit.detail,
                             "score": hit.points, "timestamp": ts}
                asyncio.run_coroutine_threadsafe(_push_timeline_event(event_row), loop)

        if loop:
            alert_row = q.get_alert(conn, alert_id)
            device_row = q.get_device(conn, dev.bssid)
            asyncio.run_coroutine_threadsafe(_push_alert(alert_row), loop)
            asyncio.run_coroutine_threadsafe(_push_device(device_row), loop)

    return on_alert


def make_focus_callback(source: FrameSource, home_channel: int):
    """Briefly place Node B on Node A's suspicious AP channel, then firmware returns home."""
    last_focus = float("-inf")

    def focus(dev, frame):
        nonlocal last_focus
        channel = getattr(frame, "channel_reported", 0)
        now = time.monotonic()
        if (getattr(frame, "node_id", None) != "A"
                or getattr(frame, "subtype", None) not in (5, 8)
                or getattr(dev, "device_type", None) != "AP"
                or channel not in range(1, 12) or channel == home_channel
                or now - last_focus < 30):
            return
        if source.send_command(f"FOCUS {channel} 10000"):
            last_focus = now
            print(f"[ORBIT] Node B focusing channel {channel} for 10s after Node A alert")

    surveyed = {}

    def survey(devices):
        nonlocal last_focus
        now = time.monotonic()
        if now - last_focus < 30:
            return
        candidates = [d for d in devices if d.device_type == "AP" and d.ssid
                      and d.channel in range(1, 12) and d.channel != home_channel
                      and time.time() - d.last_seen < 30]
        if not candidates:
            return
        target = min(candidates, key=lambda d: (surveyed.get(d.channel, float("-inf")), -d.score))
        if source.send_command(f"FOCUS {target.channel} 10000"):
            last_focus = now
            surveyed[target.channel] = now
            print(f"[ORBIT] Proximity sample: Node B channel {target.channel} for 10s; automatic home return")

    focus.survey = survey
    return focus


def main() -> None:
    p = argparse.ArgumentParser(description="ORBIT pipeline runner")
    p.add_argument("--evil-twin-at", type=float, default=10.0)
    p.add_argument("--speed", type=float, default=5.0)
    p.add_argument("--duration", type=float, default=60.0,
                   help="real seconds to run (0 = forever)")
    p.add_argument("--api", action="store_true",
                   help="also run the FastAPI server on --port")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--mode", choices=["mock", "hardware", "cloud"], default="mock")
    p.add_argument("--node-a-port", default=NODE_A_PORT,
                   help="Node A serial port (or ORBIT_NODE_A_PORT)")
    p.add_argument("--node-b-port", default=NODE_B_PORT,
                   help="Node B serial port (or ORBIT_NODE_B_PORT); omit to use TCP")
    p.add_argument("--node-b-network-port", type=int, default=NODE_B_NETWORK_PORT,
                   help="TCP listen port when Node B is forwarded over the network")
    p.add_argument("--node-b-home-channel", type=int, default=6,
                   help="Node B firmware's protected channel (default 11; verify before demo)")
    p.add_argument("--serial-baud", type=int, default=SERIAL_BAUD)
    args = p.parse_args()
    if not 1 <= args.node_b_home_channel <= 11:
        p.error("--node-b-home-channel must be 1 through 11")

    print(f"[ORBIT] mode={args.mode}  speed={args.speed}x  evil-twin-at={args.evil_twin_at}s"
          f"  duration={'forever' if args.duration == 0 else f'{args.duration}s'}"
          f"  api={'yes' if args.api else 'no'}")
    print()

    if args.mode == "cloud":
        for name in ("ORBIT_SENSOR_TOKEN_A", "ORBIT_SENSOR_TOKEN_B", "ORBIT_SECRET", "ORBIT_PASSWORD"):
            if not os.environ.get(name) or os.environ[name] in ("orbit2026", "orbit-dev-secret-change-before-demo"):
                p.error(f"{name} must be set to a unique secret in cloud mode")
        if os.environ["ORBIT_SENSOR_TOKEN_A"] == os.environ["ORBIT_SENSOR_TOKEN_B"]:
            p.error("Sensor tokens must be different")
    init_db()
    conn = get_conn()
    wl = build_default_whitelist(include_mock=args.mode == "mock")
    q.load_whitelist_into_memory(conn, wl)

    # --- frame sources ---
    if args.mode == "mock":
        sources: list[FrameSource] = [
            ProcessFrameSource(
                node_id="A",
                cmd=[sys.executable, "-m", "scripts.mock.mock_sniffer",
                     "--node", "A",
                     "--evil-twin-at", str(args.evil_twin_at),
                     "--speed", str(args.speed)],
                cwd=BACKEND_DIR,
            ),
            ProcessFrameSource(
                node_id="B",
                cmd=[sys.executable, "-m", "scripts.mock.mock_sniffer",
                     "--node", "B",
                     "--evil-twin-at", str(args.evil_twin_at),
                     "--speed", str(args.speed)],
                cwd=BACKEND_DIR,
            ),
        ]
    elif args.mode == "cloud":
        from orbit.ingestion.cloud_source import CloudFrameSource
        sources = [CloudFrameSource("A"), CloudFrameSource("B")]
    else:
        # Hardware mode supports both boards on this laptop, with the original
        # Node B network-forwarder topology retained as a fallback.
        from orbit.ingestion.frame_source import SerialFrameSource, NetworkFrameSource
        if not args.node_a_port:
            p.error("hardware mode requires --node-a-port or ORBIT_NODE_A_PORT")
        sources = [SerialFrameSource(
            node_id="A", port=args.node_a_port, baud=args.serial_baud,
        )]
        if args.node_b_port:
            sources.append(SerialFrameSource(
                node_id="B", port=args.node_b_port, baud=args.serial_baud,
            ))
        else:
            sources.append(NetworkFrameSource(
                node_id="B", host="0.0.0.0", port=args.node_b_network_port,
            ))

    # --- shared queue ---
    queue = IngestionQueue(maxsize=2000)

    # --- optional API / WebSocket ---
    api_loop: asyncio.AbstractEventLoop | None = None
    pipeline_state = None

    if args.api:
        import uvicorn
        from orbit.api.main import app, PipelineState, ws_manager

        pipeline_state = PipelineState()
        app.state.pipeline = pipeline_state
        pipeline_state.node_b_source = sources[1] if args.mode in ("hardware", "cloud") else None
        if args.mode == "cloud":
            app.state.cloud_sources = {source.node_id: source for source in sources}

        # load persisted whitelist
        pipeline_state.whitelist = wl

        # run uvicorn in its own thread with its own event loop
        config = uvicorn.Config(app, host="0.0.0.0" if args.mode == "cloud" else "127.0.0.1", port=args.port, log_level="warning")
        server = uvicorn.Server(config)

        def run_api():
            asyncio.set_event_loop(asyncio.new_event_loop())
            loop = asyncio.get_event_loop()
            globals()["_api_loop_ref"] = loop
            loop.run_until_complete(server.serve())

        api_thread = threading.Thread(target=run_api, daemon=True, name="orbit-api")
        api_thread.start()
        # give uvicorn a moment to start
        time.sleep(1.5)
        # grab the running loop
        api_loop = globals().get("_api_loop_ref")
        print(f"[ORBIT] API running at http://localhost:{args.port}")

    # --- detection engine ---
    on_focus = make_focus_callback(sources[1], args.node_b_home_channel) if args.mode in ("hardware", "cloud") else None
    engine = DetectionEngine(
        whitelist=wl,
        on_alert=make_on_alert(api_loop, pipeline_state, on_focus) if args.api or on_focus else None,
        on_ble=lambda frame: q.insert_ble_observation(
            get_conn(), address=frame.address, rssi=frame.rssi, ts=frame.laptop_recv_ts,
        ),
    )
    if pipeline_state:
        pipeline_state.engine = engine

    # --- reader threads ---
    readers = start_readers(sources, queue)

    # --- hook: update device state in DB after every frame processed ---
    # We do this lazily via the on_alert callback; non-alert device updates
    # happen on a background flush thread every 2 seconds.
    def flush_devices():
        _last_frame_counts: dict[str, int] = {}
        while True:
            time.sleep(2.0)
            try:
                conn = get_conn()
                engine.registry.prune_stale(time.time() - DEVICE_RETENTION_S)
                q.prune_stale_devices(conn, DEVICE_RETENTION_S)
                if on_focus:
                    on_focus.survey(engine.registry.all_devices())
                for dev in engine.registry.all_devices():
                    q.upsert_device(
                        conn,
                        mac=dev.bssid, ssid=dev.ssid,
                        state=dev.state.value, score=dev.score,
                        vendor=dev.vendor,
                        channel=dev.channel,
                        rssi=dev.rssi,
                        device_type=dev.device_type,
                        ts=dev.last_seen or time.time(),
                    )
                if pipeline_state and api_loop:
                    from orbit.api.main import _push_device
                    device_rows = q.get_all_devices(
                        conn, active_within_s=DEVICE_ACTIVE_WINDOW_S,
                    )
                    for row in device_rows:
                        asyncio.run_coroutine_threadsafe(_push_device(row), api_loop)
                # update node statuses from readers
                if pipeline_state:
                    pipeline_state.set_queue_depth(queue.qsize())
                    for reader in readers:
                        nid = reader.source.node_id
                        # record new frames since last flush cycle
                        current = reader.frames_read
                        prev = _last_frame_counts.get(nid, 0)
                        new_frames = current - prev
                        _last_frame_counts[nid] = current
                        for _ in range(new_frames):
                            pipeline_state.record_frame(nid)
                        last_frame_ts = pipeline_state.node_status[nid]["last_frame_ts"]
                        is_recent = (
                            last_frame_ts is not None
                            and time.time() - last_frame_ts <= NODE_OFFLINE_AFTER_S
                        )
                        pipeline_state.node_status[nid]["status"] = (
                            "LIVE" if reader.is_alive() and is_recent else "OFFLINE"
                        )
                        if api_loop:
                            from orbit.api.main import _push_node_status
                            asyncio.run_coroutine_threadsafe(
                                _push_node_status(nid, pipeline_state.node_status[nid]),
                                api_loop,
                            )
            except Exception:
                pass

    flush_thread = threading.Thread(target=flush_devices, daemon=True, name="orbit-flush")
    flush_thread.start()

    # --- engine in its own thread ---
    def engine_loop():
        engine.run(queue)

    engine_thread = threading.Thread(target=engine_loop, daemon=True, name="orbit-engine")
    engine_thread.start()

    # --- run for --duration seconds ---
    try:
        if args.duration == 0:
            while True:
                time.sleep(1)
        else:
            time.sleep(args.duration)
    except KeyboardInterrupt:
        print("\n[ORBIT] Interrupted.")

    print(f"\n[ORBIT] Shutting down.")
    for r in readers:
        r.stop()
    for r in readers:
        r.join(timeout=2.0)
    print(f"[ORBIT] Queue depth at shutdown : {queue.qsize()}")
    print(f"[ORBIT] Dropped frames          : {queue.dropped_count}")
    print(f"[ORBIT] Malformed frames        : {queue.malformed_count}")
    for reader in readers:
        print(f"[ORBIT] Node {reader.source.node_id} frames read : {reader.frames_read}")


if __name__ == "__main__":
    main()
