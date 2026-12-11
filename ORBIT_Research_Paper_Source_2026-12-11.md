# ORBIT: Two-ESP32 Passive Wireless Intrusion Detection and Evidence-Aware Client Analysis

**Research-paper source dossier, 11 December 2026.** This is a working source document, not a claim that every hardware acceptance test has passed. It records the project's goal, implemented system, measured results, prior research, gaps, and remaining experiments. Replace local test-network identifiers and obtain consent before using any capture in a publication.

## 1. Abstract draft

ORBIT is a low-cost, passive wireless intrusion detection system (WIDS) built around two original ESP32 boards and a laptop. Node A hops across 2.4 GHz Wi-Fi channels to discover nearby management traffic and periodically scans BLE advertisements. Node B remains on the protected Wi-Fi channel to reduce the blind period created by hopping. Both boards emit bounded JSON Lines over USB; a second laptop can forward Node B's stream over a private LAN to the main laptop. The backend validates and parses observations, compares them with a trusted-network baseline, records explainable evidence for suspected evil twins, security downgrades, channel mismatches, Karma responses, deauthentication/handshake patterns, and management-frame floods, and serves an authenticated live dashboard. An optional, isolated client-grouping sidecar studies randomized probe addresses without claiming a person's identity. A proximity view uses separate RSSI readings from both receivers and withholds position until measured calibration points exist. Initial physical checks confirmed Node A's Wi-Fi/BLE path and a short two-node transport run. Long final-laptop stability, controlled real EAPOL, labeled grouping accuracy, and physical proximity calibration remain to be measured. [R1–R8]

**Suggested paper keywords:** wireless intrusion detection, ESP32, passive Wi-Fi sensing, BLE advertisements, randomized MAC addresses, explainable evidence, RSSI fingerprinting, low-cost sensing.

## 2. Research problem and intended result

A single low-cost Wi-Fi receiver can observe only one 2.4 GHz channel at a time. Hopping expands discovery coverage but creates gaps on the network being protected. Modern phones also change Wi-Fi addresses, so a list of observed MAC addresses does not equal a list of physical devices or people. RSSI varies with placement, antenna orientation, walls, and body position; two uncalibrated values cannot establish an exact location. Existing enterprise WIPS and location platforms offer stronger infrastructure and authenticated identity sources, while a two-ESP32 project has a narrower evidence budget. [E1–E10]

ORBIT's original goal is to demonstrate a working, passive two-node WIDS for a team-controlled 2.4 GHz test network. Success means the sensors reliably forward valid observations; Node B continuously covers the protected channel while Node A explores others; detection rules produce explainable alerts on controlled scenarios; ordinary traffic has a measured baseline; BLE observations reach storage; the dashboard reflects real live state; and any displayed position is based on a repeatable physical calibration. The later research goal is to improve acquisition and evaluate cautious randomized-address grouping against labeled captures and Kismet, without claiming recovery of a factory MAC or a person's identity. [R1, R2, R6]

**Explicit non-goals:** transmitting deauthentication frames, creating a rogue AP, collecting credentials, storing EAPOL payload bytes, identifying people from passive MAC addresses, exact location from two raw RSSI values, and claiming 5 GHz coverage from original ESP32 hardware. [R1, R2, R6]

## 3. Hardware, software, and topology

| Component | Role | Current implementation or constraint |
| --- | --- | --- |
| ESP32 Node A | Broad discovery | Hops channels 1–11 with a 300 ms dwell; one-second passive BLE scan every ten seconds pauses Wi-Fi promiscuous capture, then restores it. |
| ESP32 Node B | Protected-channel guard | Remains on `ORBIT_HOME_CHANNEL`, set in `firmware/platformio.ini` before flashing; no BLE scan. The protected hotspot's actual channel must be checked before each final demonstration. |
| USB serial | Sensor transport | Both boards emit one JSON object per line at 115200 baud. ESP32 Wi-Fi is used for capture, not for uploading observations. |
| Main laptop, Laptop A | System of record | Python ingestion, parsing, detector, SQLite, FastAPI, WebSocket, and React/Vite dashboard. It reads Node A locally and listens for Node B on TCP 9001. |
| Second laptop, Laptop B | USB-to-TCP bridge | The Windows package uses built-in PowerShell and a CP210x virtual COM port. A Python/pyserial alternative exists. It forwards raw JSON lines and does not run detection or store the project database. |

