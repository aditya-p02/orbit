# Addendum: optional client address grouping

## Reading the Clients page in plain language

- **Wi-Fi addresses seen** counts radio addresses, not phones. One phone may use many.
- **Suggested groups** are addresses with enough matching clues to suggest one device.
  They are not confirmed identities. Expand a group to read its clues or separate a link.
- **Not linked yet** contains addresses ORBIT cannot safely join. This section starts
  collapsed, with compact address rows rather than a page of large identical cards.
- Each address explains what is missing: changed radio settings, unclear capture,
  insufficient signal/packet-number support, timing, or several equally good matches.
  These explanations do not relax any acceptance requirement.
- **Radio pattern 1**, **Radio pattern 2**, etc. are readable labels for Wi-Fi feature
  combinations. Similar models can share them. One phone can also change its pattern.
  Numbers are display labels, not stable identities; raw hashes are in technical details.
- **Rough device estimate** is conditional on a stable pattern and one address at a time.
  It is not a verified count of phones or people.
- **Searched for** is a requested network name, not the phone's name. Often the device
  asks for available networks without specifying a name; that is normal.
- Phone hotspots such as `ORBIT_SECURE` belong on **Devices**. The grouping page only
  examines client Wi-Fi search messages and cannot automatically name your phone.

Burst-level pattern changes now have their own explanation and session counter.
The existing incomplete-frame counter continues to describe individual frame parsing;
a fully parsed frame can still disagree with another frame in the same burst.

## Purpose and frozen scope

This opt-in sidecar reduces clutter in a **new Clients tab** and provides analytical
context for observed client addresses. It **does not reduce alerts or false positives**,
implement detection, identify people, or modify existing device lists, scores, alerts,
API payloads, database tables, firmware, frame parsing, or mock defaults.

Probe Flood is a documented objective, **not implemented in the current backend**.
This feature does not implement it. Existing Karma detection concerns AP probe
responses, not rotating client probe requests. Existing Watching (20–39), Suspicious
(40–69), and Flagged (70+) states remain entirely outside the sidecar.

## Enabling and running

Disabled by default: `client_grouping.enabled=False`, defined in
`backend/orbit/client_grouping/config.py`. Environment overrides use
`ORBIT_CLIENT_GROUPING_` followed by the uppercase setting name.

Backend (from `backend`, using your existing Python environment):

```bash
ORBIT_CLIENT_GROUPING_ENABLED=true python -m scripts.run_pipeline \
  --mode hardware --node-a-port /dev/ttyUSB0 --node-b-port /dev/ttyUSB1 \
  --api --duration 0
```

Verify the board IDs before choosing serial ports. For remote Node B omit
`--node-b-port` and use the existing TCP forwarder. No firmware changes are needed.

Dashboard (from `dashboard`):

```bash
npm run dev -- --config vite.client-grouping.config.ts
```

The existing Vite configuration does not proxy `/api/client-groups`. The **new,
optional** config extends it with only that proxy, avoiding a frozen-config edit.
`ORBIT_API_TARGET` selects the backend, defaulting to `http://localhost:8000`.
Production hosting must route `/api/client-groups` to the backend on the same origin.
An authenticated successful JSON status response is required to show the Clients
tab; 404 or a development-server HTML fallback hides it. Existing tabs are untouched.

Disabled means no subscriber, router, OpenAPI additions, worker, queue, or grouping
state. Only static configuration is imported. The dashboard makes one discovery
request after login; it stores no grouping data if unavailable.

## Frame-level capture statement

The firmware forwards selected **802.11 management frames** starting at their MAC
header, and metadata-only EAPOL events. It does not forward general client data
traffic. The sidecar accepts **probe requests only** (subtype 4). It uses source
address `a2`, `seq`, RSSI, channel, node ID, and base64 raw bytes. It observes
addresses/radio activity, not all physical devices present.

Hardware capture timestamp, original untruncated length, explicit truncation marker,
and explicit FCS-presence marker are **unavailable**, and listed in sidecar outputs.
Time is `IngestedFrame.laptop_recv_ts`: laptop receive time, including USB buffering
and network-forwarder delay. Precise capture-time handoff and concurrency are not
established. The evaluator requires this receipt time in its input `timestamp` field.

