"""Read-only per-sensor measurements for the operator's calibration collector."""
import time
import os
from fastapi import APIRouter, Depends, HTTPException, Request

CALIBRATION_ENABLED = os.getenv("ORBIT_LOCATION_CALIBRATION_ENABLED", "false").lower() == "true"
LOCATION_TARGET = os.getenv("ORBIT_LOCATION_TARGET_BSSID", "").upper().replace(":", "").replace("-", "")


def make_calibration_router(current_user):
    router = APIRouter(prefix="/calibration", dependencies=[Depends(current_user)])

    @router.get("/readings/{address}")
    def readings(address: str, request: Request):
        normalized = address.upper().replace(":", "").replace("-", "")
        if len(normalized) != 12 or any(c not in "0123456789ABCDEF" for c in normalized):
            raise HTTPException(422, "A six-octet Wi-Fi address is required")
        engine = getattr(getattr(request.app.state, "pipeline", None), "engine", None)
        if engine is None:
            raise HTTPException(503, "Start the hardware pipeline first")
        tracker = engine.heatmap
        a, b = tracker.readings(normalized)
        ta, tb = tracker._updated_a.get(normalized), tracker._updated_b.get(normalized)
        now = time.time()
        return {"address": normalized, "ready": normalized in tracker.ready_bssids(now),
                "nodes": {"A": {"rssi": a, "timestamp": ta, "age_s": now - ta if ta else None},
                          "B": {"rssi": b, "timestamp": tb, "age_s": now - tb if tb else None}}}

    return router
