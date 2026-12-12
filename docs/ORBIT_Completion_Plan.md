# ORBIT Completion Plan

## Deployment audit — 11 December 2026

- The proximity page now has one light reference map with Node A and Node B at opposite corners. It lists only recently detected named access points with their SSIDs, BSSIDs, and detector risk points. It plots a device only when fresh two-node calibrated coordinates exist. Unmeasured coverage circles and the default 3 m gap were removed.
- The connected `ORBIT_SECURE` hotspot was checked again and is now on channel 6. Node B firmware source, host default and running service, Windows ZIP instructions, and calibration examples now match channel 6. Node A is `LIVE` on `/dev/ttyUSB1`; Node B is intentionally `OFFLINE` until connected. Recheck the channel before the final flash because this hotspot has changed channels before.
- An earlier proximity view used overlapping illustrative sensor circles. That view has been replaced because the circle radii were never measured. In that earlier hardware check, Node A was identified by 42 serial frames on `/dev/ttyUSB1`; after restarting the pipeline on that port, `/health` showed A `LIVE` with 67 accepted frames and zero queue depth while B remained `OFFLINE`.
- Laptop A now allows TCP 9001 on its Wi-Fi interface `wlo1` regardless of Node B's DHCP address. After the rule was applied, Node B connected from `10.85.41.231`; `/health` showed A and B `LIVE`, 16,314 and 1,944 accepted frames respectively, and zero queue depth. This removes the per-IP firewall reconfiguration step on the team-controlled hotspot.
- After the main laptop restarted, the API and dashboard were relaunched. Node A on `/dev/ttyUSB0` returned to `LIVE` and delivered frames with zero queue depth; Node B was `OFFLINE` because its second laptop was not connected at this check. The dashboard responds at `http://127.0.0.1:5173/`.
- The `ORBIT_SECURE` hotspot was on channel 11 at this check. Host and Node B firmware source defaults, setup examples, and the Windows ZIP now use 11; verify the channel again before flashing or demonstrating. The already-flashed Node B image is not updated by a source change.
- Software gate: 135 backend tests passed with one existing skip, 15 dashboard tests and the production build passed, and the Node B focus logic passed a host-compiled test with channel 11.
- A full PlatformIO Node B build was attempted, but the ESP32 platform's toolchain download stalled before compilation and was stopped. No new flash image was produced by this attempt.
- Deployment is pending the final second laptop, an updated Node B flash and real focus/return check, a sustained two-node run, and the chosen location claim's validation. The 3 m demo map is an explicitly labeled one-dimensional RSSI projection, not measured physical distance.

## Temporary Node B reconnection — 11 December 2026

- Laptop B first had Wi-Fi address `10.32.18.25` while Laptop A was `10.85.41.250` on `ORBIT_SECURE`, so TCP 9001 was unreachable. After both joined the same hotspot, Laptop B connected from `10.85.41.25`.
- Both nodes were `LIVE`; the short check showed 15,385 Node A frames and 3,979 Node B frames, zero queue depth, and an established TCP connection. The temporary subnet firewall rule was replaced with a rule for `10.85.41.25` only.
- This confirms transport for the temporary laptop. The hotspot was on Wi-Fi channel 11 while Node B's last flashed home-channel setting was 6, so protected-channel capture and adaptive focus still require the updated Node B firmware configured for the actual channel.
- A later check on 11 December found the same hotspot on channel 6. The software and firmware source defaults now use 6, matching Node B's last flashed home channel. The focus command still needs the updated Node B image; recheck the hotspot channel before flashing and starting the final run.

## Adaptive proximity software — 11 December 2026