Probe-request IEs start at byte 24. The independent reader preserves order,
duplicates and extension IDs and excludes partial final IEs. The capture limit is
**320 bytes**. Firmware does not explicitly strip FCS; mock builders append none.
Two syntactic hypotheses are tested: exact IE consumption at length and length−4.
Exactly one successful hypothesis gives `no_fcs` or `fcs_present`; both/neither give
`fcs_unknown`. This is a syntactic hypothesis, **not CRC-validated FCS detection**.
Ambiguity excludes the final IE. A 320-byte capture also excludes the final retained
IE conservatively. Unknown FCS, overrun, or limit-hit makes the fingerprint incomplete;
it can never create an accepted edge. Status counters report all outcomes, including
zero counts. Structurally plausible corrupt bytes can still escape this heuristic.

## Evidence model

Coarse hash: ordered IE IDs including extension IDs. Fine hash: ordered
`(id, extension_id, length, bytes)` excluding SSID (0) and DS Parameter Set (3).
HT capability bits are decomposed into named fields. WPS UUID-E, when advertised,
is extracted as a separate exact-match field. Requested SSIDs are context only.
No requested SSID, UUID, manufacturer guess or coarse-only match independently links
addresses. Fine hashes can change when a phone changes its advertised capabilities.

Only locally administered **unicast probe sources** are randomized candidates.
Global probe sources remain observations. The locally administered bit is a candidate
indicator, not proof of address rotation. Beacon/hotspot BSSIDs never enter this logic.

Bursts are per address, with default 1.5-second gaps. Each retains first/last receipt
time, per-node median/count, channel set, sequence endpoints, fingerprint/completeness,
truncation state, context SSIDs and probe count. Cross-node copies join the same burst
when `(address, sequence)` matches within 2 seconds. Copies across nodes count once in
the aggregate rate; retransmissions and sequence reuse remain limitations. Different
receivers still have independent RSSI samples. No clock synchronization is assumed.

Both bursts must have ended before linking; this intentionally delays provisional
grouping until the newer burst's gap expires. For gap `new.first − old.last`, the
gate is `−timing_tol <= gap <= max_gap` (defaults 1 and 30 seconds).
Timing is a gate, never evidence points.

| Evidence | Integer points |
| --- | --- |
| Complete equal fine fingerprint | Required; zero points |
| Sequence advance modulo 4096, 1 through seq_window (128) | 2 |
| Per-node median RSSI difference ≤8 dB | 1 per node, maximum 2 |
| Both nodes available and inter-node difference changes ≤6 dB | 1 |
| Channel-set overlap | Context only, zero points |
| WPS UUID-E exact match | Context only, zero points |
| Sequence discontinuity/missing comparable channel or RSSI | Neutral; unavailable noted |

The decisions supplied no channel point weight, so channel evidence conservatively
adds zero. Acceptance requires at least 2 points and mutual-best matching. Each best
must beat its runner-up by at least 1 point in both directions. Ties remain unresolved;
gap never breaks a tie. All operational windows/tolerances are settings, not detection
weights. Strong = 4+ points; moderate = 2–3; weak below 2 cannot create edges.

Accepted edges are recomputed from retained session observations; the same inputs
produce the same result. Groups are connected components: probable if every edge is
strong, possible otherwise. Removing an edge suppresses it for the remaining session
window and recomputes components. New competing evidence may dissolve an old group.
Coarse-only similarities appear solely as class suggestions.

Before joining components, **every pair of constituent addresses** is checked for
overlap beyond `timing_tol`; a conflicting join is rejected and logged once per
address pair. No destructive address merge occurs.

## Counts, labels and annotations

Per fine fingerprint, lower bound is maximum concurrently active addresses using
the same timing tolerance; upper bound is the number of unlinked components.
`lower <= upper` is asserted. Concurrency means **observed overlapping burst intervals**,
not ground-truth radio simultaneity. Short bursts within tolerance cannot prove
concurrency. The total displayed interval sums class intervals; changing fingerprints
can therefore count one physical device in multiple classes.

