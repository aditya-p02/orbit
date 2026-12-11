$ErrorActionPreference = 'Stop'

$hostIp = (Read-Host 'Laptop A local IPv4 address').Trim()
$comPort = (Read-Host 'Node B COM port from Device Manager (for example COM3)').Trim().ToUpperInvariant()
if (-not $hostIp -or $comPort -notmatch '^COM[0-9]+$') {
    Write-Host 'Enter Laptop A IPv4 address and a COM port such as COM3.'
    exit 1
}

$destinationPort = 9001
$focusUntil = [DateTime]::MinValue
$forwarded = 0
$lastStatus = Get-Date
Write-Host "Forwarding Node B on $comPort to ${hostIp}:$destinationPort. Press Ctrl+C to stop."

while ($true) {
    $serial = $null
    $client = $null
    $writer = $null
    try {
        $serial = [System.IO.Ports.SerialPort]::new($comPort, 115200)
        $serial.ReadTimeout = 1000
        $serial.Open()
        Write-Host "Opened $comPort"

        while ($true) {
            try {
                $client = [System.Net.Sockets.TcpClient]::new($hostIp, $destinationPort)
                $writer = [System.IO.StreamWriter]::new($client.GetStream(), [System.Text.UTF8Encoding]::new($false), 4096)
                $writer.AutoFlush = $true
                $stream = $client.GetStream()
                $commandBuffer = ''
                Write-Host "Connected to ${hostIp}:$destinationPort"
                break
            } catch {
                if ($writer) { $writer.Dispose(); $writer = $null }
                if ($client) { $client.Dispose(); $client = $null }
                Write-Host "Cannot connect to Laptop A: $($_.Exception.Message). Retrying in 3 seconds."
                Start-Sleep -Seconds 3
            }
        }

        $serial.DiscardInBuffer() # stale frames would look like a live flood after reconnect
        $lastChannel = 0
        $discardFirst = $true
        while ($true) {
            while ($stream.DataAvailable) {
                $byte = $stream.ReadByte()
                if ($byte -eq 10) {
                    $command = $commandBuffer.TrimEnd("`r")
                    if ($command -eq 'HOME' -or $command -match '^FOCUS ([1-9]|10|11) ([1-9][0-9]{0,4})$') {
                        $serial.WriteLine($command)
                        if ($command -eq 'HOME') { $focusUntil = [DateTime]::MinValue }
                        else { $focusUntil = (Get-Date).AddMilliseconds([int]$Matches[2]) }
                        Write-Host "Node B channel command: $command"
                    }
                    $commandBuffer = ''
                } elseif ($commandBuffer.Length -lt 32 -and $byte -ge 32 -and $byte -le 126) {
                    $commandBuffer += [char]$byte
                } else {
                    $commandBuffer = ''
                }
            }
            if ((Get-Date) -ge $focusUntil -and $focusUntil -ne [DateTime]::MinValue) {
                $serial.WriteLine('HOME')
                $focusUntil = [DateTime]::MinValue
                Write-Host 'Focus window ended; sent HOME to Node B.'
            }
            try {
                $line = $serial.ReadLine().Trim()
            } catch [System.TimeoutException] {
                continue
            }
            if (-not $line) { continue }
            if ($discardFirst) {
                $discardFirst = $false # opening mid-record can leave one partial line
                continue
            }
            $writer.WriteLine($line)
            if ($line -match '^\{"node":"B","rssi":-?\d+,"ch":(\d+),') {
                $channel = [int]$Matches[1]
                if ($channel -ne $lastChannel) {
                    Write-Host "Received Node B frame on channel $channel"
                    $lastChannel = $channel
                }
            }
            $forwarded++
            if (((Get-Date) - $lastStatus).TotalSeconds -ge 10) {
                Write-Host "Frames forwarded: $forwarded"
                $lastStatus = Get-Date
            }
        }
    } catch {
        Write-Host "Connection lost: $($_.Exception.Message). Retrying in 3 seconds."
    } finally {
        if ($writer) { $writer.Dispose() }
        if ($client) { $client.Dispose() }
        if ($serial) { $serial.Dispose() }
    }
    Start-Sleep -Seconds 3
}
