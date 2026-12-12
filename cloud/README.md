# ORBIT on Render

The native Python service runs one pipeline and serves the dashboard on the same HTTPS origin. The Render Blueprint uses a free web service. Its SQLite database is temporary and is lost on restart, redeploy, or spin-down. Keep a single instance because the live detector state and sensor connections are held in that process. Configure ORBIT_USERNAME and a unique strong ORBIT_PASSWORD when creating the Blueprint. Render generates ORBIT_SECRET and separate ORBIT_SENSOR_TOKEN_A and ORBIT_SENSOR_TOKEN_B. Treat all three as secrets. Set ORBIT_NODE_B_HOME_CHANNEL to the channel compiled into Node B firmware.

On each laptop install Python 3, then install dependencies using `python -m pip install -r requirements.txt` from this folder. Connect the ESP by USB and stop any other program using its serial port. Run the following with the actual serial port and Render hostname. Windows can use `py -3` in place of `python`.

```
python sensor_forwarder.py --node A --port /dev/ttyUSB0 --url wss://YOUR-SERVICE.onrender.com
python sensor_forwarder.py --node B --port COM6 --url wss://YOUR-SERVICE.onrender.com
```

Enter the corresponding sensor token when prompted. The forwarders reconnect after serial or network failures. The Node B firmware must support FOCUS and automatic HOME. A logged command proves delivery to the serial port, and a later frame on the requested channel is needed to confirm the radio switched. The dashboard uses the same HTTPS origin. Current calibration and physical testing requirements still apply.