The main laptop is the permanent ORBIT host. The Windows laptop used on 11 December was a **temporary** Node B test machine, not the final second laptop. The package asks for Laptop A's current local IP because a hotspot change altered the address during testing. The receiver port is unencrypted and is restricted by firewall to Laptop B on a trusted local network. [R2, R3, R7]

**Data path:** ESP32 radio callback → bounded firmware event queue → JSON Lines over USB → local reader or Laptop B forwarder → Laptop A ingestion queue → Wi-Fi/BLE parsers → detection engine and optional grouping sidecar → SQLite/API/WebSocket → dashboard. The grouping sidecar does not alter alert scores or device storage. [R2–R5]

The firmware captures selected 802.11 management frames: beacon, probe request/response, authentication, deauthentication, and disassociation. It identifies EAPOL by EtherType and emits metadata rather than EAPOL payload bytes. Wi-Fi raw capture is capped at 320 bytes, so information elements near the tail can be truncated. BLE events include Node A, advertiser address, and RSSI; private BLE addresses are observations, not proven identities. Original ESP32 radios cover 2.4 GHz and cannot see 5 GHz traffic. [R2, R4]

## 4. What the system does with each observation

The main laptop validates the JSON envelope, expected node ID, mandatory fields, and line length. A frame receives a host receipt timestamp; this is **not** the radio capture time. Serial readers and the Node B TCP receiver tolerate disconnects. The ingestion queue is bounded so a burst cannot grow memory without limit; drops and malformed records are counted. The serial reader uses bounded bulk reads so active Wi-Fi traffic does not overrun a byte-by-byte reader. [R3]

The parser decodes frame control, addresses, SSID, channel, RSN/security information, and selected information elements from retained management bytes. An EAPOL marker is parsed as a separate metadata-only event. The detector maintains a whitelist and trusted AP baseline, creates per-address device records, accumulates rule evidence, and saves alerts and observations to SQLite. The API requires authentication for protected endpoints, while `/health` exposes operational node state. The dashboard lists devices, alerts, timeline, node health, clients when grouping is enabled, and an honest proximity view. [R3–R5]

| Detection family | Evidence used | Interpretation and caveat |
| --- | --- | --- |
| Evil twin / SSID collision | Trusted SSID advertised by an untrusted BSSID | Suspicion of impersonation; nearby APs with different names are not automatically rogue. |
| Security downgrade | Trusted SSID collision plus missing/weaker advertised protection | Stronger when compared with a measured trusted baseline. |
| Channel mismatch | Trusted SSID collision on an unexpected channel | Depends on a current protected AP channel; routers can change channel. |
| RSSI anomaly | Trusted baseline versus unusual signal strength | A location or orientation change can also change RSSI. |
| Karma/probe-response trap | One AP answering probes for multiple requested SSIDs | Suggests a response pattern; requires controlled replay or lab validation. |
| Deauth/disassoc and EAPOL | Burst of disconnect frames followed by EAPOL metadata | Detects a handshake attempt pattern; does not store handshake secrets. A real lab sequence remains unverified. |
| Beacon/probe flood | Distinct management-frame count from a source in a short window | A rate warning, not proof of malicious intent. Buffered serial data can create a false burst if forwarded late. |
| Wi-Fi/BLE correlation | Nearby BLE advertisement after suspicious Wi-Fi evidence | Supplementary context only; matching RSSI does not prove one physical device. |

Rule weights and the Watching/Suspicious/Flagged thresholds are defined in `backend/orbit/config/settings.py`; the state machine prevents an individual clue from being presented as a categorical attack verdict. Alerts retain their rule evidence and plain-language narration. [R4]

## 5. Randomized MAC address problem and current sidecar

