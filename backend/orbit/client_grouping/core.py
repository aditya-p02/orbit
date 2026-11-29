"""Explainable address edges; never reads detector scores or writes storage."""
import logging
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from statistics import median

from .config import Settings
from .fingerprint import parse, digest

log = logging.getLogger("orbit.client_grouping")
UNAVAILABLE = ["hardware capture timestamp unavailable", "original frame length unavailable",
               "explicit truncation marker unavailable", "explicit FCS marker unavailable"]


def normalize(address):
    value = str(address).replace(":", "").replace("-", "").upper()
    if len(value) != 12:
        raise ValueError("address must contain six octets")
    int(value, 16)
    return value


@dataclass
class Burst:
    address: str
    first: float
    last: float
    fingerprint: object
    first_seq: int
    last_seq: int
    randomized: bool
    samples: dict = field(default_factory=lambda: defaultdict(list))
    channels: set = field(default_factory=set)
    ssids: set = field(default_factory=set)
    seen: dict = field(default_factory=dict)
    count: int = 0
    pattern_changed: bool = False

    def public(self):
        return {"address": self.address, "first_ts": self.first, "last_ts": self.last,
                "randomized": self.randomized, "fingerprint": self.fingerprint.__dict__,
                "rssi": {n: {"median": median(v), "count": len(v)} for n, v in self.samples.items()},
                "channels": sorted(self.channels), "sequence_range": [self.first_seq, self.last_seq],
                "truncated": self.fingerprint.fields["truncated"],
                "requested_ssids": sorted(self.ssids), "probe_count": self.count}


