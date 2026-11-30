## RESUME UPDATE — 2026-11-30 evening (latest)
- Latest user preference overrides the all-address clutter: Proximity now shows only APs with an actual nonempty, uncorrupted SSID plus suggested client groups (possible/probable), one row/marker per group. Ungrouped clients, unresolved/fingerprint-only classes, hidden SSIDs and artificial BLE labels are excluded from this view. Storage, evidence, grouping logic and other tabs are unchanged.
- Groups use latest active member's actual RSSI/position (never mix different addresses' node readings) and preserve the highest observed member score/state in display. Show all member MACs and explain suggested identity and representative signal source. SSID duplicates remain separate APs by MAC. App passes grouping feature status into Proximity; enabled group API failures keep the last successful filtered view with an error instead of silently hiding groups.
- Both node panels are always visible with live status, selected-device RSSI and supported estimated distance/unavailable state. Every device/group row also lists Node A and B RSSI and distance fields; no fabricated distances for uncalibrated/unsupported positions. Physical map still has measured node markers.
- Live filtered-view verification: 9 named APs, 0 suggested active groups, 20 unfiltered addresses at check. Vite serves filtering and node panels; frontend tests (including group collapse, weak/one-node signals, physical distances and invalid range cases) and production build pass. New code only affects dashboard; no new hardware/scoring changes. Browser automation remains unavailable.
- User requested maximum detection coverage/all devices. Proximity now DEFAULTS to an all-device SIGNAL map, separate from the calibrated physical-position view. It plots actual per-node RSSI across -127..0 dBm, with categorical lanes for A-only, B-only and latest-signal/no-node-detail addresses. Every address in the existing 5-minute device API window is shown; no minimum RSSI or physical radius filter. Equal signal readings can overlap; full address list and keyboard selection remain available. It does not invent directions, room positions or metre distances.
- Physical-position view remains available via toggle and retains A36-only calibration filter plus freshness/range guards. Did NOT apply phone-specific calibration to unrelated transmitters. Prior near-node measurement question remains unanswered, but is not required for the all-device signal view.
- Live all-device verification: 35 addresses, 13 both-node / 19 A-only / 3 B-only, weakest latest RSSI -97 dBm. Vite serves the new view; frontend tests and production build pass. No firmware/backend/scoring changes in this UI expansion. Existing firmware had no RSSI cutoff; Node A scans CH1-11, B stays CH6. No claim to detect silent devices, unsupported bands/channels, or signals below hardware sensitivity. Browser automation still unavailable.
- Near-node validation FAILED: user moved A36 beside a sensor; UI still showed ~1.3m to both despite A RSSI=-24/B=-65. Root cause: weighted KNN always stays inside the P1/P2/P3 triangle (y>=0.5); the initial grid cannot locate a phone beside either node (y near 0). Previous displayed distances were inferred from this interpolated point, not independent physical ranging. Do not claim validated ranging.
- Fixed unsupported outputs: KNN now returns no estimate outside either node's measured RSSI min/max range, clears cached position, and map requires readings no older than 5s with <=5s skew. This is a conservative rejection check, not proof that all in-range positions are accurate.
- `/heatmap` now also returns independent per-device RSSI, reading ages and position_status (estimated/outside_calibration/waiting_for_nodes/not_calibrated/uncalibrated_device). Frontend shows live per-node RSSI/ages even without a position, explains why metres are unavailable, and polls every 1s (Node A remains limited by its sweep).
- Backend restarted with the same hardware ports and target settings. Verified live A readings -35 -> -34 -> -23 dBm, B -65 -> -64 -> -63; outside_calibration and no target coordinates returned. Vite serves age fields and 1-second timer. All 3 original measured calibration points preserved.
- Latest tests: backend 117 passed, 1 skipped, 1 TestClient warning; frontend regression tests and production build pass. Near-node regression failed on old code and passes on fix. No new firmware changes in this fix.
- Pending user question: which node is A36 beside, and measured phone-to-antenna gap in cm? No answer yet. Before saving an added near-node point, also confirm its direction/coordinates within the measured reference area; distance to one node alone does not specify position. Do not invent near-node coordinates. Current passive firmware measures RSSI, not time of flight; precise live ranging is not available from these readings alone.
- Previous backend shutdown counters included 2577 malformed frames (A=20784/B=18350 read), queue depth 0 and reported drops 0. Future serial stability validation remains necessary; do not claim zero malformed frames.
- Updated Proximity after user requested prototype-style map details: Node A/B markers with live/offline status, measured 2m baseline and 1m reference depth, metric grid, approximate distances from the estimated position to each sensor, heat-style position glow using existing threat colors, keyboard-selectable markers. All observed devices remain in a list below the map, including devices without calibrated positions. Threat scoring unchanged.
- Geometry uses this session's confirmed 2m by 1m area; source has a shortcut comment requiring persisted layout metadata before using another layout. Distances are estimates derived from KNN position, not direct RSSI ranging. Glow is a display highlight, not measured RF coverage. Removed heuristic percentage confidence from map/details UI. Frontend regression tests and production build pass. CUA browser host unavailable, so no new browser walkthrough.
- Fixed dashboard session expiry: shared protected-request handler emits unauthorized event; App returns to login and unmounts polling pages. Clients requests use the shared handler too.
- Fixed Node Health charts dividing by zero on their first sample. Frontend regression tests and production build pass; live proxy login/cookie checks pass for devices, alerts, heatmap and grouping status. Browser walkthrough not performed.
- Restarted hardware backend with grouping, calibration endpoint and A36 target filter enabled; dashboard at http://localhost:5173/.
- Current verified ports: Node A `/dev/ttyUSB1`, Node B `/dev/ttyUSB0`.
- Node B hardware MAC reconfirmed `b0:b2:1c:9e:9e:50`; successfully uploaded CH6 at 115200 with esptool hash verification. Live serial check: B, CH6, 96 A36 frames out of 98 frames. A36 hotspot changed from CH11 to CH6 after restart.
- CH6 image saved as `firmware/artifacts/node_b-channel6-2026-11-30.bin`, 878656 bytes, SHA-256 `03ab8741a62d5c604f4338d40ee1e068364c54d3f144ab2797cff3203f91f67a`.
- Capture has been RESTARTED with A `/dev/ttyUSB1`, B `/dev/ttyUSB0`, grouping + calibration endpoint + A36 target filter. Dashboard stays running at http://localhost:5173/.
- Found Node A hopping starvation: its unbounded queue-draining loop could prevent the 300ms hop check on busy channels. Repaired one loop condition to respect the existing dwell deadline. Node A was uploaded at 115200, hash verified successfully. Live 12-second check: nine observed channels, 27 A36 frames. Node A remains the hopper.
- Both nodes now supply fresh A36 readings: read-only 20-second sampling returned A=24 distinct readings, B=77; medians -64/-54 dBm, readiness true.
- Operator confirmed P1 ready (nodes 2m apart, A36 0.5m perpendicular from A). P1 collection SAVED and DB verified: (x=0,y=0.5), median A=-65/B=-69 dBm, 20/77 distinct samples.
- Operator confirmed P2 ready, 0.5m perpendicular from B on SAME side as P1. P2 SAVED and DB verified: (x=1,y=0.5), median A=-70/B=-67 dBm, 26/77 distinct samples.
- Operator confirmed P3 ready, 1m perpendicular from baseline midpoint on SAME side. P3 SAVED and DB verified: (x=0.5,y=1), median A=-40/B=-64 dBm, 30/76 distinct samples. All 3 measured points are now saved.
- Verified live `/heatmap` THROUGH dashboard proxy: calibrated=true, grid_points=3, A36 estimate present (snapshot x=0.494,y=0.915, A=-37/B=-63). User should see ORBIT_SECURE marker in Proximity after next 5-second refresh. Browser rendering has not been visually checked.
- A36 still scores 0 / Unknown; calibration did not alter detection scoring. A14 trusted hotspot is still unverified. Target filter deliberately remains A36-only; other devices do not have validated physical positions. Revisit measured P1/P2/P3 without saving to assess actual accuracy next. Displayed KNN confidence is a heuristic, not measured accuracy.
- Backed up the live DB before measured calibration as `backend/orbit.db.before-measured-calibration-2026-11-30`; SQLite quick_check passed, 0 calibration points.
- Regression check `firmware/tests/test_node_a_hopping.cpp` fails on old loop and passes on repair with a continuously full queue. Node A build passes; exact uploaded image saved as `firmware/artifacts/node_a-hopping-repair-2026-11-30.bin`, 878784 bytes, SHA-256 `fe601fee723aa85207c65534694972ae5920fe183123a6500e93bd73234b37f0`.
- Node A MAC reconfirmed `d0:ef:76:ef:56:70`. Full read at 460800 failed without writing flash. Full 4MB backup at 115200 COMPLETED before upload, saved/flushed/verified as `firmware/.pio/recovery/node_a-full-flash-before-hopping-repair-2026-11-30.bin`, SHA-256 `9699e79ca119d61aae9dcd5caa504e7ec72a3c0ae979b234b4b0a31bc96427f6`. Original `/tmp/orbit-node-a-before-hopping-repair.bin`, log `/tmp/orbit-node-a-backup.log`. Keep recovery backups private.
- Saved CH11 binaries match SHA-256 `337ea963ea64d8d010f8dff9686e39c2695fc117983da71feb2c0ee70877fec0`.
- Full-flash backup is 4,194,304 bytes, SHA-256 `316166c8f164c70ed23ba9d96e9a1a3ea661e0a2e136b3424c036112e0d9df84`.
- Recreated `/tmp/orbit-venv` with backend dependencies, pytest/httpx, esptool and PlatformIO. Restored core/packages under `/tmp/orbit-esp-tools/core` from cached packages. Firmware platform pinned to previously verified `espressif32@8.0.0`; mirror certificate failures fall back normally, no TLS bypass.
- Dashboard production build passed. Explicit backend tests outside sandbox: 113 passed, 1 skipped, 1 TestClient warning; isolated test DB. Sandboxed test run stalled and was stopped.
- P1/P2/P3 physical placements confirmed and collected. Keep nodes fixed. Next accuracy check: revisit measured points without saving; do not claim measured location accuracy before this check.

