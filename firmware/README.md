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

Each node captures selected 802.11 management frames (beacon, probe request/response, deauth, disassoc, auth) and EAPOL data frames. Management frames include bounded raw bytes for laptop-side parsing. EAPOL frames are identified by LLC/SNAP EtherType `0x888E`; only node, channel, RSSI, addresses, and a marker are emitted. EAPOL payload bytes are discarded on the ESP32 and never sent to the backend.

Transport is USB serial, not Wi-Fi — this is what avoids the single-radio conflict between sniffing and uploading.

## Setup

1. Install [PlatformIO](https://platformio.org/) (VS Code extension, or CLI via `pip install platformio`)
2. For Node B, set `ORBIT_HOME_CHANNEL` in the `node_b` `build_flags` in `platformio.ini` to the controlled network's 2.4 GHz channel (currently channel 1 for the test hotspot)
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

**Hardware verification is pending:** build and capture a valid JSONL sample from each node, then run the stability period before claiming completion.

## Known constraints, on purpose

- **2.4GHz only** — standard ESP32-WROOM-32U hardware limit, not a firmware bug
- **Node A can't see every channel at once** — it hops; Node B's fixed channel is the mitigation for whatever Node A is missing at any given moment
- **Frames longer than 320 bytes are truncated** — covers a typical beacon with RSN/WPS/vendor IEs; if you find real captures getting cut off, raise `ORBIT_MAX_CAPTURE_LEN` in `orbit_sniffer.h` (costs more RAM per queued frame)
- **Dropped frames under heavy load are expected**, not a bug — the queue send is non-blocking by design so a flood can't stall the Wi-Fi driver

## A note on verification

The Node A environment compiled successfully with PlatformIO, Espressif 32 platform 8.0.0, and Arduino-ESP32 3.3.12. One ESP32-D0WD-V3 was flashed on `/dev/ttyUSB0`; a live sample produced valid JSONL that the backend ingestion validator and parser accepted. Build artifacts and the PlatformIO core are kept outside the repository under `/tmp/orbit-esp-tools`.
