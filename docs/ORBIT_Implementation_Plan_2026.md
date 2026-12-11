# ORBIT implementation plan: reliable wireless evidence and client grouping

**Decision document — 8 December 2026**  
**Status:** Adaptive two-node proximity software implemented on 11 December 2026; real-phone grouping comparison and physical calibration remain open. No performance claim is made for real-phone grouping.  
**Primary recommendation:** Keep ORBIT's detection pipeline. Benchmark its optional client grouper against Kismet on the same labeled captures. Improve acquisition before increasing matching complexity. Use authenticated network identity only as a separately labeled integration.

## 1. Purpose and success criteria

ORBIT must identify wireless threats, display observed radio addresses honestly, and reduce misleading client counts caused by rotating Wi-Fi MAC addresses. The system must never imply that an inferred group proves a particular phone or person. The implementation is successful when two physical nodes reliably deliver the evidence required by the detector; benign traffic does not trigger material false alerts in a measured baseline; suspected address links are explainable and evaluated against labeled real devices; and the dashboard distinguishes observed addresses, suggested radio groups, enrolled identities, and people estimates.

This plan addresses six connected problems: incomplete or missed RF observations; randomized-MAC list inflation; uncertain client linkage; false alerts and weak baselines; unverified live EAPOL and absent live BLE; and location estimates that lack sufficient calibration. It does not promise recovery of a factory MAC, persistent identification of an unassociated phone, or exact people counting from two receivers.

## 2. Current ORBIT baseline and evidence boundary

The repository has ESP32 Node A hopping across 2.4 GHz channels and Node B fixed to a protected home channel. Firmware forwards selected management frames as JSON Lines over USB serial, with up to 320 raw bytes. EAPOL events contain metadata only. Host ingestion timestamps a frame when the laptop receives it. The detector handles SSID collision, security downgrade, RSSI/channel anomalies, Karma responses, and deauth/EAPOL correlation. The dashboard has devices, alerts, proximity, and an optional Clients page. The client-grouping sidecar is disabled by default and consumes probe requests, using information-element fingerprints, sequence continuity, receipt-time windows, and per-node RSSI. Synthetic scenarios exercise its logic. These are observations from repository files, not proof of production RF accuracy. [R1–R5]

Known constraints affect every proposal below: original ESP32 Wi-Fi capture is 2.4 GHz only; Node A hears one channel at a time; the 320-byte cap can remove distinguishing information elements; host receipt time includes USB and forwarding delay; sequence numbers may be reset or randomized; same-model phones can share fingerprints; and real BLE capture and a live EAPOL event have not been verified in the project documents. A Wi-Fi hotspot BSSID, a scanning client MAC, and a BLE advertiser address are different observations and must not be collapsed into one identity. [R2–R5]

## 3. What existing products contribute

| Source | Verified useful behavior | ORBIT adoption decision |
|---|---|---|
| Kismet | Optional Wi-Fi randomized-address linking uses probe IE fingerprint, a handoff time window, sequence continuity or an unambiguous single candidate, and a later quiet period. It records the link method and retains each MAC separately. | Primary behavioral benchmark. Reuse the *decision principles* after real-capture validation; do not replace ORBIT's entire backend merely to obtain this feature. [E1] |
| Cisco ISE, controller and MDM | EAP-TLS/managed identity can identify an enrolled device after its MAC changes. | Possible future managed-network integration. Label it as authenticated identity. Passive ESP32 probes cannot supply this evidence. [E2] |
| Cisco Meraki and Spaces | Meraki filters some randomized MACs from location analytics; Spaces combines connected-client context and other sensors for occupancy. | Provide separate aggregate counts, with coverage and method displayed. Filtering is a policy for a metric, not proof that two MACs match. [E3–E4] |
| Extreme AirDefense and Arista WIPS | Commercial attack detection and rogue-AP classification. | Compare detection scenarios and operator explanations. Their public documents do not establish a superior passive probe-linking algorithm for ORBIT's input. [E5–E6] |
| Espresso and Cappuccino research | Multi-signal association of randomized probes. | Consider only after a labeled corpus shows a specific failure of simpler matching and contains the needed signals. [E7–E8] |