- A Node A suspicious-AP alert on a non-home channel now sends a ten-second focus command to Node B over the existing TCP/USB path. The updated Node B firmware returns to its protected home channel automatically; the host limits automatic focus to once per 30 seconds. Local USB Node B uses the same command.
- Calibration and position estimates are channel-specific. Readings from different channels, or from a channel without at least three measured points, cannot produce a position. The dashboard shows relative calibrated zones and signal values rather than an unmeasured metre distance.
- The authenticated calibration collector can request 15-second focus windows while recording a marked point. This requires `ORBIT_LOCATION_CALIBRATION_ENABLED=true`, the final layout, the updated Node B firmware, and the updated forwarder ZIP.
- The proximity screen now uses a portrait signal field and portrait calibrated-position view. It labels both sensors' live status, fades readings older than five seconds, and draws a paired signal only for fresh observations on the same channel. The device list and calibration state remain usable on a narrow screen.
- Software checks: 135 backend tests passed with one existing skip; 14 dashboard tests and the production build passed; Node B focus/automatic-return logic passed its host-compiled test. The main-laptop pipeline was restarted with these changes and Node A is `LIVE`; Node B remains `OFFLINE` until connected. Physical focus, channel-specific calibration, and the final second-laptop run are still unverified.

## Main-laptop software verification — 11 December 2026

- Backend: 128 passed, one pre-existing skip. Dashboard: 13 passed; production build passed. Lint completed with non-blocking warnings. `git diff --check` passed.
- The main-laptop API and dashboard remain active. Node A is `LIVE` and continues to ingest frames; the TCP 9001 receiver is listening. Node B is `OFFLINE` after the temporary Windows laptop disconnected.
- The refreshed Windows ZIP passes archive integrity and matches its three source files byte for byte. It has not yet been exercised on the final Laptop B.
- A fresh firmware build was attempted, but PlatformIO's toolchain download stalled and was stopped before compilation. Earlier Node A firmware was built, flashed, and verified on the board; this attempt provides no new firmware-build evidence.

## Temporary two-laptop smoke check — 11 December 2026

- Node A on the permanent main laptop and Node B on a temporary Windows laptop both reached `LIVE` through the real USB-to-TCP path. Node B delivered more than 8,000 accepted frames in the short run; the queue stayed empty and fresh paired RSSI was available for the protected AP.
- The Windows CP2102 initially had a driver error. After its COM port worked, Laptop A's firewall blocked TCP 9001; a rule restricted to the temporary laptop's current IP allowed the connection. The main laptop's IP changed with the hotspot, so the Windows launcher asks for the current IP rather than embedding one.
- Three beacon-flood alerts coincided with the first Node B connection after a network outage. Buffered serial data is the leading explanation, not a proven cause. Both Windows and Python forwarders now discard buffered data on reconnect. The updated Windows ZIP still needs a run on the final Laptop B.
- The temporary Windows laptop disconnected after the smoke check. The long two-node stability run, physical reconnect test, controlled real EAPOL scenario, calibrated map walk, and final-laptop demonstration remain open. Keep the temporary laptop out of the final acceptance claim.

## Software check — 10 December 2026

- Backend: 126 tests passed, one preexisting test skipped because its saved pre-feature source is absent.
- Dashboard: production build and 13 component/regression tests passed.
- Mock pipeline: Karma and evil-twin alerts appeared; a local API run reported both mock nodes live with zero queue drops or malformed lines. After flood detection was added, accelerated mock beacons were paced at real-time rates; the repeat run raised no false beacon-flood alerts.
- Node B receiver: localhost TCP reconnect and ingestion passed. The Laptop B forwarder had a stray leading backtick that prevented startup; after removal, a pseudo-serial-port-to-TCP smoke test passed.
- BLE: canonical `addr` envelope reaches ingestion and detection; correlation applies once to the observed suspicious Wi-Fi AP. Node A now has a passive BLE scan scheduler, with a one-second Wi-Fi capture pause every ten seconds. This firmware revision still needs compilation and physical validation.
- Beacon and probe flood: source-rate evidence, cross-node duplicate suppression, and focused positive/negative tests are in place.
- At this checkpoint the boards were disconnected, so the new BLE revision, real EAPOL, two-laptop transport, calibrated proximity, 30-minute stability, and a full live demo had not been verified.

## Node A hardware check — 11 December 2026

