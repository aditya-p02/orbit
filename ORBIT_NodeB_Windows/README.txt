ORBIT Node B | Windows | ESP32-D0WD-V3

Extract the whole ZIP to a local folder. Connect only the Node B board.
Put both laptops on the same trusted Wi-Fi.

Start_NodeB.bat runs the forwarder. Enter Laptop A's Wi-Fi IPv4 address
and Node B's COM port. Leave the window open. TCP port 9001 must be
reachable on Laptop A. Forwarding alone requires only Windows PowerShell.

A channel command is a request. "Received Node B frame on channel 11"
is evidence of a capture on 11. Look for a later frame on 6 after the
10-second focus window. Other channels can be sampled between cycles.

If B stays on 6, close the forwarder and any serial monitor. To replace
the board firmware, run Update_NodeB.bat and select the Node B COM port.
This one-time build and upload needs Internet, free disk space, and
Python 3 with the Windows py launcher. The first build downloads the
toolchain. After a successful upload, run Start_NodeB.bat again.

On Laptop A select ORBIT_SECURE in Proximity. The two distance fields
use recent signal readings for the same BSSID. A frame for a different
access point on channel 11 does not give ORBIT_SECURE a distance.