The `reverse-engineer-anything` skill can investigate a specific supplied commercial application, firmware artifact, or authorized live instance. It cannot recover hidden behavior from marketing text or reconstruct packets the sensors did not capture. If a product is supplied later, record artifact version, hashes, exact UI/API observations, and unknowns before using a finding as design evidence.

## 4. Target architecture and data contract

The acquisition layer emits immutable **observations**, one per received frame or BLE advertisement, with node ID, frame type, addresses, channel, RSSI, host receipt time, raw captured length, original length if known, truncation flag, FCS status if known, and sensor health counters. Observations feed the detector and optional grouping sidecar independently. The detector emits alerts with rule, score, timestamp, affected address or AP, and frame evidence. The grouping sidecar emits address classes, suggested edges, unresolved reasons, and a conditional device-count range. An operator-confirmed label applies only to the exact verified address unless a separate authenticated identity source explicitly supplies a stronger link. [R2–R4]

Version the serial envelope and keep the reader backward-compatible during a rolling board update. The protocol must define Wi-Fi management, EAPOL metadata, BLE advertising, startup/health, and drop-counter records. A new field is optional to old readers; a missing field is shown as unavailable rather than guessed. Reject malformed or over-limit input at ingestion. Keep raw EAPOL payloads out of the host, as the current design requires. Add no persistent cross-session fingerprint database. Existing alerts, whitelist entries, and device rows must remain unaffected by grouping failures. [R2–R4]

**Implementation touchpoints:** firmware `orbit_sniffer.h/.cpp`, Node A/B entry points and PlatformIO settings; ingestion `serial_reader.py` and `frame_source.py`; parsing `frame_parser.py`/`ble_parser.py`; sidecar `fingerprint.py`, `core.py`, `runtime.py`, `config.py`, `evaluate.py`, and API; detector `engine.py` and affected rule modules; storage only where observation/health contracts require it; dashboard `Clients.tsx`, `Devices.tsx`, `Nodes.tsx`, `Proximity.tsx`, and API types; mock builders, fixtures, tests, and the operator runbook. Modify a component only when the relevant phase demonstrates a need.

## 5. Phase 0 — Record the baseline before changing behavior

**Work:** Record commit ID, firmware versions, board identifiers, protected SSID/BSSID/channel, laptop topology, serial speed, current config, and sensor placement. Run the existing backend tests and dashboard build. Save a 30-minute passive capture in a controlled location with both nodes and note per-node frames, malformed lines, queue drops, truncation, channel dwell, CPU load, and gaps. Keep a copy of representative raw envelopes and their parsed results. Record existing alert counts and why each was produced. Label the current Clients page result as a baseline, not ground truth. Do not expose private SSIDs or MACs in public artifacts.

**Output:** A dated baseline bundle with sanitized samples, logs, test results, and a reproducible command sheet. **Exit gate:** Another team member can replay the saved sample and reproduce the same detector and grouper output. If this fails, repair reproducibility before tuning rules.

## 6. Phase 1 — Make capture quality measurable

**Work:** Add firmware startup and periodic health records for board ID, firmware version, selected channel, frames seen, frames emitted, queue overflow, serial failures, and Wi-Fi/BLE duty time. Add original frame length and explicit truncation marker where the promiscuous callback provides them; retain captured length separately. Establish whether the driver supplies or strips FCS, and record the result only if actually known. Measure serial throughput and host parse failures at the current baud rate before changing it. If busy-scene loss is material, first reduce unnecessary emitted fields or increase serial capacity with a paired firmware/reader change. Preserve complete probe IEs when possible; raise the 320-byte cap only after memory and throughput tests. Do not silently hash or treat truncated IEs as complete. [R2–R4]

**Tests:** Unit fixtures for valid/invalid versioned records and both old/new envelope versions; long probes ending on and beyond the capture limit; reconnect and partial-line recovery; queue overflow counter behavior. A 30-minute hardware run per node must produce valid lines, monotonic counters, a documented channel schedule, and no unexplained reset or silent period. **Exit gate:** The team can quantify how much evidence is missing. No algorithm change proceeds if capture loss or truncation dominates the test corpus.