Apple and Android use private or randomized Wi-Fi addresses to reduce cross-network tracking. A client may keep a private address for one network, rotate it, or use different addresses while probing. Therefore, a MAC list can overcount phones; conversely, two phones of the same model may look similar. The locally administered bit is a useful clue but not a full proof of randomization. [E9, E10, E3]

ORBIT's optional grouping sidecar examines **probe requests only**. It keeps raw observed addresses separate, parses ordered information elements, records a fine and coarse capability fingerprint, and forms time-bounded bursts. An edge between randomized addresses requires complete matching fine fingerprints and enough supporting evidence from sequence continuity and per-node RSSI. Matching uses mutual-best candidates with a runner-up margin; ties and overlapping/conflicting bursts remain unresolved. Accepted edges form suggested groups for the current session. Operator labels apply only to the exact verified address. The sidecar is disabled by default and has no claimed real-phone accuracy because a labeled capture corpus has not yet been gathered. [R5]

The sidecar reports incomplete or ambiguous FCS/truncation information rather than inventing missing capture metadata. It also distinguishes observed address count from a conditional rough device-count range. A grouped address is a **hypothesis about radio behavior**, not the hardware MAC, a persistent identity, or a person. [R5, E1]

## 6. Proximity and location evidence

Both nodes can record RSSI for the same AP or client on the same channel. The live smoke check showed fresh paired readings for the protected AP. Paired RSSI makes a calibrated area estimate possible; it does not by itself triangulate a point. The current position estimator uses measured fingerprints at at least three known positions and withholds a location when calibration is absent, readings are stale, or RSSI lies outside the sampled range. The dashboard can still show per-node signal and reading age. [R6]

The final layout needs a physical survey: fix node positions, measure their separation and antenna orientation, mark a local grid, hold one controlled transmitter at each point for repeatable samples, then revisit points as held-out checks. Report zone error and uncertainty, not invented metres. The temporary Laptop B layout was not calibrated. A proposed later experiment is to pause Node A on a suspicious device's channel for paired samples while Node B stays on the protected channel. Moving Node B away from that channel would sacrifice continuous guard coverage and should be a measured, bounded option only after the original project passes. [R6, R8]

## 7. Prior systems and research: what ORBIT learned

| Source | Relevant published behavior | Gap relative to two ESP32s / ORBIT decision |
| --- | --- | --- |
| Kismet [E1] | Optional randomized-address linking uses probe IE fingerprint, time proximity, sequence continuation or a unique candidate, and a quiet period. It preserves each address and records the link method. | Best behavioral benchmark for ORBIT's sidecar. Compare on the same labeled capture; do not transplant an unverified accuracy claim. |
| Cisco ISE/controller/MDM [E2] | Managed identity and EAP-TLS/certificate context can follow an enrolled endpoint across MAC changes. | Passive ESP32 frames do not contain that authenticated identity. Treat a future network integration as a separate evidence class. |
| Cisco Meraki [E3] | Documents how randomization changes client counts, health views, and location analytics; some randomized addresses are filtered from location analytics. | Filtering is a metric policy, not proof that two MACs are one device. ORBIT must label address count and any estimated device range separately. |
| Cisco Spaces [E4] | Uses supported network infrastructure, maps, AP placement, and other telemetry for location/occupancy outcomes. | A two-sensor passive system cannot claim the same spatial coverage or enterprise identity context. Measured node placement is mandatory. |
| Extreme AirDefense [E5] | Commercial WIPS detects rogue AP, evil twin, masquerade, and denial-of-service patterns with managed sensors. | Useful detection-category comparison, but public documentation does not expose a validated randomized-probe linking algorithm for ORBIT's input. |
| Arista WIPS [E6] | Emphasizes distinguishing authorized, rogue, and external APs and reducing false alarms. | Motivates ORBIT's trusted baseline and cautious alert wording; proprietary infrastructure/classification is not reproduced. |
| Espresso [E7] | Research associates randomized probes using information elements, sequence number, RSSI, and minimum-cost flow. | Interesting higher-complexity comparator after ORBIT has a labeled corpus; published mall results are not ORBIT results. |
| Cappuccino [E8] | Research adds self-supervised correlation and flow-based association on multimodal probe evidence. | Requires much more training/evaluation evidence than the present project has; defer until simpler rules fail on held-out data. |
| Apple and Android platform guidance [E9, E10] | Documents private-address behavior and why MAC observations may change across networks or sessions. | Sets the privacy and identity boundary for all UI labels and paper claims. |

