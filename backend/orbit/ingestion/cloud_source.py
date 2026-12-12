"""Bounded bridge between authenticated sensor WebSockets and the pipeline."""
import asyncio
import queue
import threading

from orbit.ingestion.frame_source import FrameSource


class CloudFrameSource(FrameSource):
    def __init__(self, node_id):
        self.node_id = node_id
        self._queue = queue.Queue(maxsize=2000)
        self._lock = threading.Lock()
        self._socket = None
        self._loop = None

    def attach(self, socket, loop):
        with self._lock:
            if self._socket is not None:
                return False
            self._socket, self._loop = socket, loop
            return True

    def detach(self, socket):
        with self._lock:
            if self._socket is socket:
                self._socket = self._loop = None
                while not self._queue.empty():
                    try:
                        self._queue.get_nowait()
                    except queue.Empty:
                        break

    def receive(self, line):
        if len(line.encode('utf-8')) > 4096:
            return False
        try:
            self._queue.put_nowait(line)
            return True
        except queue.Full:
            return False

    def lines(self):
        while True:
            line = self._queue.get()
            if line is None:
                return
            yield line

    def send_command(self, command):
        with self._lock:
            if self._socket is None or self._loop is None:
                return False
            future = asyncio.run_coroutine_threadsafe(self._socket.send_text(command), self._loop)
        try:
            future.result(timeout=2)
            return True
        except Exception:
            future.cancel()
            return False

    def close(self):
        try:
            self._queue.put_nowait(None)
        except queue.Full:
            self._queue.get_nowait()
            self._queue.put_nowait(None)