## 7. Phase 2 — Build a labeled, real-device evaluation corpus

**Work:** Use consenting lab phones and laptops with known physical labels. Include at least two identical phone models, two different models, iOS and Android where available, one stationary and one moving transmitter, simultaneous scanning, association/disassociation, hotspot operation, screen-on/off transitions, and repeated capture sessions. Capture both nodes simultaneously. Mark device ownership from controlled test scheduling, device-side logs, or one-at-a-time intervals; do not infer labels from the MACs being evaluated. Record which frames are Wi-Fi probes versus AP beacons or BLE advertisements. Include benign campus-like background as unlabeled context only; never count it as labeled truth. [R4]

**Dataset manifest:** date, device/model/OS, Wi-Fi mode, test schedule, node placement, channel plan, sensor versions, capture loss, truncation share, and labeling method. Store raw data under restricted access and publish only sanitized fixtures. Keep at least one session entirely held out from rule tuning.

**Metrics:** Pairwise false-link rate and recall, false-link count per session, abstention rate, device-count interval coverage and width, fragmentation per physical device, precision by model and scan state, and time until a link appears. Report both frame-weighted and address-pair metrics because many probes from one device can distort frame-weighted scores. Add confidence intervals across sessions where sample size supports them. **Exit gate:** At least one complete labeled session passes ingestion and evaluator checks; any unknown ground-truth interval is excluded from accuracy calculations.

## 8. Phase 3 — Compare with Kismet and improve grouping conservatively

**Work:** Feed equivalent raw 802.11 observations into Kismet and ORBIT, preserving timestamps and node provenance. A custom Kismet datasource is possible but is a separate integration effort; an independent monitor-mode capture can be used first if the capture equivalence is documented. Enable Kismet's optional Wi-Fi randomized-MAC linking and record version/configuration. Compare the same transitions, especially same-model simultaneous phones. Do not compare ORBIT's two-node capture to a richer Kismet capture without stating the coverage difference. [E1, E9]

Review ORBIT's existing acceptance logic against labeled errors. Potential changes are conditional, not automatic: (a) wait for the prior MAC to remain quiet before accepting a handoff, as Kismet does; (b) reject weak or sparse fingerprints; (c) expose a distinct sequence-based versus ambiguity-free timing method; (d) add explicit evidence for packet loss and time uncertainty; (e) calibrate RSSI tolerances per node and channel only if measurements support it. Keep mutual-best matching, cannot-link overlap checks, reversible edge removal, and address-level records. Never use an SSID or matching model fingerprint alone as a link. [R4, E1]

**Promotion rule:** A proposed change replaces the current rule only if it improves a preregistered primary metric on held-out captures without increasing false links beyond the agreed limit. Suggested initial engineering gate: zero observed false links on the held-out lab set, with the sample size and confidence limit reported; this is not a claim of zero population risk. Secondary metrics are recall and device-count range width. If a candidate cannot meet the false-link gate, keep it as an unlinked similarity hint. **Exit gate:** A versioned comparison report lists every erroneous link and abstention with a packet-level explanation.

## 9. Phase 4 — Separate detection, counting, and identity in APIs and UI

**Work:** Keep the Devices page as observed addresses and APs. On Clients, show observed probe addresses, suggested groups, unresolved addresses, and a conditional count range in distinct fields. Each group must show its link method, evidence, competing candidates, time window, node coverage, and missing evidence. Use terms such as "suggested same radio" and "operator verified exact address"; reserve "authenticated device" for a future trusted integration. Do not carry a guessed group ID into a detector alert as a confirmed attacker identity. Alerts should reference the exact observed source/BSSID and retain the original evidence. [R4]

If the team's goal is occupancy, add an aggregate metric only after a labeled count experiment. Show the counting method, exclusions, and coverage. Meraki's filter demonstrates a valid way to avoid inflated counts, but exclusions must be visible and must not suppress security observations. If an authenticated network feed is later integrated, use a separate provenance field and allow an operator to inspect which MACs were authenticated; do not retroactively assert that earlier anonymous probes belonged to that enrollment. [E2–E4]

