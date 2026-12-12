@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (echo Install Python 3 with the Windows py launcher first. & pause & exit /b 1)
py -3 -m pip install -r requirements.txt
if errorlevel 1 (pause & exit /b 1)
set /p ORBIT_CLOUD_PORT=Node B COM port (example COM6): 
set /p ORBIT_CLOUD_URL=Render WebSocket URL (wss://your-service.onrender.com): 
py -3 sensor_forwarder.py --node B --port "%ORBIT_CLOUD_PORT%" --url "%ORBIT_CLOUD_URL%"
pause