- Confirmed the connected ESP32-D0WD-V3 as Node A and flashed the BLE-enabled firmware at 115200 baud. PlatformIO verified the written image hash. The combined image needs Node A's 3 MB app partition.
- Live serial output covered Wi-Fi channels 1–11 and included valid BLE advertisements. The bulk-reading serial source accepted 264 Wi-Fi and eight BLE records in a 25-second sample with zero malformed lines.
- In a 35-second hardware/API run, Node A was `LIVE`, Node B correctly `OFFLINE`, 531 frames were accepted, and malformed lines, queue drops, and shutdown queue depth were zero. BLE observation rows were stored in SQLite.
- The live dashboard displayed Node A health and current AP, client, and BLE devices. Backend tests: 127 passed, one preexisting skip. Dashboard build and 13 tests passed.
- The 30-minute passive Node A hardware/API run completed: 21,615 accepted frames, 617 stored BLE observations, zero queue drops, and an empty shutdown queue. Node A stayed `LIVE` at each periodic health check. Three malformed serial lines remain unexplained, so the strict zero-malformed criterion is open.
- Real EAPOL, Node B with the second laptop, proximity calibration, and a full two-node demo still require the relevant physical setup.

## Live-data cleanup — completed 28 November 2026

- [x] The `/devices` API defaults to devices heard within the last 300 seconds.
- [x] The hardware pipeline removes registry and database device rows after 900 seconds.
- [x] Sensor nodes change to `OFFLINE` after five seconds without a frame.
- [x] Live dashboard screens no longer fall back to demo devices, alerts, timelines, node statistics, or proximity records.
- [x] Randomized client MAC addresses are identified as such instead of being presented as named demo hardware.
- [x] Hardcoded demo SSID/BSSID substitutions were removed from the detector and dashboard.
- [x] `ORBIT_DB_PATH` now selects the configured database, preventing isolated mock/test runs from contaminating the live database.
- [x] Existing demo scan history was backed up to `backend/orbit.db.pre-live-cleanup-2026-11-28`, then cleared. The real `Aditya's A36` whitelist entry was retained.
- [x] Python compilation, lifecycle assertions, and the dashboard production build pass.
- [x] Restarted the hardware pipeline with the live-data cleanup revision; the 11 December main-laptop run reports Node A `LIVE` and the dashboard/API are reachable. Physical Node B acceptance remains listed above.

The active-device, retention, and node-offline windows can be changed with `ORBIT_DEVICE_ACTIVE_WINDOW_S`, `ORBIT_DEVICE_RETENTION_S`, and `ORBIT_NODE_OFFLINE_AFTER_S`. The explicit backend `--mode mock` remains available as an isolated test mode; it is never used as a live dashboard fallback.

Operational note: the hardware pipeline that was already running on the host loaded the pre-fix Python modules and continued flushing its old in-memory registry after the cleanup. Stop that process with `Ctrl+C` and restart it with the command below; the new pipeline will then prune stale rows and the new API will expose only the five-minute active window.

## Device identity and location correctness — completed 28 November 2026

- [x] Client rows use a unique MAC suffix (`Client · XX:YY:ZZ`) instead of repeating `Client Station`.
- [x] Locally administered/randomized client addresses carry a visible privacy badge and explanation; they are not merged because the available passive evidence cannot prove they belong to one physical device.
- [x] An AP can no longer be reclassified as a client merely because it transmitted deauthentication or EAPOL traffic.
- [x] The proximity screen no longer duplicates one RSSI value as both Node A and Node B, converts RSSI into invented metres, or places devices on hardcoded campus coordinates.
- [x] The detector records per-node RSSI for ordinary AP and client observations, not only frames that triggered threat evidence.
- [x] Location estimates require fresh readings from both nodes, at least three measured calibration fingerprints, and return the source RSSI pair and confidence.
- [x] Without calibration, the UI shows a clean recent-signal view and explicitly reports location as unavailable.
- [x] Classification, dual-node freshness, KNN API assertions, Python compilation, dashboard build, and dashboard lint completed successfully. Lint reports only existing non-blocking React warnings.

Physical calibration is still an operator task: fix both sensor positions, mark at least three known points in the monitored space, and record simultaneous Node A/Node B RSSI values at each point. Exact position cannot be derived honestly from a single RSSI value or an unmeasured floor plan.

## Today's Execution Plan — One Working ESP32 Node

**Goal:** finish today with one physical ESP32 flashed with ORBIT firmware, producing valid JSON Lines over USB serial, and verified by the laptop ingestion/parser. This is the first release gate; work on Node B, BLE, and full-system polish follows only after this path is proven.

### Order of work

