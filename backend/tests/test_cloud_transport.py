import asyncio
import concurrent.futures
import os

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from orbit.api.main import app
from orbit.ingestion.cloud_source import CloudFrameSource
from orbit.ingestion.serial_reader import IngestionQueue, NodeReaderThread


def test_cloud_sensor_auth_frames_and_command(monkeypatch):
    monkeypatch.setenv('ORBIT_SENSOR_TOKEN_B', 'test-token')
    source = CloudFrameSource('B')
    monkeypatch.setattr(app.state, 'cloud_sources', {'B': source}, raising=False)
    sink = IngestionQueue()
    reader = NodeReaderThread(source, sink)
    reader.start()
    with TestClient(app) as client:
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect('/ws/sensor/B', headers={'Authorization': 'Bearer wrong'}):
                pass
        with client.websocket_connect('/ws/sensor/B', headers={'Authorization': 'Bearer test-token'}) as ws:
            ws.send_json({'node': 'B', 'type': 'ble', 'addr': '001122334455', 'rssi': -55})
            assert sink.get(timeout=2).source_node == 'B'
            with concurrent.futures.ThreadPoolExecutor() as pool:
                sent = pool.submit(source.send_command, 'FOCUS 11 10000')
                assert ws.receive_text() == 'FOCUS 11 10000'
                assert sent.result(timeout=2)
    reader.stop()
    reader.join(timeout=2)
    assert not reader.is_alive()
    assert not source.send_command('HOME')


def test_idle_sensor_releases_slot_for_reconnect(monkeypatch):
    import orbit.api.main as api

    monkeypatch.setenv('ORBIT_SENSOR_TOKEN_A', 'test-token')
    monkeypatch.setattr(api, 'SENSOR_IDLE_TIMEOUT_S', 0.05)
    source = CloudFrameSource('A')
    monkeypatch.setattr(app.state, 'cloud_sources', {'A': source}, raising=False)
    headers = {'Authorization': 'Bearer test-token'}
    with TestClient(app) as client:
        with client.websocket_connect('/ws/sensor/A', headers=headers) as ws:
            with pytest.raises(WebSocketDisconnect) as exc:
                ws.receive_text()
            assert exc.value.code == 1001
        with client.websocket_connect('/ws/sensor/A', headers=headers) as ws:
            ws.send_json({'node': 'A', 'type': 'ble', 'addr': '001122334455', 'rssi': -55})
            assert source._queue.get(timeout=2)
    assert source._socket is None