**Selection:** retain ORBIT as the working WIDS and use Kismet as the primary comparison for randomized-address behavior. Commercial enterprise suites solve a broader infrastructure problem; they are valuable baselines for detection language and identity-source design, not drop-in software for two USB ESP32s. Research algorithms are candidates for later controlled comparison, not a justification for claiming phone identity today. [E1–E10]

## 8. Gaps covered so far and measured evidence

| Gap | Change or test | Evidence status on 11 December 2026 |
| --- | --- | --- |
| One receiver misses channels | Node A hops 1–11; Node B guards one channel | Both physical roles produced JSON. Short two-node LAN run worked; final-laptop long run pending. |
| Sensor-to-host throughput | Bounded firmware queue; host bulk serial reads; bounded TCP lines | Node A 30-minute run accepted 21,615 frames, with zero host queue drops and three malformed lines. |
| Real BLE path absent | Node A passive BLE scan and canonical BLE envelope through parser/storage | Node A live run stored 617 BLE observations in 30 minutes. |
| Remote Node B path unproven | Windows PowerShell ZIP and Python alternative, TCP receiver, firewall guidance | Temporary Windows laptop delivered over 8,000 frames; final laptop, USB reconnect, and long run pending. |
| False positions and device labels | Separate per-node RSSI; calibrated-only position; explicit randomized-address labels | API returned paired RSSI for protected AP; no current physical grid, so position remains unavailable. |
| Mock-only attack examples | Two mock rehearsals with Karma and evil-twin scenarios | Both 25-second rehearsals produced expected alerts with zero queue drops and malformed lines. Real controlled EAPOL remains open. |
| Reconnect-induced false flood | Windows/Python forwarders now clear stale serial input after connecting | Three beacon-rate alerts appeared at first temporary connection; buffer-reset code and focused Python test pass. Updated Windows package needs final-laptop verification. |

The temporary Windows run's early flood alerts should not be interpreted as a measured attack. They coincided with the forwarding of data after a blocked connection; the stale-buffer explanation is the leading engineering inference, not a proven radio event. A client probe-rate alert before that connection also needs a labeled benign baseline before calling it malicious. [R3, R4, R7]

As of this dossier, backend tests passed **127 tests with one pre-existing skip** before the forwarder regression test was added; its focused regression suite then passed. Dashboard tests passed **13/13**, and the production build passed. The repository is an uncommitted working tree based on Git `ba81015`; these counts are test outcomes, not field accuracy estimates. [R7]

## 9. Reproducible experiments for the paper

**Experiment A: acquisition reliability.** Fix both nodes and the protected AP channel. Log Node A/B accepted frames, malformed lines, queue drops, link interruptions, BLE observations, RSSI age, and firmware/driver versions for at least 30 minutes on the **final** Laptop B. Repeat after a USB unplug/replug and a network reconnect. Do not use the temporary Windows run as the final stability result.

**Experiment B: controlled detection.** Record a benign baseline first. In an approved isolated lab, run labeled SSID collision, security downgrade, channel mismatch, Karma response, beacon/probe flood, and reconnect/EAPOL scenarios. Compare expected rule evidence, alert time, and false positives. Do not transmit deauth frames against public networks or capture credentials.

**Experiment C: randomized-address grouping.** Obtain consent and ground-truth device labels for multiple phones, including same-model phones and devices with privacy settings enabled. Capture normal scan activity at different densities. Replay identical observations through ORBIT's opt-in sidecar and Kismet when the packet formats allow a fair comparison. Report pairwise false-link rate, missed-link rate, abstention rate, address-count inflation, capture completeness, and sensitivity to time/RSSI thresholds. Split tuning and held-out sessions; do not tune on the reported test set.

