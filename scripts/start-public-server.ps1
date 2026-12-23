$ErrorActionPreference = 'Stop'
$serverDir = 'C:\Users\Admin\petzone\apps\server'
$cloudflared = 'C:\Users\Admin\Documents\Softwares\cloudflared.exe'
$urlFile = 'C:\Users\Admin\Documents\Softwares\PetZone Server URL.txt'
$logDir = 'C:\Users\Admin\AppData\Local\Temp\opencode'
$apiOut = Join-Path $logDir 'petzone-api.out'
$apiErr = Join-Path $logDir 'petzone-api.err'
$tunnelErr = Join-Path $logDir 'pz-current-tunnel.err'

New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Start the API if nothing is listening on 4000.
$listening = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
  Start-Process -FilePath node -ArgumentList 'dist/main.js' -WorkingDirectory $serverDir -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr -WindowStyle Hidden | Out-Null
  Start-Sleep -Seconds 4
}

# Start a public HTTPS tunnel if one is not already running.
$tunnel = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'cloudflared\.exe.*tunnel' }
if (-not $tunnel) {
  Remove-Item -LiteralPath $tunnelErr -ErrorAction SilentlyContinue
  Start-Process -FilePath $cloudflared -ArgumentList 'tunnel','--protocol','http2','--url','http://127.0.0.1:4000' -RedirectStandardError $tunnelErr -WindowStyle Hidden | Out-Null
}

# Wait for the tunnel URL and save it where the user can find it.
# Cloudflare quick-tunnel DNS publication can be delayed by several minutes;
# keep the same tunnel running while waiting (restarting resets the wait).
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  $line = Select-String -Path $tunnelErr -Pattern 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue | Select-Object -Last 1
  if ($line) {
    $url = [regex]::Match($line.Line, 'https://[a-zA-Z0-9-]+\.trycloudflare\.com').Value
    $hostName = ($url -replace '^https://', '')
    # Check DNS-over-HTTPS first so local NXDOMAIN caches do not mislead us.
    for ($j = 0; $j -lt 90; $j++) {
      $published = $false
      try {
        $dns = Invoke-RestMethod -Uri "https://dns.google/resolve?name=$hostName&type=A" -TimeoutSec 15 -ErrorAction Stop
        $published = ($dns.Status -eq 0 -and $dns.Answer.Count -gt 0)
      } catch {}
      if ($published) {
        try {
          $health = Invoke-WebRequest -UseBasicParsing "$url/api/health" -Headers @{ 'User-Agent' = 'okhttp/4.12.0' } -TimeoutSec 20 -ErrorAction Stop
          if ($health.StatusCode -eq 200) {
            Set-Content -Path $urlFile -Value "PetZone public API:`n$url/api`n`nUpdated: $(Get-Date -Format o)"
            Write-Output $url
            exit 0
          }
        } catch {}
      }
      Start-Sleep -Seconds 10
    }
    Write-Error "Tunnel $url did not become reachable in time. Keep cloudflared running and rerun start:public in a few minutes."
  }
}
Write-Error 'Tunnel URL was not found in time.'
