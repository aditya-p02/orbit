"""Sidecar configuration. Existing ORBIT settings remain untouched."""
import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    enabled: bool = False
    burst_gap: float = 1.5
    max_gap: float = 30.0
    timing_tol: float = 1.0
    rssi_tol: float = 8.0
    inter_node_tol: float = 6.0
    seq_window: int = 128
    min_score: int = 2
    margin: int = 1
    duplicate_window: float = 2.0
    ttl: float = 1800.0
    queue_size: int = 512
    labels_file: str = ""


def load():
    if os.getenv("ORBIT_CLIENT_GROUPING_ENABLED", "false").lower() != "true":
        return Settings()
    values = {}
    for name, default in Settings().__dict__.items():
        value = os.getenv(f"ORBIT_CLIENT_GROUPING_{name.upper()}")
        if value is None:
            continue
        values[name] = value.lower() == "true" if isinstance(default, bool) else type(default)(value)
    settings = Settings(**values)
    if any(getattr(settings, k) <= 0 for k in ("burst_gap", "max_gap", "ttl", "queue_size", "seq_window", "min_score", "margin")):
        raise ValueError("client grouping windows, queue size and thresholds must be positive")
    if any(getattr(settings, k) < 0 for k in ("timing_tol", "rssi_tol", "inter_node_tol", "duplicate_window")):
        raise ValueError("client grouping tolerances must be nonnegative")
    return settings


client_grouping = load()