class Grouper:
    def __init__(self, settings=Settings(), labels=None):
        self.settings = settings
        self.labels = {normalize(k): str(v) for k, v in (labels or {}).items()}
        self.bursts = []
        self.now = 0.0
        self.counters = Counter({key: 0 for key in ("no_fcs", "fcs_present", "fcs_unknown", "truncated", "incomplete")})
        self.removed = set()
        self.contradictions = set()

    def evict(self, now):
        self.now = max(self.now, now)
        # Expire whole bursts by their oldest observation; no retained sample exceeds TTL.
        self.bursts = [b for b in self.bursts if b.first >= self.now - self.settings.ttl]
        addresses = {b.address for b in self.bursts}
        self.removed = {p for p in self.removed if set(p) <= addresses}
        self.contradictions = {p for p in self.contradictions if set(p) <= addresses}

    def observe(self, envelope, timestamp, source_node):
        self.evict(timestamp)
        if envelope.get("subtype") != 4:
            return
        addr = normalize(envelope["a2"])
        if int(addr[:2], 16) & 1:
            return
        fp = parse(envelope)
        self.counters[fp.fields["fcs"]] += 1
        self.counters["truncated"] += int(fp.fields["truncated"])
        self.counters["incomplete"] += int(not fp.complete)
        seq = int(envelope["seq"]) % 4096
        node = str(envelope.get("node") or source_node)
        prior = [b for b in self.bursts if b.address == addr]
        duplicate = next((b for b in reversed(prior)
                          if any(s == seq and n != node and abs(timestamp - t) <= self.settings.duplicate_window
                                 for (n, s), t in b.seen.items())), None)
        b = duplicate or (prior[-1] if prior and 0 <= timestamp - prior[-1].last <= self.settings.burst_gap else None)
        if b is None:
            b = Burst(addr, timestamp, timestamp, fp, seq, seq, bool(int(addr[:2], 16) & 2))
            self.bursts.append(b)
        if fp.fine_hash != b.fingerprint.fine_hash or not fp.complete:
            if fp.fine_hash != b.fingerprint.fine_hash:
                if not b.pattern_changed:
                    self.counters["changing_pattern_bursts"] += 1
                b.pattern_changed = True
            # A burst with inconsistent/partial capabilities cannot support an edge.
            b.fingerprint = type(fp)(fp.coarse_hash, fp.fine_hash, fp.fields, False)
        if timestamp >= b.last:
            b.last_seq = seq
        b.first, b.last = min(b.first, timestamp), max(b.last, timestamp)
        if (node, seq) not in b.seen:
            b.samples[node].append(float(envelope["rssi"]))
        b.seen[(node, seq)] = timestamp
        if duplicate is None:
            b.count += 1
        ch = envelope.get("ch")
        if isinstance(ch, int) and 1 <= ch <= 14:
            b.channels.add(ch)
        b.ssids.update(fp.fields["requested_ssids"])

    def concurrent(self, a, b):
        return min(a.last, b.last) - max(a.first, b.first) > self.settings.timing_tol

    def evidence(self, a, b):
        gap = b.first - a.last
        if not (-self.settings.timing_tol <= gap <= self.settings.max_gap):
            return None
        if a.address == b.address or not a.randomized or not b.randomized:
            return None
        if not a.fingerprint.complete or not b.fingerprint.complete or a.fingerprint.fine_hash != b.fingerprint.fine_hash:
            return None
        evidence, points = ["Complete fine fingerprint matches", "Receive-time gate satisfied (not capture-time proof)"], 0
        if 0 < (b.first_seq - a.last_seq) % 4096 <= self.settings.seq_window:
            evidence.append("Sequence continuity within forward window (+2)")
            points += 2
        else:
            evidence.append("Sequence continuity unavailable/discontinuous (neutral)")
        common = sorted(a.samples.keys() & b.samples.keys())
        consistent = [n for n in common if abs(median(a.samples[n]) - median(b.samples[n])) <= self.settings.rssi_tol]
        points += min(2, len(consistent))
        evidence.extend(f"Node {n} RSSI medians consistent (+1)" for n in consistent[:2])
        if not common:
            evidence.append("Comparable per-node RSSI unavailable")
        if all(n in common for n in ("A", "B")):
            da = median(a.samples["A"]) - median(a.samples["B"])
            db = median(b.samples["A"]) - median(b.samples["B"])
            if abs(da - db) <= self.settings.inter_node_tol:
                points += 1
                evidence.append("Inter-node RSSI difference consistent (+1)")
        else:
            evidence.append("Inter-node RSSI comparison unavailable")
        evidence.append("Channel sets overlap (context, +0)" if a.channels & b.channels else
                        "Channel evidence unavailable or not comparable (neutral)")
        if a.fingerprint.fields["wps_uuid_e"] and a.fingerprint.fields["wps_uuid_e"] == b.fingerprint.fields["wps_uuid_e"]:
            evidence.append("WPS UUID-E exact match (context, +0)")
        return {"source": a.address, "target": b.address, "points": points,
                "strength": "strong" if points >= 4 else "moderate" if points >= 2 else "weak",
                "evidence": evidence + UNAVAILABLE}

    def snapshot(self, now=None):
        if now is not None:
            self.evict(now)
        addresses = sorted({b.address for b in self.bursts})
        parent = {a: a for a in addresses}

        def root(a):
            while parent[a] != a:
                a = parent[a]
            return a

        # Compare ended bursts only: active bursts may still reveal concurrency.
        ended = [b for b in self.bursts if self.now - b.last > self.settings.burst_gap]
        reasons = {a: set() for a in addresses}
        for b in self.bursts:
            if not b.randomized:
                reasons[b.address].add("stable_address")
            if b.pattern_changed:
                reasons[b.address].add("changing_pattern")
            elif not b.fingerprint.complete:
                reasons[b.address].add("incomplete_capture")
        if not ended:
            for a in addresses:
                reasons[a].add("still_observing")
        candidates = {}
        for a in ended:
            for b in ended:
                if (a.first, a.address) >= (b.first, b.address):
                    continue
                edge = self.evidence(a, b)
                if a.address != b.address and a.randomized and b.randomized and a.fingerprint.complete and b.fingerprint.complete and a.fingerprint.fine_hash == b.fingerprint.fine_hash:
                    why = "outside_time_window" if edge is None else "not_enough_support" if edge["points"] < self.settings.min_score else None
                    if why:
                        reasons[a.address].add(why)
                        reasons[b.address].add(why)
                if edge and edge["points"] >= self.settings.min_score:
                    key = (a.address, b.address)
                    if key not in candidates or candidates[key]["points"] < edge["points"]:
                        candidates[key] = edge

        def best(key, direction):
            pool = [e["points"] for k, e in candidates.items() if k[direction] == key[direction] and k != key]
            return candidates[key]["points"] - max(pool, default=0) >= self.settings.margin

        edges = []
        for key, edge in sorted(candidates.items(), key=lambda item: (-item[1]["points"], item[0])):
            if key in self.removed:
                for a in key:
                    reasons[a].add("operator_removed_link")
                continue
            if not best(key, 0) or not best(key, 1):
                for a in key:
                    reasons[a].add("ambiguous_match")
                continue
            ra, rb = root(key[0]), root(key[1])
            left = [b for b in self.bursts if root(b.address) == ra]
            right = [b for b in self.bursts if root(b.address) == rb]
            if any(a.address != b.address and self.concurrent(a, b) for a in left for b in right):
                for a in key:
                    reasons[a].add("overlapping_activity")
                if key not in self.contradictions:
                    log.warning("Rejected concurrent client component merge: %s -> %s", *key)
                    self.contradictions.add(key)
                continue
            parent[rb] = ra
            edges.append(edge)
        components = defaultdict(list)
        for a in addresses:
            components[root(a)].append(a)
        groups, identities, unresolved = [], [], []
        for members in components.values():
            component_edges = [e for e in edges if e["source"] in members and e["target"] in members]
            label = "probable" if component_edges and all(e["strength"] == "strong" for e in component_edges) else "possible" if component_edges else "unresolved"
            group = {"id": digest(members)[:16], "label": label, "addresses": members,
                     "edges": component_edges, "evidence": [s for e in component_edges for s in e["evidence"]],
                     "observations": [b.public() for b in self.bursts if b.address in members]}
            group["reasons"] = sorted(set().union(*(reasons[a] for a in members))) if not component_edges else []
            if not component_edges and not group["reasons"]:
                group["reasons"] = ["no_matching_pattern"]
            if len(members) > 1:
                groups.append(group)
            else:
                unresolved.append(group)
            # Labels apply to the exact address, never propagate to inferred peers.
            identities.extend({"address": a, "name": self.labels[a], "label": "operator-confirmed"}
                              for a in members if a in self.labels)
        classes = []
        by_class = defaultdict(list)
        for b in self.bursts:
            by_class[b.fingerprint.fine_hash].append(b)
        for fine, bursts in sorted(by_class.items()):
            members = sorted({b.address for b in bursts})
            # Assumption: one device uses one random address at a time; verify on real captures.
            points = sorted({b.first for b in bursts})
            lower = max([1] + [len({b.address for b in bursts if b.first <= t and b.last > t + self.settings.timing_tol}) for t in points])
            upper = len({root(a) for a in members})
            assert lower <= upper, "cannot-link constraint violated"
            classes.append({"id": fine, "addresses": members, "lower": lower, "upper": upper,
                            "description": f"{lower}+ devices, indistinguishable" if lower > 1 else "Device count estimate",
                            "similar_fingerprint_classes": sorted({other for other, obs in by_class.items()
                                if other != fine and any(o.fingerprint.coarse_hash == b.fingerprint.coarse_hash for o in obs for b in bursts)})})
        return {"identities": identities, "groups": groups, "unresolved": unresolved,
                "classes": classes, "observed_addresses": len(addresses),
                "estimated_devices": {"lower": sum(c["lower"] for c in classes), "upper": sum(c["upper"] for c in classes)},
                "unavailable": UNAVAILABLE, "counters": dict(self.counters)}

    def annotation(self, address):
        address = normalize(address)
        snapshot = self.snapshot()
        group = next((g for g in snapshot["groups"] if address in g["addresses"]), None)
        cls = next((c for c in snapshot["classes"] if address in c["addresses"]), None)
        bursts = [b for b in self.bursts if cls and b.address in cls["addresses"]]
        span = max((b.last for b in bursts), default=0) - min((b.first for b in bursts), default=0)
        return {"randomized": any(b.address == address and b.randomized for b in bursts),
                "group_id": group["id"] if group else None, "class_id": cls["id"] if cls else None,
                "addresses_in_class_in_window": len(cls["addresses"]) if cls else 0,
                "aggregate_probe_rate": sum(b.count for b in bursts) / span if span > 0 else None,
                "evidence": (group["evidence"] if group else ["No accepted link"]) + UNAVAILABLE}