**Tests:** API shape and access-control checks, UI text assertions, edge removal and recomputation, no alert mutation when grouping is enabled/disabled, no persistence of inferred identities, and a browser walk through no data, ambiguous data, and a confirmed enrolled identity. **Exit gate:** A reviewer can determine what was observed, inferred, or authenticated from a screenshot and detail response.

## 10. Phase 5 — Validate attack detection on real RF evidence

**Work:** Treat Extreme AirDefense and Arista as comparison checklists for rogue AP, evil twin, spoofing, and disassociation scenarios. Verify ORBIT's SSID/BSSID baseline, security profile comparison, channel changes, RSSI anomaly, Karma response behavior, and deauth/EAPOL correlation against controlled positive and negative captures. Test ordinary multi-AP deployments, same SSID on different bands, benign reconnects, hidden SSIDs, a phone hotspot, and malformed frames. Alert scores must state their evidence; narration may paraphrase it but cannot invent observations. [E5–E6, R1, R5]

**EAPOL gate:** Produce a permitted lab reconnect where real EAPOL metadata is captured by the fixed-channel node. Verify addresses, channel, ordering, and deauth correlation. A mock success does not close this gate. **Alert acceptance:** Every rule has a positive and a realistic negative hardware or replay case; benign baseline false-alert frequency is reported with capture duration and environment. Tune thresholds only on development captures, then rerun the held-out baseline.

## 11. Phase 6 — BLE and spatial estimates, only after data exists

**BLE:** The current BLE path is not sensor-ready. Agree on one envelope (`type`, node, advertiser address, RSSI, optional name/company/raw advertisement) and then implement real scanning without silently stealing Node B's protected-channel coverage. Measure the duty-cycle cost. If the Wi-Fi guard loses required coverage, use a dedicated BLE radio rather than weakening Wi-Fi detection. Treat BLE private addresses as separate observations; do not link them to Wi-Fi identities by matching signal alone. Kismet's BLE behavior is a useful benchmark only once ORBIT captures real BLE advertisements. [R3, E1]

**Location:** Use measured two-node RSSI fingerprints at known grid points and repeat a walk with a held-out route. Report zone-level estimates and error distribution, not exact coordinates or triangulation claims unsupported by geometry. A hopping node may hear a different channel at each sample; calibrate by channel and device posture where necessary. Reject or mark low-confidence estimates outside the calibration area. [R1, R5]

## 12. Phase 7 — Integration, operations, and release gate

Run the complete mock scenario and the two-node hardware scenario twice without code changes between runs. Include a node disconnect/reconnect, a heavy-traffic period, an ambiguous pair of identical phones, a controlled evil twin/Karma/deauth case, and an ordinary benign period. Verify authentication, alert retention, whitelist behavior, WebSocket recovery, sidecar isolation, and a fallback demo. Save firmware/build versions, commands, sanitized logs, metric tables, screenshots, and the evaluator output. Keep the client grouper opt-in until held-out hardware measurements meet the agreed gate. [R4–R5]

**Release decision:** Ship each capability with its own evidence label: `verified on real hardware`, `verified by replay`, `mock-only`, or `not yet verified`. The report and dashboard must agree. If BLE or EAPOL has no real capture, omit live-capability claims. If grouping has unacceptable false links, ship observations and similarity classes without accepted links. If occupancy has no labeled count study, show radio-address counts only.

## 13. Work sequence, dependencies, and owners

| Order | Work package | Dependency | Primary owner | Deliverable |
|---|---|---|---|---|
| 0 | Reproducible baseline | None | Backend + hardware | Capture bundle and current metrics |
| 1 | Versioned envelope and loss telemetry | Baseline | Firmware + ingestion | Validated capture contract |
| 2 | Labeled phone corpus | Reliable capture | Hardware + evaluation | Restricted corpus and manifest |
| 3 | Kismet comparison and rule decision | Labeled corpus | Grouping + evaluation | Error ledger and selected rules |
| 4 | UI/API evidence language | Rule decision | Backend + dashboard | Explainable groups and counts |
| 5 | Hardware detection validation | Reliable capture | Detection + hardware | Rule-level positive/negative evidence |
| 6 | BLE and location | Separate real observations | Firmware + calibration | Duty-cycle and error measurements |
| 7 | Release rehearsal | All claimed features | Whole team | Signed capability checklist |

