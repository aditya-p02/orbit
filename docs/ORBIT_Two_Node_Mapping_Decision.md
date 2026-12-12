# Two-node mapping decision — updated 12 December 2026

## Hardware evidence

Node A was queried directly over /dev/ttyUSB1 with Espressif esptool chip-id.
It reported ESP32-D0WD-V3, revision 3.1, dual core, 240 MHz, 40 MHz crystal.
No flash was written. Capture was stopped for the query and restored afterward.
CP2102 is the USB bridge, not the ESP chip model.

Node B was identified on COM6 by the user on 12 December 2026. The supplied
esptool output reports ESP32-D0WD-V3, revision 3.1, dual core, 240 MHz and a
40 MHz crystal. Both nodes therefore have the same confirmed chip model.
Its existing network bridge accepts HOME and FOCUS commands but does not
expose hardware identity requests.

To identify Node B on its Windows laptop, stop the forwarder to release COM6,
then run the following if Python is installed (substitute its actual COM port):

```powershell
py -m pip install esptool
py -m esptool --port COM6 --baud 115200 chip-id
```

Restart the existing Node B forwarder afterward. This reads identification;
it does not erase or flash firmware.

## Recommended approach using the existing two boards

1. Keep both sensors fixed. Measure their separation once for any metre labels.
   Without that measurement, show a relative signal view with no metre scale.
2. Keep broad channel discovery. For a selected/suspicious AP, use the existing
   bounded Node B focus command to hear that AP's channel with Node A.
3. Compare fresh, same-channel RSSI samples collected over a short window.
   Display stronger-at-A / stronger-at-B / similar readings as signal evidence,
   not as proof of a direction or a physical coordinate.
4. For estimated physical zones, collect fingerprints at measured reference
   points using the existing calibration collector. Validate at separate spots.
   The current calibration is device/channel specific; do not silently apply
   one phone's grid to all unrelated transmitters with different power levels.
5. Use the existing KNN estimator only inside its validated reference area.
   Keep devices without a valid estimate in the observed list.
6. Keep the existing 10-second position hold and 20-second expiry, with estimate
   age visible. Holding a point does not create a missing position estimate.
7. Do not draw a measured coverage boundary from received signal strength alone.
   A coverage survey requires observations at known locations and conditions.

Two distances can also yield two mirrored positions around a sensor baseline;
RSSI introduces additional uncertainty. Two passive receivers therefore do not
provide a unique exact location for every surrounding device.

## Why not software packet timing or CSI as the immediate solution?

The original ESP32 does not support FTM. Ordinary packet round-trip timing
includes processing and channel-access delays, which overwhelm indoor radio
travel times. Adding a stopwatch around a send/receive operation is inadequate.

ESP32 supports CSI. Espressif provides CSI acquisition/sensing examples, but CSI
is not a ready-made absolute distance API. Replacing the current pipeline with
CSI would require suitable traffic, processing, calibration and independent
validation. It is a research option, not a verified shortcut for this demo.

## Sources

- ESP32 hardware capabilities (FTM unsupported):
  https://docs.espressif.com/projects/esp-idf/en/v5.0.6/esp32/api-reference/system/soc_caps.html
- Espressif FTM example and supported targets:
  https://github.com/espressif/esp-idf/blob/master/examples/wifi/ftm/README.md
- Espressif CSI project:
  https://github.com/espressif/esp-csi
- Project implementation: backend/orbit/detection/heatmap.py,
  backend/scripts/calibrate_location.py, docs/location_calibration.md.