1. **Identify the connected board and serial port.** Inspect the USB device, confirm it is an original ESP32, record its port and MAC, and label it `ORBIT A` unless the operator chooses otherwise. Do not erase flash or change bootloader settings.
2. **Remove hardware-specific assumptions.** Keep upload ports out of tracked config and pass the detected Linux port on the PlatformIO command line. Use Node A's channel hopper for this first bring-up so a router-channel setting is not a prerequisite. Keep any Node B home-channel value configurable, with a documented default.
3. **Build before flashing.** Build the selected environment with the temporary PlatformIO core/toolchain under `/tmp/orbit-esp-tools`. Fix compile errors before touching firmware on the board.
4. **Flash the connected board.** Upload only after the build succeeds and the detected port is confirmed. Keep the existing user firmware/data when possible; do not run a full-chip erase.
5. **Verify the serial contract.** Capture a short JSONL sample at 115200 baud, confirm each line parses and identifies the intended node, and confirm nearby Wi-Fi management traffic produces events. Confirm EAPOL events are marked without transmitting EAPOL payload bytes if that path is included in the build.
6. **Verify backend acceptance.** Feed the captured lines through the existing ingestion/parser path and record the exact command and result. If real traffic is sparse, use a controlled phone/hotspot beacon nearby; do not run active attacks.
7. **Save evidence and update status.** Record board/port, firmware build result, a sanitized sample, and any remaining limitations in this plan and the firmware README. Do not claim a stability period or full project completion until it has actually been measured.

### Completion checklist

- [x] Connected board identity and Linux serial port confirmed
- [x] PlatformIO toolchain ready in `/tmp/orbit-esp-tools`
- [x] Node A firmware compiles successfully
- [x] Firmware flashed successfully to the identified board
- [x] Valid JSONL observed over USB serial
- [x] Backend ingestion/parser accepts the captured sample
- [x] Evidence and remaining gaps recorded below

### Today's bring-up log

| Check | Result |
| --- | --- |
| Board / port | ESP32-D0WD-V3 rev v3.1; MAC `d0:ef:76:ef:56:70`; CP2102 USB-UART `/dev/ttyUSB0`. Identified by USB metadata and bootloader probe. |
| Build | Node A compiled successfully with PlatformIO 6.2.0, Espressif 32 8.0.0, Arduino-ESP32 3.3.12. |
| Flash | Node A upload completed; bootloader verified all flashed image hashes after the radio initialization fix. |
| Serial JSONL | Fresh 3-second capture: 72 lines, of which 71 were complete valid events and one was a partial line caused by opening the stream mid-record. Events identified node `A`, including beacon and probe-response frames. |
| Backend parse | The existing `NodeReaderThread` JSON validator accepted 71 events; `parse_frame` parsed all 71 with zero parser errors. Sample was processed in memory and device addresses were not printed or saved. |

**Diagnosis and fix:** `WiFi.mode(WIFI_MODE_NULL)` did not initialize or start the radio on the selected Arduino-ESP32 core when the initial mode was already NULL. As a result, channel changes and promiscuous capture did not start. Node A now initializes `WIFI_STA` without associating to an access point, registers the receive callback, then enables promiscuous mode. The next live sample confirmed management-frame capture.

**Configuration cleanup:** removed the tracked `COM5`/`COM6` defaults from backend settings and the firmware's Windows-only upload-port settings. Hardware uploads now use the detected port as a command-line option. Node B's home channel is configured in its PlatformIO environment (`build_flags`, currently channel 1) rather than embedded as a fixed source-only value.

**Limitations:** both physical nodes, simultaneous ingestion, and API node health are verified. No EAPOL event occurred during the short samples, so real EAPOL detection remains unverified. BLE, long-duration stability, and browser dashboard validation remain open.

**Node B result:** the second ESP32-D0WD-V3 rev v3.1, MAC `b0:b2:1c:9e:9e:50`, is connected as `/dev/ttyUSB1`. Node A discovered the controlled test hotspot `Aditya's A36` on channel 1, and the operator confirmed its identity. Node B was built and flashed for channel 1. A fresh 3-second capture contained 74 complete events accepted by ingestion and parsed without errors, plus one partial line caused by opening the active stream mid-record. Every complete event identified node `B` and reported channel 1.