Sequence is dependency-based rather than a fixed calendar. A small team can overlap UI wording and detector replay work with data collection, but should not tune grouping on synthetic fixtures and claim field accuracy. Keep each phase's commands and evidence in the repository or a linked restricted archive.

## 14. Risk register and decisions

| Risk | Failure mode | Mitigation and decision trigger |
|---|---|---|
| False link between two phones | Wrong identity/count and misleading investigation | Prioritize false-link control; retain raw address records; abstain on ties; audit every held-out false link. |
| Fragmented one-phone history | Inflated count | Display count range and unresolved reasons; improve capture before widening gates. |
| 320-byte truncation or missing FCS facts | Incorrect fingerprint | Mark incomplete and exclude from accepted links; measure rate before changing buffer size. |
| Node A channel gaps and serial drops | Missing overlap or handoff evidence | Record duty cycle and drops; require adequate coverage for evaluation; consider additional receiver only if measured need warrants it. |
| Randomized sequence numbers | Sequence continuity fails | Treat sequence as optional evidence; never make it a required universal identity key. |
| BLE/Wi-Fi coexistence | Home-channel guard misses attacks | Measure duty cycle; use dedicated BLE hardware if needed. |
| Product comparison mismatch | Overstated superiority | Use same packets or disclose different capture coverage, versions, and settings. |
| Privacy and retention | Tracking beyond lab purpose | Obtain participant consent, restrict raw captures, limit retention, avoid inferred cross-session identities, and disclose opt-in grouping. |
| Proprietary-product claim | Implementation based on unknown algorithm | Use REA only with a specific supplied target; record observations and unknowns; do not present inferred internals as facts. |

## 15. Source and repository evidence register

**Repository sources**  
[R1] ORBIT overview, `README.md`; [R2] firmware capture contract, `firmware/README.md` and `firmware/lib/orbit_common/orbit_sniffer.h`; [R3] host ingestion, `backend/orbit/ingestion/serial_reader.py`; [R4] grouping design and implementation, `docs/addendum_client_grouping.md` and `backend/orbit/client_grouping/{core,fingerprint,evaluate,config}.py`; [R5] project completion plan, `docs/ORBIT_Completion_Plan.md`. The repository paths refer to the 8 December 2026 working tree; verify commit ID in Phase 0.

**External sources**  
[E1] Kismet, randomized MAC addresses: https://www.kismetwireless.net/docs/readme/configuring/randomized_macs/  
[E2] Cisco, Randomized and Changing MAC Deployment Guide: https://www.cisco.com/c/en/us/products/collateral/wireless/randomized-changing-mac-dg.html  
[E3] Cisco Meraki, MAC randomization troubleshooting: https://documentation.meraki.com/Platform_Management/Dashboard_Administration/Troubleshooting_and_Support/Troubleshooting/Meraki_and_MAC_Address_Randomization  
[E4] Cisco Spaces, setup FAQ: https://spaces.cisco.com/setupguide/faq/  
[E5] Extreme AirDefense, WIPS guide: https://documentation.extremenetworks.com/airdefense/10.5/usrgd/GUID-52289DD0-CCFC-4F02-923E-E0F2C181E8AF.shtml  
[E6] Arista Cognitive Wi-Fi: https://www.arista.com/en/products/cloudvision-cue?id=7  
[E7] Espresso research paper: https://www.cse.ust.hk/~gchan/papers/info21_vMac.pdf  
[E8] Cappuccino research paper: https://cse.hkust.edu.hk/~gchan/papers/TMC23_cappuccino.pdf  
[E9] Kismet datasource extension: https://www.kismetwireless.net/docs/devel/datasources/  
Platform limits: Android compatibility definition, https://source.android.com/docs/compatibility/17/android-17-cdd ; Apple Platform Security, https://help.apple.com/pdf/security/en_CA/apple-platform-security-guide-v.pdf .
