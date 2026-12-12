$ErrorActionPreference = 'Stop'
Write-Host 'Close the forwarder first. This replaces the firmware on the selected Node B ESP32.'
$port = (Read-Host 'Node B COM port (for example COM6)').Trim().ToUpperInvariant()
if ($port -notmatch '^COM[0-9]+$' -or $port -notin [System.IO.Ports.SerialPort]::GetPortNames()) {
    throw "No connected serial port named $port."
}
$python = Join-Path $env:LOCALAPPDATA 'ORBIT\pio\Scripts\python.exe'
if (-not (Test-Path $python)) {
    if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw 'Install Python 3 with its Windows py launcher, then run this update again.' }
    py -3 -m venv (Join-Path $env:LOCALAPPDATA 'ORBIT\pio')
    if ($LASTEXITCODE -ne 0) { throw 'Could not create Python environment.' }
}
& $python -m pip install -r (Join-Path $PSScriptRoot 'firmware\requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'PlatformIO installation failed.' }
& $python -m platformio run -d (Join-Path $PSScriptRoot 'firmware') -e node_b -t upload --upload-port $port
if ($LASTEXITCODE -ne 0) { throw 'Node B update failed. Check the upload log above.' }
Write-Host 'Firmware uploaded. Start Start_NodeB.bat.'