Assumption: **one device uses one random address at a time**. This must be verified
on real captures; multiple Wi-Fi interfaces can violate it. Two concurrent phones
with identical fingerprints remain indistinguishable and cannot join one component.
The UI reports `2+ devices, indistinguishable` when supported by observed overlap.
Missing coverage can hide overlap. These are conditional estimates, not guaranteed
physical-device count bounds.

Optional `ORBIT_CLIENT_GROUPING_LABELS_FILE` points to a JSON object such as:

```json
{"021122000001": "Demo phone (operator verified this exact interface)"}
```

Labels are operator-confirmed only for that exact address and never propagate to
inferred peers. Reload/restart is required after editing the file. This file contains
only operator-supplied names and addresses, never fingerprints or inferred history.

Authenticated endpoints:

- `GET /api/client-groups/status`: availability, configuration, queue/error and FCS counters.
- `GET /api/client-groups`: identities, groups, unresolved observations and classes.
- `GET /api/client-groups/{id}`: observations and human-readable link evidence.
- `GET /api/client-groups/annotation/{address}`: randomized candidate, group/class,
  addresses in class/window, aggregate observed probe rate and evidence.
- `POST /api/client-groups/remove-edge`: `{source, target}` removes an inferred edge.

Annotation never reads or mutates an alert object. Aggregate rate is observed
deduplicated probe count divided by the retained class's first-to-last time span,
or null for zero span. It is not a flood detector or channel-duty-cycle correction.

## Privacy, retention and limitations

Lab/demo phones only. Fingerprints, SSID context, groups and edges exist in memory
only. No existing SQLite writes, fingerprint persistence or cross-session linking.
Default TTL is 1800 seconds. Whole bursts expire by their **oldest** observation,
including still-active bursts, ensuring retained samples never outlive TTL; this
conservatively discards some newer observations in the same burst. Runtime eviction
continues while idle. Removing labels from JSON does not retroactively prove identities.

The bounded queue (512 by default) drops oldest pending work under load. A daemon
worker consumes copies of validated observations. Rate-limited errors and dropped-work
counters are exposed. Callback failures cannot stop the detector; grouping results may
be incomplete under load. Snapshot matching uses pairwise comparisons and is intended
for a small lab, not a crowded campus. Grouping is disabled by default.

Known limitations: 2.4 GHz only; one receive channel at a time per ESP32; hopping,
queue loss and serialization miss observations; BLE scanning shares the original
ESP32 radio if implemented (current real BLE scanning is absent); 320-byte truncation;
unknown FCS; receive-time jitter; sequence randomization/wrap/reuse; unstable capability
templates; RSSI affected by channel, antennas, body position and environment. Identical
phone models may be inseparable. An observed address is not a person or a full device.
There are **no accuracy claims** until labeled real-hardware measurements exist.

## Reproducible baseline, logic tests and evaluation

From `backend`:

```bash
python -m scripts.client_grouping_baseline
python -m scripts.mock.client_grouping_scenarios --scenario rotating > /tmp/rotating.jsonl
python -m orbit.client_grouping.evaluate /tmp/rotating.jsonl
python -m pytest tests -q
```

Other opt-in scenarios: `different`, `identical`, `truncated`, `global`.
Existing mock defaults/builders are unchanged. New fixtures extend the builder with
supported rates, HT capabilities, extended capabilities and vendor IEs.

Step 1: 90 client probes under 30 rotating local addresses registered **30 clients,
zero alerts, zero Karma sources**, confirming list inflation without Karma alerts.
This was measured through the existing detector, with injected receive timestamps and
without modifying the live database. No missing Probe Flood rule was invented.

Synthetic logic results (not real-phone accuracy):