## PREVIOUS CHECKPOINT
saved: 2026-11-30T03:15:36+05:30
project: ORBIT
branch: main
session_goal: Locate A36 after restoring dual-node capture and client grouping

### Urgent shutdown handoff
- User requested saving everything because laptop may shut down imminently.
- **NO new firmware has been uploaded in this session.** Node B is still on CH1.
- Firmware for Node B CH11 compiled successfully; binary is on the project drive:
  `firmware/.pio/build/node_b/firmware.bin` (859K, built 30 Nov 03:05).
- A separate durable copy was saved and flushed to disk:
  `firmware/artifacts/node_b-channel11-2026-11-30.bin`.
- `firmware/platformio.ini` is PREPARED for CH11 and upload_speed=115200.
  This describes the NEXT build/upload, not what is currently on the board.
- The READ-ONLY full flash backup at 115200 completed successfully during save.
  esptool confirmed **4,194,304 bytes** read; no flash was written.
  A matching SHA-256 copy was saved and flushed on the project drive:
  `firmware/.pio/recovery/node_b-full-flash-before-calibration-2026-11-30.bin`.
  This recovery folder is git-ignored; keep the flash backup private (may include NVS).
  Original temporary output: `/tmp/orbit-node-b-backup-115200.bin`.
- Fast full reads (460800, 230400), chunked reads and ROM-only reads failed.
  Individual small reads succeeded; 115200 progressed beyond the failure area.
