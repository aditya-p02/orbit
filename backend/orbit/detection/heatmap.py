"""
ORBIT Stage 4 — KNN proximity heatmap (software layer).

Given RSSI readings from Node A and Node B for the same device, estimate
the device's physical location using a pre-calibrated grid of fingerprints.

How it works:
  1. Calibration: walk around the demo room, record RSSI from both nodes
     at known reference points. Store fingerprints in SQLite
     (calibration_grid table — added by this module).
  2. Live detection: for each suspicious device with dual-node RSSI readings,
     find the K nearest calibration fingerprints and return the centroid
     as the estimated location.
  3. Dashboard: renders the estimated zone as a semi-transparent circle on
     the floor plan canvas.

Without calibration or a fresh reading from both nodes, no location is
returned. The dashboard must never present a decorative position as measured.
"""

from __future__ import annotations

import math
import sqlite3
import time
from dataclasses import dataclass
from typing import NamedTuple

from orbit.storage.db import get_conn

K_NEAREST = 3
EMA_ALPHA = 0.3   # exponential moving average smoothing


class GridPoint(NamedTuple):
    x: float        # normalised 0.0 – 1.0 (fraction of room width)
    y: float        # normalised 0.0 – 1.0 (fraction of room height)
    rssi_a: int     # RSSI from Node A at this calibration point
    rssi_b: int     # RSSI from Node B at this calibration point
    channel: int = 0  # 0 means legacy/unknown; never reuse it for a measured channel


@dataclass
class LocationEstimate:
    x: float        # normalised
    y: float        # normalised
    confidence: float   # 0.0 – 1.0
    method: str     # "knn"


def _ensure_calibration_table(conn: sqlite3.Connection | None = None) -> None:
    conn = conn or get_conn()
    conn.execute("""
        CREATE TABLE IF NOT EXISTS calibration_grid (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            x        REAL NOT NULL,
            y        REAL NOT NULL,
            rssi_a   INTEGER NOT NULL,
            rssi_b   INTEGER NOT NULL,
            channel  INTEGER NOT NULL DEFAULT 0,
            label    TEXT,
            added_at REAL NOT NULL
        )
    """)
    if "channel" not in {row[1] for row in conn.execute("PRAGMA table_info(calibration_grid)")}:
        conn.execute("ALTER TABLE calibration_grid ADD COLUMN channel INTEGER NOT NULL DEFAULT 0")
    conn.commit()


def load_grid(conn: sqlite3.Connection) -> list[GridPoint]:
    _ensure_calibration_table(conn)
    rows = conn.execute(
        "SELECT x, y, rssi_a, rssi_b, channel FROM calibration_grid"
    ).fetchall()
    return [GridPoint(r["x"], r["y"], r["rssi_a"], r["rssi_b"], r["channel"]) for r in rows]


def add_calibration_point(
    conn: sqlite3.Connection,
    x: float, y: float,
    rssi_a: int, rssi_b: int,
    label: str | None = None,
    channel: int = 0,
) -> None:
    if not 0 <= channel <= 11:
        raise ValueError("calibration channel must be 1–11, or 0 for legacy data")
    _ensure_calibration_table(conn)
    conn.execute(
        "INSERT INTO calibration_grid (x, y, rssi_a, rssi_b, label, added_at, channel) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (x, y, rssi_a, rssi_b, label, time.time(), channel),
    )
    conn.commit()