**Dual-node pipeline result:** hardware mode now accepts explicit `--node-a-port` and `--node-b-port` options, while retaining the remote Node B forwarder as a fallback. A 10-second simultaneous run read 243 Node A frames and 244 Node B frames with zero malformed frames, zero queue drops, an empty shutdown queue, and no reader-thread errors. The confirmed hotspot beacon was stored in the persistent whitelist; hardware mode no longer injects the mock `HomeNet-5G` trust entry.

**Live API result:** a 30-second dual-node hardware run with FastAPI read 735 Node A frames and 734 Node B frames with zero malformed frames and zero drops. During the run, `/health` reported both sensors `LIVE`, about 29 frames per second each, and queue depth zero. Backend dependencies were installed in the temporary `/tmp/orbit-esp-tools/python` environment.

### Remaining scope after the first node

A measured dual-node stability run, real BLE scanning, full end-to-end dashboard validation, calibration, and the complete demo release gate remain separate completion items. Both working nodes are a verified milestone, not a claim that all project capabilities are complete.

## Purpose

This document is the single implementation plan for turning ORBIT into a real, demonstrable dual-node wireless intrusion detection system. It replaces optimistic status labels with testable completion criteria. The project is complete only when the physical sensors, backend, database, API, dashboard, and controlled demonstration work together end to end.

ORBIT is a passive, local WIDS for a team-controlled test environment. It observes Wi-Fi and BLE radio traffic, sends observations to a laptop, explains detected patterns, and displays them in a dashboard. It must not transmit deauthentication frames, create rogue access points, capture credentials, or be tested against networks without permission.

## Target Outcome

At the final demonstration, two ESP32 sensors monitor a controlled 2.4 GHz test network:

1. Node A hops across Wi-Fi channels 1 through 11 for broad discovery.
2. Node B remains on the protected network's configured channel for continuous observation.
3. Both nodes forward timestamped observations to the backend by USB serial; Node B may use a second laptop and the team hotspot to forward its serial stream.
4. The backend parses frames, detects defined threat patterns, stores observations and alerts in SQLite, and pushes updates to the dashboard over WebSocket.
5. The dashboard shows node health, devices, evidence, alerts, an event timeline, and a calibrated proximity estimate.
6. All claims shown in the demo are backed by recorded frames or deterministic mock scenarios.

## Hardware To Order

| Item | Quantity | Required specification | Purpose |
| --- | ---: | --- | --- |
| ESP32 development board | 2 | Original ESP32, `ESP32-WROOM-32U` module, USB serial, 4 MB flash or more, U.FL/IPEX connector | Node A and Node B; matches the existing `esp32dev` PlatformIO target |
| 2.4 GHz antenna | 2 | U.FL/IPEX compatible, suitable for Wi-Fi and Bluetooth | Improves sensor placement flexibility |
| USB data cable | 2 | Data-capable, not charge-only | Flashing and serial transport |
| Optional USB extension | 1 | 5 to 10 m, data-capable | Node placement fallback when a second laptop or hotspot is unavailable |
| Team-controlled 2.4 GHz hotspot or router | 1 | Fixed, known channel; WPA2/WPA3 configuration available | Safe test network and repeatable channel setup |

Do not substitute ESP32-S2, ESP32-C3, ESP32-C6, or ESP32-S3 boards without changing and testing the firmware target. This project currently targets the original ESP32 Wi-Fi driver APIs. If WROOM-32U boards are unavailable, original ESP32-WROOM-32D DevKit boards are acceptable, but use their onboard antennas.

## System Architecture

```text
Node A ESP32                         Node B ESP32
channel hopper                       fixed protected channel
     | USB serial                         | USB serial
     |                                    v
     |                            Laptop B forwarder
     |                                    | TCP over team hotspot
     v                                    v
                    Laptop A ingestion queue
                              |
       parsers -> detection engine -> SQLite -> FastAPI and WebSocket
                                                  |
                                           React dashboard
```

The sensors are intentionally simple. They capture only the information needed to identify a frame plus bounded raw frame content. Parsing, scoring, persistence, and presentation happen on the laptop.

## Definition Of Done