- Full backup is verified complete. Earlier failed reads did not erase/write flash.
- Backend was stopped to release Node B for backup. Dashboard was then stopped
  at the user's explicit shutdown request; no project services should be running.
- Flash read completed; no esptool upload, backup, or build job remains running.
- Old running backend PID was 203648 (stopped); never reuse PIDs after reboot.
- Do not flash anything during an imminent shutdown. Resume on stable power.

### Verified hardware and demo roles
- Nodes are in the same room, fixed **2 metres apart**, measured by the user.
- Latest mapping: Node A `/dev/ttyUSB1`; Node B `/dev/ttyUSB2`.
- Ports change after unplug/reboot; confirm firmware node IDs before use.
- Both CP2102 adapters advertise identical USB serial `0001`; by-id is ambiguous.
- Node A hardware MAC: `d0:ef:76:ef:56:70` (channel hopper, unchanged).
- Node B MAC verified by esptool: `b0:b2:1c:9e:9e:50`.
- Node B verified original ESP32-D0WD-V3 rev v3.1, 4MB flash.
- A36 is the DEMO ATTACKER, not the trusted AP.
- A36 hotspot SSID `ORBIT_SECURE`, BSSID `C2:7A:D6:3F:15:C3`.
- Latest advertised channel is 11; hotspot is open. Recheck after restart.
- Galaxy A14 5G is intended TRUSTED hotspot; it has not been verified/whitelisted.
- Do not whitelist the attacker just to get an alert or a location.
- Both nodes were LIVE and queues empty before stopping for backup.