| Scenario | Addresses | Accepted groups | Device range | no_fcs | fcs_present | fcs_unknown | truncated / incomplete |
| --- | ---: | ---: | --- | ---: | ---: | ---: | --- |
| One rotating phone | 30 | 1 | 1–1 | 90 | 0 | 0 | 0 / 0 |
| Different fingerprints | 60 | 2 | 2–2 | 180 | 0 | 0 | 0 / 0 |
| Identical simultaneous phones | 60 | 0 | 2–60 | 180 | 0 | 0 | 0 / 0 |
| Capture limit reached | 30 | 0 | 1–30 | 0 | 0 | 90 | 90 / 90 |
| Global-address client | 1 | 0 | 1–1 | 1 | 0 | 0 | 0 / 0 |

Fixtures use unique adjacent sequence-continuity candidates. If several candidates
have equal evidence, grouping intentionally abstains; the fixture result does not
predict how often real phones will be linkable.

The evaluator reads firmware envelopes plus `timestamp` and `true_device` from JSONL
or CSV; CSV numeric fields are converted. It reports homogeneity, completeness,
V-measure, device-count errors and whether the labeled count falls within the range.
Metrics are frame-weighted. Default device-count error is upper/component estimate
minus labeled device count; both bound errors are also reported. Supply one session
of probe requests spanning at most 30 minutes; longer/mixed-type inputs are rejected.
No files are written by the evaluator.

For pre-feature replay verification, save the original API and reader source as
`api_main.py` and `serial_reader.py` in a temporary directory before installing hooks:

```bash
python -m scripts.verify_client_grouping_regression \
  --baseline /tmp/orbit-grouping-baseline \
  --capture /tmp/orbit-grouping-baseline/default-capture.jsonl --record-default
```

The current verification replayed **1006 recorded existing-default mock envelopes**
(5 probe requests) with injected timestamps. Alert address/score/evidence detail/
narration and detector device payloads matched original, flag-off and flag-on runs.
Original and disabled OpenAPI JSON matched. Disabled runtime was not imported; separate
tests confirm no subscription, sidecar thread or route. Runtime/ingestion isolation,
bounded queue, FCS hypotheses, ambiguity, concurrency, TTL and deterministic outputs
are tested independently. No literal whole-run byte/timing equivalence is claimed.

Existing suite: **87 passed before and 87 passed after**. Final combined suite:
**104 passed** (87 existing + 17 new). Tests require the
repository's existing pytest/httpx test tooling; no runtime requirements were added.
FastAPI TestClient hung in the restricted sandbox; the successful API/full-suite runs
used host execution. The production dashboard build passed. No live RF grouping
experiment or visual browser walkthrough has yet been performed.

## Additive file boundary

Only these existing files received feature hooks:

- `backend/orbit/ingestion/serial_reader.py`: conditional subscription at reader startup,
  and isolated delivery after the existing queue put. Seven added lines.
- `backend/orbit/api/main.py`: conditional authenticated sidecar router registration.
- `dashboard/src/App.tsx`: status discovery and conditional Clients tab registration.

All implementation, fixtures, tests, optional development proxy and this addendum are
new files. Pre-existing dirty worktree changes were preserved and excluded from feature
commits. No existing documentation or configuration file was edited for this feature.

New files:

- `backend/orbit/client_grouping/{__init__,config,fingerprint,core,runtime,api,evaluate}.py`
- `backend/scripts/mock/client_grouping_scenarios.py`
- `backend/scripts/client_grouping_baseline.py`
- `backend/scripts/verify_client_grouping_regression.py`
- `backend/tests/test_client_grouping.py`
- `backend/tests/test_client_grouping_api.py`
- `dashboard/src/components/Clients.tsx`
- `dashboard/vite.client-grouping.config.ts`
- `docs/addendum_client_grouping.md`

Synthetic evaluation: rotating and different-profile fixtures have H=C=V=1 and
component count error 0. Identical simultaneous phones have H=1, C≈0.1693,
V≈0.2896, component count error +58, with truth contained in 2–60. Truncated
frames have H=1, C=V=0 and component count error +29, with truth contained in
1–30. Global-client fixture has H=C=V=1 and error 0. These intentionally reveal
abstention/fragmentation, and are **logic tests only**.