| Area | Complete when |
| --- | --- |
| Firmware | Both boards flash reliably, emit valid JSON Lines for at least 30 minutes, reconnect cleanly after USB removal, and identify their node IDs and current channel. |
| Wi-Fi discovery | Node A observes management traffic across channels 1 to 11; Node B continuously sees traffic on the configured home channel. |
| Handshake-attempt detection | In a permitted lab scenario, the system observes deauthentication management frames and subsequent EAPOL data frames, correlates them within the configured time window, and produces evidence without storing secrets. |
| BLE observation | The sensor firmware emits real BLE advertising observations in the documented JSON format; the backend parses, stores, and displays them. |
| Detection | Evil-twin, security downgrade, channel mismatch, RSSI anomaly, Karma/probe-response, deauth/EAPOL, and Wi-Fi/BLE correlation rules have passing unit and integration tests. |
| Persistence and API | Restarting the backend preserves alerts, observations, whitelist entries, and calibration data. All REST and WebSocket interfaces are authenticated and tested. |
| Dashboard | Live node status, device list, alert evidence, timeline, whitelist/resolve actions, and empty/error states are usable from a clean browser session. |
| Heatmap | A documented calibration walk creates repeatable fingerprints; the dashboard reports an estimate with a clear confidence limitation. |
| Demo readiness | A scripted mock demo and a controlled live-hardware demo both work twice consecutively, with logs and screenshots saved. |

## Current Baseline And Gaps

The repository already contains a React dashboard, FastAPI backend, SQLite layer, mock RF generator, detection modules, and initial ESP32 Wi-Fi-sniffer firmware. The older roadmap documents do not fully reflect this progress, so implementation must be driven by the checks below.

The following gaps are blocking a claim of full hardware functionality:

1. **Live EAPOL capture remains unverified.** The firmware now checks data frames for LLC/SNAP EtherType `0x888E` and emits metadata only, but no real EAPOL event has yet been observed from the purchased board. Validate it with a permitted lab reconnect scenario before claiming live handshake-attempt detection.
2. **BLE is currently software/mock-ready, not sensor-ready.** The firmware files for BLE scanning are absent, so actual BLE advertisements cannot yet arrive from a board.
3. **The BLE envelope needs one canonical contract.** Firmware, mock generator, parser, ingestion, storage, and dashboard must use the same field names, especially `type`, `node`, `addr`, `rssi`, `name`, `company`, and `raw`.
4. **The real serial throughput must be measured.** JSON plus base64 at 115200 baud can drop frames in a busy environment. The system must expose drops and either raise the baud rate or reduce payloads while preserving required evidence.
5. **Hardware validation is not complete until it is run on the purchased boards.** Code that compiles or works with mocks is not evidence of RF reliability.

## Work Plan

### Phase 1 — Freeze The Interfaces And Baseline Tests

Goal: make every component agree on what an observation is before changing hardware code.

- Create a versioned JSON Lines schema for Wi-Fi management, EAPOL, BLE, node-health, and error/drop telemetry.
- Document field requirements, types, maximum raw payload sizes, and examples in `firmware/README.md` and backend tests.
- Ensure `parse_frame` handles only Wi-Fi envelopes and routes `type: "ble"` through `parse_ble_frame` before Wi-Fi parsing.
- Make the engine consume normalized Wi-Fi and BLE objects rather than raw-envelope special cases.
- Define duplicate suppression and timestamps: laptop receive time is authoritative; ESP32 time is optional diagnostic metadata.
- Run and repair the backend test suite and dashboard production build. Record the commands and results in the README.

Acceptance criteria:

- One fixture for each valid and invalid envelope type.
- Unit tests assert parser, detector, storage, API, and WebSocket behavior.
- Mock mode completes a scripted scenario with expected alerts and no uncaught exceptions.

### Phase 2 — Complete Wi-Fi Detection In Mock Mode

Goal: establish reproducible detection behavior before RF conditions add noise.