### Decisions / permissions
- User initially asked not to keep changing B's channel; preserve A's hopping.
- After explaining A alone cannot provide two-node location, user authorized:
  "ok do what ever u need" for location setup, including B CH11 for this session.
- One hopper discovers devices; calibration still requires both to hear A36.
- Do not derive physical separation/coordinates from USB ports or raw RSSI.
- No measured phone points exist. Never invent readings/positions to show a map.
- Preserve detection scoring and submitted behavior; no score changes were made.
- Preserve unrelated dirty worktree changes; repository is heavily uncommitted.
- Ponytail full remains active; no subagents unless explicitly authorized.

### Completed software / verification
- Additive client grouping implemented under `backend/orbit/client_grouping/`.
- Default OFF: `ORBIT_CLIENT_GROUPING_ENABLED=true` enables it.
- Sidecar copies validated ingestion frames to bounded drop-oldest worker queue.
- No existing DB writes or scoring/alert changes from the grouping sidecar.
- Rule-based fine fingerprint + timing gate + RSSI/sequence support; mutual-best.
- Ambiguity and concurrent addresses stay separate; TTL/session memory only.
- Separate Clients tab; existing Devices list deliberately remains per-address.
- New page now uses plain language, collapsed unresolved rows and specific reasons.
- Hashes are hidden in optional technical details; no numeric probabilities.
- Live grouping was healthy but accepted no real-phone links in checked samples.
- Changing radio settings within bursts was one confirmed abstention reason.
- No claim of measured real-phone grouping accuracy.
- New optional Vite config proxies the sidecar without editing existing config:
  `dashboard/vite.client-grouping.config.ts`.
- Fixed SSID corruption in existing parser with user's explicit authorization.
  Trailing bytes resembled duplicate SSID IEs and overwrote ORBIT_SECURE.
  Parser now preserves first SSID, excludes partial final IE, rejects >32-byte SSID.
- Registry can replace a corrupt replacement-character label with a valid name.
- A36 was verified displaying ORBIT_SECURE correctly in live API/dashboard.
- Corrected baseline preloader DB isolation before API import.
- Earlier baseline test preload had polluted live DB with TestNet/MyNet2 fixtures.
  This was disclosed; user authorized cleanup. Test records were backed up/removed.
- Removed old A36 trust, TestNet/MyNet2 trust, test alert, corrupted Karma alert/events.
- Backups on project drive:
  `backend/orbit.db.before-repair-2026-11-30`
  `backend/orbit.db.before-location-calibration-2026-11-30`.
- Last FULL backend suite: **114 passed**, 1 TestClient deprecation warning.
- Grouping frontend helper/render checks passed; production dashboard build passed.
- Browser automation unavailable; no claimed visual browser walkthrough.
- Existing suite originally 87 passed; grouping baseline 30 addresses, zero alerts.
- Probe Flood is NOT implemented; grouping reduces clutter/provides context only.

### Location preparation added this turn (not yet deployed)
- `backend/orbit/api/calibration.py`: authenticated read-only per-node RSSI endpoint.
  `/calibration/readings/{address}` returns values, timestamps, ages, readiness.
- Route is opt-in: `ORBIT_LOCATION_CALIBRATION_ENABLED=true`.
- `ORBIT_LOCATION_TARGET_BSSID=C2:7A:D6:3F:15:C3` restricts heatmap estimates to A36.
  Avoid applying phone-specific calibration to unrelated transmitters.
- `backend/orbit/api/main.py`: minimal router hook and optional target filter.
- `backend/scripts/calibrate_location.py`: polls for 20 seconds; requires >=5
  distinct fresh readings per node, takes medians, writes existing calibration_grid
  only after success and supplied measured coordinates; refuses duplicate positions.
- `backend/tests/test_location_calibration.py`: median, auth/freshness and target tests.
- `docs/location_calibration.md`: complete preparation and measured-point procedure.
- Existing `calibration_grid` table remains unchanged, **0 saved points**.
- These location additions, SSID repairs and some other own changes are uncommitted.