**Experiment D: location.** Measure the node baseline and at least three calibration positions, then hold out a walk or repeated points. Report median and upper-tail zone error, share of readings rejected as stale/outside calibration, and changes when Node A is hopping versus briefly dwelling on the target channel. Two sensors and multipath may leave ambiguous zones; preserve this uncertainty in the UI.

Use `backend/scripts/run_pipeline.py`, `backend/scripts/calibrate_location.py`, `backend/orbit/client_grouping/evaluate.py`, and the scripts listed in [R5] for reproducible runs. Store raw captures only in a restricted consented folder; publish sanitized aggregate results and software revision/parameter settings. [R5–R8]

## 10. Tools and implementation choices

- **Firmware:** C++ with Arduino-ESP32 on PlatformIO (`espressif32@8.0.0`, Arduino-ESP32 3.3.12 in the Node A verified build), ESP32 promiscuous Wi-Fi API, passive BLE scanner, serial JSON Lines. Node A uses a 3 MB `huge_app.csv` application partition because the Wi-Fi/BLE image exceeds the default app slot. [R2]
- **Backend:** Python, pyserial for local USB readers, standard-library TCP sockets for Node B forwarding, JSON/base64 parsing, detection modules, SQLite persistence, FastAPI/Uvicorn API, authenticated WebSocket updates, pytest for regression tests. [R3, R4]
- **Dashboard:** React, TypeScript, Vite, Tailwind CSS, and component/regression tests with Node's test runner. [R4]
- **Windows Laptop B package:** built-in Windows PowerShell `System.IO.Ports.SerialPort` and `TcpClient` in a ZIP with a batch launcher. The CP210x virtual COM port driver is needed for the ESP32 USB bridge; WSL is unnecessary. [R7, E11]
- **Research and verification:** project source/doc review; official Kismet, Cisco, Meraki, Spaces, Extreme, Arista, Apple, Android, Espressif, Silicon Labs, and Microsoft documentation; Espresso/Cappuccino primary papers; live serial, API, SQLite, network socket, mock, and automated-test observations. [E1–E12]

## 11. Current completion status and paper claim boundary

**Verified:** Node A's Wi-Fi/BLE firmware runs on physical ESP32 hardware; a 30-minute Node A run and BLE persistence were recorded; the temporary dual-node USB/TCP topology reached both LIVE and produced paired RSSI; the main-laptop API/dashboard proxy and software regression checks pass; two mock attack rehearsals worked. [R2–R7]

**Still required for original completion:** final second laptop and its COM driver; 30-minute final two-node run with drop/malformed metrics; USB/network reconnect test; a controlled real EAPOL event; a measured proximity grid and held-out walk; two complete live demonstrations without code changes. The dashboard must keep position unavailable until calibration. [R1, R6, R7]

**Research implementation after the original system:** acquire labeled phone captures, benchmark the optional sidecar against Kismet, then change grouping thresholds or acquisition fields only where the held-out evidence shows a concrete failure. A commercial ISE/MDM identity integration would require a managed network and remains a separate future line of work. Dynamic channel coordination for proximity is a later experiment; Node B's guard role is retained during the original acceptance run. [R8]

## 12. Source register

**Repository evidence, current working tree**

- [R1] `README.md` and `docs/ORBIT_Completion_Plan.md`: goal, system architecture, acceptance gates, chronology.
- [R2] `firmware/README.md`, `firmware/platformio.ini`, `firmware/src/main_node_a.cpp`, `firmware/src/main_node_b.cpp`, `firmware/lib/orbit_common/orbit_sniffer.h/.cpp`: radio roles, capture contract, BLE schedule, EAPOL handling.
- [R3] `backend/orbit/ingestion/frame_source.py`, `backend/orbit/ingestion/serial_reader.py`, `backend/scripts/node_b_forwarder.py`, `backend/scripts/run_pipeline.py`: transport, validation, and runtime.
- [R4] `backend/orbit/parsing/`, `backend/orbit/detection/`, `backend/orbit/storage/`, `backend/orbit/api/`, `dashboard/src/`: parser, evidence, database, API, dashboard.
- [R5] `docs/addendum_client_grouping.md`, `backend/orbit/client_grouping/`: opt-in grouping design, metrics, caveats, and evaluator.
- [R6] `docs/location_calibration.md`, `backend/orbit/detection/heatmap.py`, `backend/scripts/calibrate_location.py`, `dashboard/src/components/Proximity.tsx`: calibrated-position model.
- [R7] `docs/ORBIT_Second_Laptop_Setup.md`, `ORBIT_NodeB_Windows.zip`, `backend/tests/`, `dashboard/tests/`: remote setup and test evidence.
- [R8] `docs/ORBIT_Implementation_Plan_2026.md` and `.pdf`: earlier research decision and dependent implementation plan.

