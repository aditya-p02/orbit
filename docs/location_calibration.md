# A36 location calibration

This procedure measures a local reference area, not a full room or GPS location.
Node positions are measured by the operator, never inferred from RSSI.

Current measured baseline: Node A and Node B are 2 metres apart. Keep them fixed.
The A36 ORBIT_SECURE hotspot was most recently observed on channel 6. Node A retains hopping;
Node B was flashed and verified on channel 6 for this calibration session. Recheck
the hotspot after any restart; its channel can change automatically.
Node B uploads use 115200 baud after faster flash-read transfers proved unreliable.

Start the backend with the existing hardware flags and these environment settings:

```bash
ORBIT_CLIENT_GROUPING_ENABLED=true \
ORBIT_LOCATION_CALIBRATION_ENABLED=true \
ORBIT_LOCATION_TARGET_BSSID=C2:7A:D6:3F:15:C3 \
python -m scripts.run_pipeline --mode hardware \
  --node-a-port /dev/ttyUSB1 --node-b-port /dev/ttyUSB2 --api --duration 0
```

The target setting restricts map estimates to the phone used for calibration.
It does not change scanning or threat detection for other devices.

From backend, verify fresh readings from both sensors:

```bash
python -m scripts.calibrate_location --address C2:7A:D6:3F:15:C3 --check
```

Only after the operator confirms that a 1-metre-deep area is clear on one side of
the sensor baseline, mark these positions. A is x=0, B is x=1; y=1 is 1 metre
perpendicular to their baseline, on that same chosen side. These coordinates are
fractions of the measured 2 m by 1 m local area.

| Point | Physical phone position | x | y |
| --- | --- | --- | --- |
| P1 | 0.5 m perpendicular from A, into the chosen area | 0 | 0.5 |
| P2 | 0.5 m perpendicular from B, into the same area | 1 | 0.5 |
| P3 | 1 m perpendicular from the midpoint between A and B | 0.5 | 1 |

At each point, keep the phone at a consistent height/orientation and collect:

```bash
python -m scripts.calibrate_location --address C2:7A:D6:3F:15:C3 \
  --x 0 --y 0.5 --label 'P1: 0.5m in front of Node A; baseline 2m'
```

Use the appropriate measured coordinates and label for P2 and P3. Each collection
takes 20 seconds and requires at least five distinct, fresh readings per sensor.
The collector uses the median, rejects insufficient measurements, and refuses to
overwrite an existing point. It writes only after successful collection, using the
existing calibration_grid helper/table. Back up the database before calibration.

Then revisit each point without saving more data. Compare the displayed estimate
to the known position. Keep the map described as an estimate; reflections, body
position and transmit power affect it. Recalibrate if the sensors, antenna positions,
phone transmit settings or room layout change. No measured points have been recorded
as part of merely preparing this procedure.

The three initial points cover a triangle in front of the nodes, not positions
beside either node. KNN interpolation cannot place a phone outside that triangle.
Add measured near-node points before evaluating movement there; do not extrapolate
unseen signal strengths into metres. The map rejects readings outside either
sensor's sampled RSSI range and requires both readings to be at most 5 seconds old.
Live per-node RSSI and reading ages remain visible even when no position is returned.
The view polls every second; Node A's channel sweep limits its observation rate.