### Toolchain / build status
- Temporary environment `/tmp/orbit-venv` contains runtime + pytest/httpx + PlatformIO.
- PlatformIO 6.2.0 installed; core `/tmp/orbit-esp-tools/core`.
- Build succeeded: Espressif32 8.0.0, Arduino 3.3.12, esptool 5.4.0.
- B image uses 46,072 B RAM and 870,792 B flash (within limits).
- Package mirror had certificate errors; official fallback worked, no TLS bypass.
- Fast serial flash reads failed; 115200 is the currently working read speed.
- Download cache moved out of RAM to ignored project artifacts:
  `firmware/.pio/platformio-download-cache` (~1.1GB).
- Installed compiler packages still under /tmp and may disappear on shutdown.
- Reuse the on-drive binary after reboot rather than needlessly downloading again.
- Temporary diagnostic scripts: `/tmp/orbit_inspect_ssid.py`,
  `/tmp/orbit_backup_node_b.py` (chunked backup attempt; failed, no write).

### Commits completed earlier (all additive feature changes)
- 3edfab0: rotating-client baseline scenario.
- 81fea1e: sidecar/API/Clients tab and minimal existing-file hooks.
- dcec4ae: isolation/ambiguity/replay tests.
- d22b0e0: labeled capture evaluation CLI.
- 85a3dbd: retention and subscriber startup isolation.
- 40279ec: grouping addendum.
- d9a74cc: plain-language Clients page and abstention explanations.
- Never stage all existing dirty files; unrelated changes belong to the user.

### Next steps on stable power
1. Check git status, current processes and USB inventory; do not trust old PIDs/ports.
2. Verify the saved full-flash backup on the project drive (4,194,304 bytes).
   It completed and was copied off /tmp before this handoff ended.
3. Confirm current A36 channel and Node B hardware MAC before any upload.
4. Upload the already-built CH11 Node B firmware at 115200; no full-chip erase.
   Use PlatformIO with upload-port current B port and configured upload_speed.
   Preserve Node A firmware. If serial cannot sustain the transfer, request a better
   data cable/direct USB connection; do not claim successful flashing without verify.
5. Verify fresh Node B JSON reports node B/channel11 and actually sees A36.
6. Restart backend with grouping + calibration + A36 target settings below.
7. Verify /calibration/readings shows fresh A36 observations from BOTH nodes.
8. Have user mark/confirm real phone positions, then collect three samples.
9. Revisit points without saving and assess map behavior honestly.
10. Continue trusted A14, remote second laptop, stability, EAPOL and BLE validation.

### Open physical questions / calibration layout
- Async question pending: is 1 metre clear space available on one side of the
  line between the two nodes? User has not answered it yet.
- Proposed LOCAL reference area: 2m baseline, 1m depth; not full room dimensions.
- A at x=0, B at x=1, y=1 means 1m perpendicular into the chosen side.
- P1: 0.5m in front of A -> (x=0,y=0.5).
- P2: 0.5m in front of B -> (x=1,y=0.5).
- P3: 1m in front of baseline midpoint -> (x=0.5,y=1).
- Keep phone height/orientation and antenna positions consistent.
- Do not collect until the user actually places the phone and confirms each point.

### Resume commands (verify ports first; /tmp environment may need recreation)
```bash
cd "/run/media/ghost/TENSHI DRIVE/orbit/orbit/backend"
ORBIT_CLIENT_GROUPING_ENABLED=true \
ORBIT_LOCATION_CALIBRATION_ENABLED=true \
ORBIT_LOCATION_TARGET_BSSID=C2:7A:D6:3F:15:C3 \
/tmp/orbit-venv/bin/python -u -m scripts.run_pipeline \
  --mode hardware --node-a-port /dev/ttyUSB1 --node-b-port /dev/ttyUSB2 \
  --api --duration 0
```
```bash
cd "/run/media/ghost/TENSHI DRIVE/orbit/orbit/dashboard"
npm run dev -- --config vite.client-grouping.config.ts
```
```bash
cd "/run/media/ghost/TENSHI DRIVE/orbit/orbit/backend"
/tmp/orbit-venv/bin/python -m scripts.calibrate_location \
  --address C2:7A:D6:3F:15:C3 --check
```
```bash
# ONLY once the user is physically at the measured P1 position:
/tmp/orbit-venv/bin/python -m scripts.calibrate_location \
  --address C2:7A:D6:3F:15:C3 --x 0 --y 0.5 \
  --label 'P1: 0.5m in front of A; nodes 2m apart'
```

---
## Historical snapshot — 28 November (superseded where different above)
saved: 2026-11-28T17:14:36+05:30
project: ORBIT
branch: main
session_goal: Resume a real dual-ESP passive wireless monitoring system

