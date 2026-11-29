"""Bounded drop-oldest transport. One worker owns sidecar memory under a lock."""
import atexit
import copy
import json
import logging
import queue
import threading
import time

from .config import client_grouping
from .core import Grouper

log = logging.getLogger("orbit.client_grouping")


class Runtime:
    def __init__(self, settings=client_grouping):
        labels = {}
        if settings.labels_file:
            with open(settings.labels_file, encoding="utf-8") as stream:
                labels = json.load(stream)
            if not isinstance(labels, dict):
                raise ValueError("client labels must be an address-to-label object")
        self.grouper = Grouper(settings, labels)
        self.queue = queue.Queue(settings.queue_size)
        self.lock = threading.RLock()
        self.stop = threading.Event()
        self.dropped = 0
        self.errors = 0
        self.last_log = -float("inf")
        self.thread = threading.Thread(target=self.run, daemon=True, name="orbit-client-grouping")
        self.thread.start()

    def submit(self, item):
        value = (copy.deepcopy(item.envelope), item.laptop_recv_ts, item.source_node)
        try:
            self.queue.put_nowait(value)
        except queue.Full:
            try:
                self.queue.get_nowait()
                self.dropped += 1
            except queue.Empty:
                pass
            try:
                self.queue.put_nowait(value)
            except queue.Full:
                self.dropped += 1

    def run(self):
        while not self.stop.is_set():
            try:
                value = self.queue.get(timeout=.25)
            except queue.Empty:
                with self.lock:
                    self.grouper.evict(time.time())
                continue
            try:
                with self.lock:
                    self.grouper.observe(*value)
            except Exception:
                self.errors += 1
                now = time.monotonic()
                if now - self.last_log >= 60:
                    log.exception("Client grouping observation failed; detection unaffected")
                    self.last_log = now

    def close(self):
        self.stop.set()
        self.thread.join(timeout=1)


_runtime = None
_lock = threading.Lock()


def get_runtime():
    global _runtime
    with _lock:
        if _runtime is None:
            _runtime = Runtime()
            atexit.register(_runtime.close)
        return _runtime


def subscribe(sink):
    if client_grouping.enabled:
        try:
            sink.client_observer = get_runtime().submit
        except Exception:
            log.exception("Client grouping startup failed; ingestion continues without subscriber")


def deliver(sink, item):
    """Keep callback errors outside the ingestion failure path."""
    observer = getattr(sink, "client_observer", None)
    if observer is not None:
        try:
            observer(item)
        except Exception:
            now = time.monotonic()
            if now - getattr(sink, "client_observer_last_error", -float("inf")) >= 60:
                log.exception("Client grouping subscriber failed; ingestion continues")
                sink.client_observer_last_error = now
