# ORBIT two-laptop, two-ESP32 setup

This uses the existing two boards. Laptop A runs the backend, database, API, dashboard, and Node A serial reader. Laptop B runs only the small Node B serial-to-TCP forwarder. Both laptops join the same team-controlled hotspot or local network. The ESP32s do not need network credentials: each sends JSON Lines over its USB cable. After a Node A alert for an AP on another channel, the updated forwarder carries a focus command back to Node B; Node B watches that channel for ten seconds and then returns to its protected channel.

## Before the demonstration

1. Flash Node A with the `node_a` environment and Node B with the updated `node_b` firmware. In `firmware/platformio.ini`, set `ORBIT_HOME_CHANNEL` to the protected test hotspot's actual 2.4 GHz channel before building Node B. Pass the same value to Laptop A as `--node-b-home-channel`. Node B returns to that channel after each short focus window.
2. On a Windows Laptop B, extract `ORBIT_NodeB_Windows.zip` and double-click `Start_NodeB.bat`; it uses built-in Windows PowerShell and needs no WSL or Python. Enter Node B's actual COM port and Laptop A's current LAN IPv4 address. On another OS, copy `backend/scripts/node_b_forwarder.py` and install Python 3 with `pyserial==3.5`. Neither forwarder stores or analyzes frames.
3. On Laptop A, install the backend requirements and dashboard dependencies as described in the main README. Keep the existing authenticated API and database on Laptop A only.
4. Connect both laptops to the same private hotspot/LAN. Find Laptop A's LAN IPv4 address (`ip -4 addr` on Linux or `ipconfig` on Windows). Confirm the network permits client-to-client TCP connections; some hotspots enable client isolation. On Laptop A, allow inbound TCP port **9001** on the Wi-Fi interface (`sudo ufw allow in on wlo1 to any port 9001 proto tcp`, substituting the actual interface name). This follows Node B's changing IP without opening the port on other interfaces. Use a team-controlled hotspot: the raw-frame receiver has no client authentication.

## Start order

**Laptop A:** plug Node A into USB, identify its actual serial port, then from `backend/` run:

```bash
python -m scripts.run_pipeline --mode hardware --node-a-port /dev/ttyUSB0 --node-b-network-port 9001 --node-b-home-channel 6 --api --duration 0
```

Omit `--node-b-port`: that makes the existing `NetworkFrameSource` listen for the forwarder on TCP 9001. On Windows, replace `/dev/ttyUSB0` with the detected `COM` port. Start the dashboard from `dashboard/` with `npm run dev`; open it on Laptop A at `http://localhost:5173`. If the backend uses a nondefault API port such as 8020, start the dashboard with `ORBIT_API_TARGET=http://127.0.0.1:8020 npm run dev`.

**Windows Laptop B:** plug Node B into USB, confirm its CP210x adapter has a working COM port, then double-click `Start_NodeB.bat` from the extracted ZIP. Enter the actual COM port and Laptop A's current LAN IPv4 address. The forwarder prints `Connected` and a growing frame count.

**Python alternative:** from `backend/` run:

```bash
python scripts/node_b_forwarder.py --port /dev/ttyUSB0 --host <LAPTOP_A_LAN_IP> --dest-port 9001
```

Both forwarders use 115200 baud, read complete serial lines, and reconnect after network or serial interruption. They discard serial data buffered while disconnected so old frames do not look like a live flood. Laptop A timestamps received lines, validates the JSON envelope and expected node ID `B`, and sends them through the same ingestion queue as Node A. Laptop B's local clock does not need to match Laptop A's clock for ingestion timestamps; network buffering still makes exact cross-node timing uncertain.

The focus command travels on the existing TCP connection and USB serial cable; the ESP32s still need no Wi-Fi connection. Laptop A sends it only for a suspicious AP observed by Node A outside Node B's home channel, with a 30-second cooldown. The command lasts ten seconds and Node B returns home even if Laptop A disconnects. This improves the chance of paired readings; it does not locate a device without measured calibration points. During focus, the protected home channel has a ten-second coverage gap.

## Verification with boards connected

1. Check the forwarder prints `Connected to <Laptop A IP>:9001` and increments `Frames forwarded` every ten seconds.
2. Check Laptop A logs a Node B connection and `/health` reports both A and B `LIVE` while frames arrive. The dashboard Nodes page must show both nodes. If only A is live, confirm Laptop A's IP, firewall, port 9001, hotspot client isolation, and Node B serial port.
3. Disconnect the Node B USB cable. Confirm B becomes `OFFLINE` while A remains `LIVE`. Reconnect it and confirm the forwarder reconnects and B returns to `LIVE` without restarting Laptop A.
4. Run a controlled baseline with no attacks. Save frame counts, malformed lines, queue drops, and node health. Then run permitted test scenarios and retain sanitized evidence.
5. Keep a same-laptop fallback: connect both boards to Laptop A and pass `--node-a-port` and `--node-b-port`; stop the Laptop B forwarder first. This uses the same backend with no code change.

The receiver path passed a local TCP integration test. A temporary Windows Laptop B connected to Laptop A over Wi-Fi on 11 December 2026 after its CP2102 VCP driver and a source-IP-specific firewall rule were fixed. Both nodes were `LIVE` and Node B delivered thousands of frames, but that laptop is not the final Laptop B. A longer final-laptop stability run, physical USB reconnect, and controlled EAPOL scenario remain unverified.
