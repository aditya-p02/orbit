"""
A FrameSource is anything that yields raw text lines (one JSON frame per
line) for a single node. Ingestion code only ever talks to this interface,
never to pyserial or a file directly — that's what lets the exact same
serial_reader.py run against a real ESP32 in Phase 1 or a mock generator
right now with zero code changes downstream.
"""

from __future__ import annotations

import subprocess
import sys
import time
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Iterator, Optional


class FrameSource(ABC):
    node_id: str

    @abstractmethod
    def lines(self) -> Iterator[str]:
        """Yield raw lines as they arrive. Blocks waiting for the next one."""
        ...

    def close(self) -> None:
        pass

    def send_command(self, command: str) -> bool:
        return False


class SerialFrameSource(FrameSource):
    """Read JSON Lines from a USB-connected ESP32."""

    def __init__(self, node_id: str, port: str, baud: int = 115200):
        self.node_id = node_id
        self.port = port
        self.baud = baud
        self._ser = None

    def lines(self) -> Iterator[str]:
        import serial  # local import: don't require pyserial if unused (mock-only dev)

        self._ser = serial.Serial(self.port, self.baud, timeout=1)
        buf = b""
        discard_first = True
        while True:
            chunk = self._ser.read(4096)
            if not chunk:
                continue
            buf += chunk
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                if discard_first:
                    discard_first = False  # opening mid-record leaves one fragment
                elif len(line) <= 4096:
                    yield line.decode("utf-8", errors="replace").rstrip("\r")
            if len(buf) > 4096:
                buf = b""
                discard_first = True  # shortcut: skip oversized records through the next newline

    def close(self) -> None:
        if self._ser is not None:
            self._ser.close()

    def send_command(self, command: str) -> bool:
        if self._ser is None or not self._ser.is_open:
            return False
        try:
            self._ser.write((command + "\n").encode("ascii"))
            return True
        except (OSError, ValueError):
            return False


class ProcessFrameSource(FrameSource):
    """Stream JSON Lines from a subprocess such as the mock sniffer."""

    def __init__(self, node_id: str, cmd: list[str], cwd: str | Path | None = None):
        self.node_id = node_id
        self.cmd = cmd
        self.cwd = Path(cwd) if cwd is not None else None
        self._proc: Optional[subprocess.Popen] = None

    def lines(self) -> Iterator[str]:
        self._proc = subprocess.Popen(
            self.cmd,
            stdout=subprocess.PIPE,
            text=True,
            bufsize=1,
            cwd=self.cwd,
        )
        assert self._proc.stdout is not None
        for line in self._proc.stdout:
            yield line.rstrip("\r\n")

    def close(self) -> None:
        if self._proc is not None:
            self._proc.terminate()


class FileFrameSource(FrameSource):
    """Replays a previously-saved capture file, one JSON line at a time.
    This IS the roadmap's planned scripts/replay_capture.py mechanism
    (Phase 9 offline tuning) — built now because we need it today anyway."""

    def __init__(self, node_id: str, path: str, loop: bool = False):
        self.node_id = node_id
        self.path = path
        self.loop = loop

    def lines(self) -> Iterator[str]:
        while True:
            with open(self.path, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.rstrip("\r\n")
                    if line:
                        yield line
            if not self.loop:
                return


class NetworkFrameSource(FrameSource):
    """
    Listens on a TCP socket for JSON-line frames forwarded from a remote node
    (node_b_forwarder.py on Laptop B). One persistent connection accepted;
    reconnects silently if dropped — never crashes the pipeline.

    Used in hardware mode to receive Node B frames over the demo hotspot.
    """

    def __init__(self, node_id: str, host: str = "0.0.0.0", port: int = 9001):
        self.node_id = node_id
        self.host = host
        self.port = port
        self._stop = False
        self._sock = None
        self._conn = None

    def lines(self) -> Iterator[str]:
        import socket as _socket
        import logging

        log = logging.getLogger(f"orbit.network.{self.node_id}")

        while not self._stop:
            srv = _socket.socket(_socket.AF_INET, _socket.SOCK_STREAM)
            srv.setsockopt(_socket.SOL_SOCKET, _socket.SO_REUSEADDR, 1)
            srv.bind((self.host, self.port))
            srv.listen(1)
            srv.settimeout(3.0)
            log.info("NetworkFrameSource listening on %s:%d for node %s", self.host, self.port, self.node_id)

            try:
                while not self._stop:
                    try:
                        conn, addr = srv.accept()
                    except _socket.timeout:
                        continue
                    log.info("Node %s forwarder connected from %s", self.node_id, addr)
                    self._conn = conn
                    conn.settimeout(5.0)
                    buf = b""
                    try:
                        while not self._stop:
                            try:
                                chunk = conn.recv(4096)
                            except _socket.timeout:
                                continue
                            if not chunk:
                                log.warning("Node %s forwarder disconnected", self.node_id)
                                break
                            buf += chunk
                            while b"\n" in buf:
                                line, buf = buf.split(b"\n", 1)
                                if len(line) <= 4096:
                                    yield line.decode("utf-8", errors="replace").strip()
                                else:
                                    log.warning("Node %s oversized forwarded line dropped", self.node_id)
                            if len(buf) > 4096:
                                log.warning("Node %s oversized forwarded line dropped", self.node_id)
                                buf = b""
                    finally:
                        self._conn = None
                        conn.close()
            except Exception as e:
                log.error("NetworkFrameSource error: %s — retrying in 3s", e)
                time.sleep(3.0)
            finally:
                srv.close()

    def close(self) -> None:
        self._stop = True

    def send_command(self, command: str) -> bool:
        if self._conn is None:
            return False
        try:
            self._conn.sendall((command + "\n").encode("ascii"))
            return True
        except (OSError, ValueError):
            return False