- Verify and test trusted-network baselining, SSID collision, security downgrade, channel mismatch, and RSSI z-score behavior.
- Verify the Karma tracker using multiple probe responses from one BSSID to distinct SSIDs.
- Add realistic, byte-valid synthetic EAPOL frames and verify the deauth-to-EAPOL correlation window.
- Add controlled false-positive tests: normal dual-band SSIDs, multiple legitimate APs under one SSID, hidden SSIDs, and ordinary reconnects.
- Validate alert cooldowns, evidence deduplication, database persistence, resolution, and whitelisting.
- Create named mock scenarios for the final demo: baseline, evil twin, Karma, deauth plus EAPOL, BLE correlation, and recovery after sensor disconnect.

Acceptance criteria:

- Every rule has a positive test and at least one negative test.
- A scenario report names the expected device, rule, score contribution, and dashboard result.
- Mock demonstrations never depend on internet access or an LLM response.

### Phase 3 — Harden The Backend, API, And Dashboard

Goal: ensure live observations survive restarts and are readable during a demo.

- Review SQLite schema creation and migrations; use a fresh database and an upgrade path test.
- Add API contract tests for login, protected endpoints, whitelist creation, alert resolution, and invalid requests.
- Verify WebSocket reconnect behavior and avoid duplicate dashboard entries after a reconnect.
- Confirm dashboard states for no sensors, disconnected Node A, disconnected Node B, no devices, no alerts, and backend unavailable.
- Surface useful node metrics: connected state, last frame time, current channel, frames per second, queue depth, dropped frames, and firmware version.
- Add an operator-readable explanation for every evidence rule; the AI narration is optional enhancement, never the only explanation.
- Restrict default credentials and document how to set the demo password securely.

Acceptance criteria:

- A restart retains historical alerts and whitelist entries.
- Browser refresh restores authenticated session according to the chosen policy.
- Dashboard updates within two seconds of a mock observation under normal laptop load.

### Phase 4 — Implement And Validate Wi-Fi Sensor Firmware

Goal: make the two real boards produce the same contract as mock mode.

1. Build the current firmware on the exact Arduino-ESP32/PlatformIO version chosen for the boards.
2. Flash Node A and Node B independently; replace the placeholder upload ports in local configuration only.
3. Add startup JSON/serial diagnostics: firmware version, node ID, build target, MAC address, channel, queue capacity, and baud rate.
4. Validate management-frame capture: beacons, probe requests/responses, deauth, disassociation, and authentication frames.
5. Add a deliberate EAPOL-only data-frame path. It must inspect 802.11 data frames for LLC/SNAP EtherType `0x888E`, preserve required addresses and channel/RSSI metadata, and drop other data frames without copying them to the queue.
6. Keep capture bounded: measure queue-overflow drops, raw-frame truncation, serial send latency, and host parse failures.
7. Raise serial speed only after confirming both USB serial drivers and the host forwarder handle it reliably; update firmware and backend settings together.
8. Run a 30-minute passive stability test per node and save the JSONL logs.

Acceptance criteria:

- Both nodes compile and flash from a clean checkout.
- Each node provides valid JSON Lines for 30 minutes without reset, malformed JSON, or unexplained silence.
- Node B sees the protected test-network frames continuously on its configured channel.
- Controlled deauth and reconnect behavior is detected only in a permitted isolated lab setup.

### Phase 5 — Implement BLE Sensor Support

Goal: replace simulated BLE events with real advertising observations while preserving Wi-Fi coverage.

- Add an `orbit_ble` firmware module and a single scheduler responsible for switching between Wi-Fi observation and BLE scan windows.
- Start with Node B only so Node A keeps broad Wi-Fi coverage. BLE scan windows must be short, measured, and documented because the original ESP32 shares 2.4 GHz radio resources between Wi-Fi and BLE.
- Emit a BLE JSON envelope containing `type: "ble"`, node ID, advertiser address, RSSI, optional advertised name, optional company ID, raw advertising bytes when available, and drop telemetry.
- Validate address normalization, random-address handling, parser behavior, SQLite storage, device rendering, and correlation scoring.
- Compare a known test beacon moving toward and away from the sensors with unrelated BLE devices to establish realistic correlation thresholds.

Acceptance criteria:

- Real BLE advertisements appear in the dashboard and database.
- Wi-Fi Node B remains sufficiently available to meet the protected-channel test scenario.
- Wi-Fi/BLE correlation is demonstrated using repeated, controlled movement, with non-correlated controls recorded.

