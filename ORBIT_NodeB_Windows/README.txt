ORBIT NODE B - WINDOWS LAPTOP

1. Connect the Node B ESP32 to this Windows laptop by USB.
   Flash the updated node_b firmware first; earlier firmware cannot follow
   the temporary channel-focus command.
2. Connect both laptops to the same private Wi-Fi/hotspot.
3. On Laptop A, start ORBIT from its backend folder:
   python -m scripts.run_pipeline --mode hardware --node-a-port /dev/ttyUSB0 --node-b-network-port 9001 --node-b-home-channel 6 --api --duration 0
   Change 11 if the protected hotspot's channel changes before flashing Node B.
4. On this Windows laptop, double-click Start_NodeB.bat.
5. Enter Laptop A's local IPv4 address and Node B's COM port (see Device Manager > Ports).
   The launcher should print "Connected" and increasing "Frames forwarded" counts.

No Python, WSL, or installation is needed on the Windows laptop. Keep the
forwarder window open. It retries after USB or network disconnections and
discards old serial frames when the network reconnects. It also forwards
short focus commands from Laptop A to the ESP32 over the same USB cable.

Laptop A's firewall must allow incoming TCP 9001 from this laptop. Keep this
raw-frame connection on a trusted local network; it is not encrypted.
