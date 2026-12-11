# ORBIT Firmware — Phase 1

Two build environments, one shared library:

```
firmware/
├── platformio.ini
├── lib/orbit_common/       # shared capture + serial-output logic
│   ├── orbit_sniffer.h
│   └── orbit_sniffer.cpp
└── src/
    ├── main_node_a.cpp      # channel-hopping node
    └── main_node_b.cpp      # fixed-channel node
```

## What this does

Each node captures selected 802.11 management frames (beacon, probe request/response, deauth, disassoc, auth) and EAPOL data frames. Management frames include bounded raw bytes for laptop-side parsing. EAPOL frames are identified by LLC/SNAP EtherType `0x888E`; only node, channel, RSSI, addresses, and a marker are emitted. EAPOL payload bytes are discarded on the ESP32 and never sent to the backend. Node A also performs a one-second passive BLE advertisement scan every ten seconds and emits `type: "ble"` JSON lines with `node`, `addr`, and `rssi`; Node B normally stays on the protected Wi-Fi channel. The host can send `FOCUS <channel> <milliseconds>` over USB serial to move Node B to channels 1–11 for 1–15 seconds; firmware automatically returns it to `ORBIT_HOME_CHANNEL`. `HOME` returns it immediately.

Transport is USB serial, not Wi-Fi — this is what avoids the single-radio conflict between sniffing and uploading.

## Setup

1. Install [PlatformIO](https://platformio.org/) (VS Code extension, or CLI via `pip install platformio`)
2. For Node B, set `ORBIT_HOME_CHANNEL` in the `node_b` `build_flags` in `platformio.ini` to the controlled network's 2.4 GHz channel (currently 6; verify the hotspot before flashing)
3. Connect Node A's board, then:
   ```bash
   pio run -e node_a -t upload --upload-port /dev/ttyUSB0
   ```
4. Connect Node B's board, then:
   ```bash
   pio run -e node_b -t upload --upload-port /dev/ttyUSB0
   ```

## Testing (Phase 1 exit criteria)

With a node connected, open its serial monitor:

```bash
pio device monitor -b 115200 --port /dev/ttyUSB0
```

Turn on a phone's Wi-Fi near the node. You should see JSON lines appear, e.g.:

```json
{"node":"A","rssi":-52,"ch":6,"subtype":8,"seq":1841,"a1":"ffffffffffff","a2":"aabbccddeeff","a3":"aabbccddeeff","len":142,"data":"gAA...=="}
```

**Node A live verification:** the BLE-enabled image built with the 3 MB `huge_app.csv` partition and flashed to the confirmed ESP32-D0WD-V3 on `/dev/ttyUSB0`. Live Wi-Fi frames covered channels 1–11, and BLE advertisements passed the backend parser and reached SQLite. A 30-minute hardware/API run accepted 21,615 frames and stored 617 BLE observations with zero queue drops and an empty shutdown queue. It counted three malformed serial lines, so the strict zero-malformed acceptance criterion is still open. Node B on a second laptop remains a separate gate.

## Known constraints, on purpose

- **2.4GHz only** — standard ESP32-WROOM-32U hardware limit, not a firmware bug
- **Node A can't see every channel at once** — it hops and pauses Wi-Fi capture during each BLE scan; Node B's fixed channel preserves coverage of the protected network
- **Adaptive focus temporarily interrupts home-channel coverage** — Node B follows a Node A suspicious-AP alert for ten seconds, then returns home; it is not simultaneous all-channel coverage or triangulation
- **Frames longer than 320 bytes are truncated** — covers a typical beacon with RSN/WPS/vendor IEs; if you find real captures getting cut off, raise `ORBIT_MAX_CAPTURE_LEN` in `orbit_sniffer.h` (costs more RAM per queued frame)
- **Dropped frames under heavy load are expected**, not a bug — the queue send is non-blocking by design so a flood can't stall the Wi-Fi driver

## A note on verification

The BLE-enabled Node A environment compiled with PlatformIO, Espressif 32 platform 8.0.0, and Arduino-ESP32 3.3.12, then flashed to the confirmed ESP32-D0WD-V3 at `/dev/ttyUSB0`. The 3 MB app partition is required because the combined Wi-Fi/BLE image is about 1.60 MB. Live samples contained valid Wi-Fi and BLE JSON Lines accepted by the backend. Node B remains on the original fixed-channel firmware until its board is connected again.