### Active Tasks
- Restart the hardware pipeline so it loads the latest backend code.
- Check Devices and Location pages from a clean browser session.
- Calibrate location with measured Node A and Node B fingerprints.
- Continue stability, EAPOL, and real BLE hardware validation.

### Achievements
- Node A and Node B firmware build, flash, and emit valid JSONL.
- Node A is `/dev/ttyUSB0`; Node B is `/dev/ttyUSB1` on the host.
- Node B targets hotspot `Aditya's A36`, currently on channel 1.
- Dual-node 10-second run read 243/244 frames with zero drops.
- Dual-node 30-second API run read 735/734 frames with zero drops.
- `/health` showed both nodes LIVE at about 29 fps and queue depth zero.
- Live dashboard no longer falls back to hardcoded mock RF records.
- Device API defaults to a five-minute active-device window.
- Stale registry and database devices are pruned after 15 minutes.
- Sensor nodes change to OFFLINE after five seconds without frames.
- Demo scan history was backed up, then cleared from the live database.
- Only the real `Aditya's A36` whitelist entry was retained.
- `ORBIT_DB_PATH` now isolates mock/test databases from live data.
- Hardcoded `KarmaNet` and demo BSSID substitutions were removed.
- Client rows now use unique labels such as `Client · XX:YY:ZZ`.
- Randomized client MACs have a visible privacy badge and explanation.
- AP identity now takes precedence over incidental client-like frames.
- Location UI no longer invents coordinates, distances, or dual RSSI.
- Per-node RSSI is tracked for ordinary AP and client observations.
- KNN location requires fresh readings from both nodes and calibration.
- Uncalibrated Location UI shows an honest signal-strength view.
- Dashboard production build and Python compilation pass.
- Classification, freshness, and calibrated KNN assertions pass.

### Decisions Made
- Keep randomized MACs separate (passive data cannot prove identity).
- Show only API data in live UI (prevents demo contamination).
- Require three calibration points (avoids fake location confidence).
- Never convert raw RSSI directly into claimed physical distance.
- Keep explicit `--mode mock` isolated for controlled testing only.
- Keep ESP tools under `/tmp/orbit-esp-tools` (root disk was full).
- Pass serial ports at runtime (avoids host-specific tracked config).
- Use `WIFI_STA` before promiscuous mode (initializes ESP32 radio).

### Patterns Discovered
- randomized clients: one phone may rotate through several MACs.
- client identity: a unique address is not a unique physical device.
- localization: one RSSI value cannot locate a transmitter honestly.
- dual-node location: readings need freshness, low skew, and calibration.
- process reload: running Python processes retain pre-fix modules.
- serial access: this Linux host grants `/dev/ttyUSB*` via `uucp`.
- worktree: many unrelated user edits exist; preserve them carefully.

### Next Steps
- Stop the existing backend with `Ctrl+C` before restarting it.
- Run hardware mode with both `/dev/ttyUSB0` and `/dev/ttyUSB1`.
- Run the Vite dashboard and confirm unique client labels visually.
- Fix both nodes at known physical positions before calibration.
- Record at least three known points with simultaneous A/B RSSI.
- Verify calibrated estimates with a second controlled walk-through.
- Run a measured long-duration dual-node stability test.
- Validate EAPOL correlation in a permitted isolated lab setup.
- Implement and validate actual BLE scanning firmware.

### Open Questions
- Will the hotspot remain on channel 1 after its next restart?
- What room dimensions and node positions will calibration use?
- Which controlled transmitter will be used for calibration samples?

### Resume Commands
```bash
cd "/run/media/ghost/TENSHI DRIVE/orbit/orbit/backend"
PYTHONPATH=/tmp/orbit-esp-tools/python \
/home/ghost/.local/share/aster-dev/venv/bin/python \
scripts/run_pipeline.py --mode hardware \
  --node-a-port /dev/ttyUSB0 --node-b-port /dev/ttyUSB1 \
  --api --duration 0
```

```bash
cd "/run/media/ghost/TENSHI DRIVE/orbit/orbit/dashboard"
npm run dev
```

### Reference Files
- `docs/ORBIT_Completion_Plan.md`: detailed plan and verification log.
- `backend/orbit.db.pre-live-cleanup-2026-11-28`: cleanup backup.
- `firmware/README.md`: firmware build, flash, and serial notes.
