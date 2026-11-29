"""Ordered, bounded probe IE parsing. Partial final IEs never enter a hash."""
import base64
import hashlib
import json
from dataclasses import dataclass


def digest(value):
    return hashlib.sha256(json.dumps(value, separators=(",", ":")).encode()).hexdigest()


@dataclass(frozen=True)
class Fingerprint:
    coarse_hash: str
    fine_hash: str
    fields: dict
    complete: bool


def walk(raw, end):
    pos, ies = 24, []
    while pos < end:
        if pos + 2 > end:
            return ies, False
        tag, size = raw[pos:pos + 2]
        stop = pos + 2 + size
        if stop > end:
            return ies, False
        value = raw[pos + 2:stop]
        if tag == 255 and not value:
            return ies, False
        ies.append((tag, value[0] if tag == 255 else None, size, value.hex()))
        pos = stop
    return ies, pos == end and end >= 24


def parse(envelope):
    try:
        raw = base64.b64decode(envelope.get("data", ""), validate=True)
    except (ValueError, TypeError):
        raw = b""
    full, exact = walk(raw, len(raw))
    stripped, exact_minus_four = walk(raw, len(raw) - 4)
    ambiguous = exact and exact_minus_four
    if exact and not ambiguous:
        ies, fcs = full, "no_fcs"
    elif exact_minus_four and not ambiguous:
        ies, fcs = stripped, "fcs_present"
    else:
        ies, fcs = full, "fcs_unknown"
        if ies:
            ies = ies[:-1]
    truncated = len(raw) >= 320 or not (exact or exact_minus_four)
    complete = len(raw) >= 24 and not truncated and fcs != "fcs_unknown"
    # At the limit, the last IE may itself have been cut at a plausible boundary.
    if len(raw) >= 320 and ies:
        ies = ies[:-1]
    fields = {"ies": ies, "requested_ssids": [], "ht": [], "wps_uuid_e": [],
              "truncated": truncated, "fcs": fcs}
    for tag, ext, size, hex_value in ies:
        value = bytes.fromhex(hex_value)
        if tag == 0:
            fields["requested_ssids"].append(value.decode("utf-8", errors="replace"))
        if tag == 45 and len(value) >= 2:
            bits = int.from_bytes(value[:2], "little")
            fields["ht"].append({
                "ldpc": bool(bits & 1), "channel_width_40mhz": bool(bits & 2),
                "sm_power_save": (bits >> 2) & 3, "greenfield": bool(bits & 16),
                "short_gi_20": bool(bits & 32), "short_gi_40": bool(bits & 64),
                "tx_stbc": bool(bits & 128), "rx_stbc": (bits >> 8) & 3,
                "delayed_block_ack": bool(bits & 1024), "max_amsdu": bool(bits & 2048),
                "dsss_cck_40": bool(bits & 4096), "forty_mhz_intolerant": bool(bits & 16384),
                "lsig_txop_protection": bool(bits & 32768)})
        if tag == 221 and value.startswith(bytes.fromhex("0050f204")):
            pos = 4
            while pos + 4 <= len(value):
                attr = int.from_bytes(value[pos:pos + 2], "big")
                length = int.from_bytes(value[pos + 2:pos + 4], "big")
                end = pos + 4 + length
                if end > len(value):
                    break
                if attr == 0x1047 and length == 16:
                    fields["wps_uuid_e"].append(value[pos + 4:end].hex())
                pos = end
    return Fingerprint(digest([(i, ext) for i, ext, _, _ in ies]),
                       digest([ie for ie in ies if ie[0] not in (0, 3)]), fields, complete)