def knn_estimate(rssi_a: int, rssi_b: int, grid: list[GridPoint]) -> LocationEstimate | None:
    """
    Find K nearest calibration points to (rssi_a, rssi_b) and return centroid.
    """
    if not grid:
        raise ValueError("location calibration grid is empty")

    # Unseen signal strengths cannot be placed using this calibration.
    if not (min(p.rssi_a for p in grid) <= rssi_a <= max(p.rssi_a for p in grid)
            and min(p.rssi_b for p in grid) <= rssi_b <= max(p.rssi_b for p in grid)):
        return None

    # Euclidean distance in RSSI space
    distances = [
        (math.sqrt((rssi_a - p.rssi_a) ** 2 + (rssi_b - p.rssi_b) ** 2), p)
        for p in grid
    ]
    distances.sort(key=lambda d: d[0])
    nearest = distances[:K_NEAREST]

    # weighted centroid (1/distance weighting)
    total_weight = 0.0
    wx = wy = 0.0
    for dist, pt in nearest:
        w = 1.0 / (dist + 1e-6)
        wx += w * pt.x
        wy += w * pt.y
        total_weight += w

    x = wx / total_weight
    y = wy / total_weight

    # confidence: inverse of mean distance, capped at 1.0
    mean_dist = sum(d for d, _ in nearest) / len(nearest)
    confidence = min(1.0, 20.0 / (mean_dist + 1.0))

    return LocationEstimate(x=x, y=y, confidence=confidence, method="knn")


class LocationTracker:
    """
    Maintains smoothed location estimates per device BSSID using EMA.
    """

    def __init__(self) -> None:
        self._estimates: dict[str, LocationEstimate] = {}
        self._rssi_a: dict[str, int] = {}
        self._rssi_b: dict[str, int] = {}
        self._updated_a: dict[str, float] = {}
        self._updated_b: dict[str, float] = {}
        self._channel_a: dict[str, int] = {}
        self._channel_b: dict[str, int] = {}

    @staticmethod
    def _norm(bssid: str) -> str:
        return bssid.upper().replace(":", "").replace("-", "")

    def update_rssi(self, bssid: str, node_id: str, rssi: int, ts: float | None = None, channel: int = 0) -> None:
        bssid = self._norm(bssid)
        ts = ts if ts is not None else time.time()
        if node_id == "A":
            self._rssi_a[bssid] = rssi
            self._updated_a[bssid] = ts
            self._channel_a[bssid] = channel
        elif node_id == "B":
            self._rssi_b[bssid] = rssi
            self._updated_b[bssid] = ts
            self._channel_b[bssid] = channel

    def ready_bssids(
        self,
        now: float | None = None,
        max_age_s: float = 30.0,
        max_skew_s: float = 20.0,
    ) -> list[str]:
        now = now if now is not None else time.time()
        ready = []
        for bssid in self._rssi_a.keys() & self._rssi_b.keys():
            ta = self._updated_a[bssid]
            tb = self._updated_b[bssid]
            if (now - ta <= max_age_s and now - tb <= max_age_s and abs(ta - tb) <= max_skew_s
                    and self._channel_a.get(bssid) == self._channel_b.get(bssid)):
                ready.append(bssid)
        return ready

    def channel(self, bssid: str) -> int | None:
        bssid = self._norm(bssid)
        a, b = self._channel_a.get(bssid), self._channel_b.get(bssid)
        return a if a is not None and a == b else None

    def readings(self, bssid: str) -> tuple[int | None, int | None]:
        bssid = self._norm(bssid)
        return self._rssi_a.get(bssid), self._rssi_b.get(bssid)

    def estimate(self, bssid: str, grid: list[GridPoint]) -> LocationEstimate | None:
        bssid = self._norm(bssid)
        if not grid:
            return None
        ra = self._rssi_a.get(bssid)
        rb = self._rssi_b.get(bssid)
        if ra is None or rb is None:
            return None   # need both nodes

        new_est = knn_estimate(ra, rb, grid)
        if new_est is None:
            self._estimates.pop(bssid, None)
            return None
        prev = self._estimates.get(bssid)

        if prev is None:
            self._estimates[bssid] = new_est
        else:
            # EMA smoothing
            self._estimates[bssid] = LocationEstimate(
                x=EMA_ALPHA * new_est.x + (1 - EMA_ALPHA) * prev.x,
                y=EMA_ALPHA * new_est.y + (1 - EMA_ALPHA) * prev.y,
                confidence=new_est.confidence,
                method=new_est.method,
            )
        return self._estimates[bssid]

    def all_estimates(self) -> dict[str, LocationEstimate]:
        return dict(self._estimates)
