"""Authenticated sidecar-only endpoints. Existing payloads are never extended."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from .runtime import get_runtime


class EdgeRemoval(BaseModel):
    source: str
    target: str


def make_router(current_user):
    router = APIRouter(prefix="/api/client-groups", dependencies=[Depends(current_user)])

    @router.get("/status")
    def status():
        r = get_runtime()
        with r.lock:
            return {"enabled": True, "counters": dict(r.grouper.counters),
                    "queue_drops": r.dropped, "errors": r.errors,
                    "configuration": r.grouper.settings.__dict__}

    @router.get("")
    def listing():
        r = get_runtime()
        with r.lock:
            return r.grouper.snapshot()

    @router.get("/annotation/{address}")
    def annotation(address: str):
        r = get_runtime()
        with r.lock:
            try:
                return r.grouper.annotation(address)
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc

    @router.get("/{group_id}")
    def detail(group_id: str):
        data = listing()
        for group in data["groups"] + data["unresolved"]:
            if group["id"] == group_id:
                return group
        raise HTTPException(404, "Group not found in this session")

    @router.post("/remove-edge")
    def remove_edge(body: EdgeRemoval):
        from .core import normalize
        r = get_runtime()
        try:
            key = (normalize(body.source), normalize(body.target))
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        with r.lock:
            r.grouper.removed.add(key)
            return r.grouper.snapshot()

    return router