### Phase 6 — Hardware Deployment And Spatial Calibration

Goal: make the physical layout reliable and explain its limits honestly.

- Place Node A and Node B at documented fixed positions with antennas upright and away from metal/USB noise sources.
- Lock the test hotspot/router to a known 2.4 GHz channel and set `ORBIT_HOME_CHANNEL` accordingly.
- Measure a baseline capture before testing attacks: expected AP BSSIDs, SSIDs, channels, RSSI range, and normal device behavior.
- Walk a known transmitter through a marked floor grid; collect samples at each point from both nodes.
- Store calibration data with date, layout, transmitter, channel, and sensor positions.
- Display proximity as an estimate, not exact location; report low confidence outside the calibrated area.

Acceptance criteria:

- The same calibration route produces broadly consistent zones on a second run.
- The protected test AP is whitelisted with its actual BSSID(s), preventing false alerts.

### Phase 7 — End To End Demo And Release Gate

Goal: prove the system under the same conditions it will be presented.

- Rehearse the mock demo first; it is the reliable fallback.
- Rehearse the hardware demo on the team hotspot with Node A local USB and Node B forwarded from Laptop B.
- Test the fallback topology: both boards directly connected to Laptop A via the USB extension.
- Use only approved, isolated test equipment and scenarios. Do not run active attacks against college or public networks.
- Save a pre-demo database backup, mock scenario command, hardware ports, hotspot IP, home channel, test BSSID, and recovery instructions.
- Perform two successful complete rehearsals without code changes between them.

Acceptance criteria:

- Node health shows both sensors live before the demonstration begins.
- Each planned scenario creates the expected explainable dashboard alert.
- Disconnecting and reconnecting Node B is visible and recovers without restarting the backend.
- A mock fallback can be started in under five minutes.

## Hardware Arrival Checklist

1. Photograph and label the boards `ORBIT A` and `ORBIT B`.
2. Confirm each is an original ESP32 board and identify its USB serial chip and port.
3. Install PlatformIO and serial drivers on both demo laptops.
4. Compile before flashing; then flash the two separate firmware environments.
5. Open serial monitors and confirm the board ID, channel, and JSON output.
6. Change Node B's home channel to the team router's actual 2.4 GHz channel, rebuild, and reflash.
7. Save a baseline JSONL capture from each board before changing the firmware further.
8. Run the hardware-mode backend with one node first, then both nodes, then the Laptop B forwarder topology.

## Test Evidence To Keep

Keep these artifacts in a non-secret project folder or release archive:

- Firmware build logs and board/Arduino-core versions.
- A sample JSONL capture from each node.
- Test results for backend and dashboard builds.
- Mock scenario outputs and expected-alert table.
- A 30-minute stability log with frame and drop statistics.
- BLE scan sample and correlation test results.
- Calibration metadata and a screenshot of the heatmap/proximity result.
- Screenshots or screen recording of each final scenario.
- A short runbook with startup, recovery, and fallback commands.

## Suggested Order Of Work

Complete Phases 1 through 3 immediately while hardware is being delivered. Start Phase 4 as soon as boards arrive. Do not start the heatmap or claim live BLE/EAPOL functionality until the corresponding sensor data is recorded and inspected. Phase 7 is the release gate; if it fails, present the verified mock mode and clearly state which physical capability remains under validation.

## Ownership Template

Before implementation begins, assign one named owner and reviewer to each item:

| Workstream | Owner | Reviewer | Evidence of completion |
| --- | --- | --- | --- |
| Firmware Wi-Fi and EAPOL |  |  | Build log, serial sample, 30-minute test |
| Firmware BLE |  |  | BLE JSON sample and Wi-Fi coexistence results |
| Backend and detection |  |  | Passing tests and scenario report |
| Database, API, and auth |  |  | API contract test report |
| Dashboard and WebSocket |  |  | Production build and browser checklist |
| Calibration and demo setup |  |  | Layout sheet and two rehearsal records |

## Operating Rule

The dashboard must only claim what the evidence supports. A mock event may be labeled simulated; a live alert must identify the real sensor, time, frame type, and evidence rules that produced it. This keeps ORBIT useful as a security-monitoring project and credible in the final evaluation.
