# ORBIT location calibration

This procedure measures a local reference area, not a full room or GPS location.
Node positions are measured by the operator, never inferred from RSSI.
The dashboard does not draw a radio coverage radius unless it has been surveyed.
Named access points appear in the live list. A 2D point still requires fresh
readings from both nodes and channel-specific calibration in the measured
reference area. Node spacing and reference depth must be measured before
distances in metres are displayed. A valid map estimate is held for 10 seconds
before the next position update and expires 20 seconds after the last valid
estimate; the selected device shows when that estimate was made.

The temporary two-laptop setup is not a calibrated layout. On the final setup,
measure the separation and orientation of both fixed sensors before collecting
points. Recheck the protected hotspot's current 2.4 GHz channel and flash Node B
with the updated focus-capable firmware for that home channel. Node A continues
hopping. Node B uses 115200 baud. Each target channel needs its own measured grid.

Start the backend with the existing hardware flags and these environment settings:

```bash
ORBIT_LOCATION_CALIBRATION_ENABLED=true \
ORBIT_LOCATION_TARGET_BSSID=YOUR_CALIBRATION_MAC \
python -m scripts.run_pipeline --mode hardware \
  --node-a-port /dev/ttyUSB0 --node-b-network-port 9001 \
  --node-b-home-channel 6 --api --port 8020 --duration 0
```

The target setting restricts map estimates to the phone used for calibration.
It does not change scanning or threat detection for other devices.

From backend, verify fresh readings from both sensors:

```bash
python -m scripts.calibrate_location \
  --address YOUR_CALIBRATION_MAC --channel 6 \
  --api-url http://127.0.0.1:8020 --check
```

Only after the operator marks a clear measured area on one side of the sensor
baseline, use coordinates scaled to that area: A is x=0, B is x=1, and y=1
is the measured depth perpendicular to the baseline. The following physical
positions are an example only if the final measured area is 2 m by 1 m.

| Point | Physical phone position | x | y |
| --- | --- | --- | --- |
| P1 | 0.5 m perpendicular from A, into the chosen area | 0 | 0.5 |
| P2 | 0.5 m perpendicular from B, into the same area | 1 | 0.5 |
| P3 | 1 m perpendicular from the midpoint between A and B | 0.5 | 1 |

At each point, keep the phone at a consistent height/orientation and collect:

```bash
python -m scripts.calibrate_location \
  --address YOUR_CALIBRATION_MAC --channel 6 \
  --api-url http://127.0.0.1:8020 \
  --x 0 --y 0.5 --label 'P1: measured 0.5m in front of Node A'
```

Use the appropriate measured coordinates and label for P2 and P3. Each collection
takes 20 seconds and requires at least five distinct, fresh readings per sensor.
The collector requests 15-second Node B focus windows over the authenticated
calibration API while it samples; the home channel is temporarily unattended.
Change `--channel` for a device on another channel and repeat the grid at that
channel. The API will not estimate a position from a grid measured on a different
channel or from readings where A and B heard different channels.
The collector uses the median, rejects insufficient measurements, and refuses to
overwrite an existing point. It writes only after successful collection, using the
existing calibration_grid helper/table. If the backend sets `ORBIT_DB_PATH`, set
the same value for the collector. Back up the database before calibration.

Then revisit each point without saving more data. Compare the displayed estimate
to the known position. Keep the map described as an estimate; reflections, body
position and transmit power affect it. Recalibrate if the sensors, antenna positions,
phone transmit settings or room layout change. No measured points have been recorded
as part of merely preparing this procedure.

The three initial points cover a triangle in front of the nodes, not positions
beside either node. KNN interpolation cannot place a phone outside that triangle.
Add measured near-node points before evaluating movement there; do not extrapolate
unseen signal strengths into metres. The map uses normalised reference positions,
not a fixed 2 m scale; measure the final layout before attaching physical distances.
The map rejects readings outside either
sensor's sampled RSSI range and requires both readings to be at most 5 seconds old.
Live per-node RSSI and reading ages remain visible even when no position is returned.
The view polls every second; Node A's channel sweep limits its observation rate.