**External primary sources**

- [E1] Kismet, [Randomized MAC addresses](https://www.kismetwireless.net/docs/readme/configuring/randomized_macs/), especially optional linking, retained address records, and link-method labels.
- [E2] Cisco, [Randomized and Changing MAC Deployment Guide](https://www.cisco.com/c/en/us/products/collateral/wireless/randomized-changing-mac-dg.html), including managed EAP-TLS/MDM identity across MAC changes.
- [E3] Cisco Meraki, [Troubleshooting Meraki and MAC Address Randomization](https://documentation.meraki.com/Platform_Management/Dashboard_Administration/Troubleshooting_and_Support/Troubleshooting/Meraki_and_MAC_Address_Randomization), including client-count and location-analytics effects.
- [E4] Cisco Spaces, [Setup FAQ](https://spaces.cisco.com/setupguide/faq/), infrastructure, floor-plan and sensor prerequisites.
- [E5] Extreme Networks, [AirDefense WIPS guide](https://documentation.extremenetworks.com/airdefense/10.5/usrgd/GUID-52289DD0-CCFC-4F02-923E-E0F2C181E8AF.shtml), attack categories and sensor monitoring.
- [E6] Arista, [Cognitive Wi-Fi and WIPS](https://www.arista.com/en/products/cloudvision-cue?id=7), rogue/external AP distinction and false-alarm discussion. Vendor claims were not independently benchmarked here.
- [E7] Tan and Chan, [Efficient Association of Wi-Fi Probe Requests under MAC Address Randomization](https://www.cse.ust.hk/~gchan/papers/info21_vMac.pdf), IEEE INFOCOM 2021 (Espresso).
- [E8] He, Tan, and Chan, [Self-Supervised Association of Wi-Fi Probe Requests Under MAC Address Randomization](https://cse.hkust.edu.hk/~gchan/papers/TMC23_cappuccino.pdf), IEEE Transactions on Mobile Computing, 2023 (Cappuccino).
- [E9] Apple Support, [Use private Wi-Fi addresses on Apple devices](https://support.apple.com/en-us/102509).
- [E10] Android Open Source Project, [MAC randomization behavior](https://source.android.com/docs/core/connect/wifi-mac-randomization-behavior) and [implementation](https://source.android.com/docs/core/connect/wifi-mac-randomization).
- [E11] Silicon Labs, [CP210x USB-to-UART VCP drivers](https://www.silabs.com/software-and-tools/usb-to-uart-bridge-vcp-drivers?tab=downloads).
- [E12] Espressif, [ESP32 boot mode and DTR/RTS behavior](https://docs.espressif.com/projects/esptool/en/latest/esp32/advanced-topics/boot-mode-selection.html); Microsoft, [SerialPort.ReadLine](https://learn.microsoft.com/en-us/dotnet/api/system.io.ports.serialport.readline) and [device problem property](https://learn.microsoft.com/en-us/powershell/module/pnpdevice/get-pnpdeviceproperty).

**Citation and publication note:** Vendor pages document product behavior but are not head-to-head empirical comparisons. Espresso/Cappuccino metrics belong to their authors and datasets. The ORBIT numbers above are local engineering observations with the stated durations; they must not be presented as statistical accuracy, person-count performance, or a completed final deployment.
