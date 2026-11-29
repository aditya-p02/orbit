"""Explanations must describe abstention without changing accepted links."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from orbit.client_grouping.core import Grouper
from scripts.mock.client_grouping_scenarios import probe, scenario


def snapshot(rows):
    g = Grouper()
    for r in rows:
        g.observe(r, r["timestamp"], r["node"])
    return g, g.snapshot(g.now + 2)


def test_changing_pattern_is_explained_and_counted_once():
    address = "02:11:22:00:00:01"
    g, s = snapshot([probe(address, 100, 1), probe(address, 100.1, 2, profile=1),
                     probe(address, 100.2, 3, profile=0)])
    assert s["unresolved"][0]["reasons"] == ["changing_pattern"]
    assert g.counters["changing_pattern_bursts"] == 1
    assert not s["groups"]


def test_weak_support_and_ties_explained():
    a = probe("02:11:22:00:00:01", 100, 2000)
    b = probe("02:11:22:00:00:02", 103, 1)
    _, s = snapshot([a, b])
    assert all("not_enough_support" in g["reasons"] for g in s["unresolved"])
    a["seq"] = 0
    _, s = snapshot([a, b, probe("02:11:22:00:00:03", 103, 1)])
    assert all("ambiguous_match" in g["reasons"] for g in s["unresolved"])


def test_incomplete_and_global_explanations():
    _, s = snapshot(scenario("truncated"))
    assert all("incomplete_capture" in g["reasons"] for g in s["unresolved"])
    _, s = snapshot(scenario("global"))
    assert s["unresolved"][0]["reasons"] == ["stable_address"]
    _, s = snapshot(scenario())
    assert len(s["groups"]) == 1 and s["groups"][0]["reasons"] == []
