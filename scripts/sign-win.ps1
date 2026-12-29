param([ValidateSet('all', 'unpacked', 'installer')] [string] $Target = 'all')

$ErrorActionPreference = 'Stop'
$pfx = $env:CSC_LINK
$password = $env:CSC_KEY_PASSWORD
if (-not $pfx -or -not $password) {
  Write-Error 'Set CSC_LINK (path to .pfx) and CSC_KEY_PASSWORD before signing.'
}
if (-not (Test-Path $pfx)) { Write-Error "Certificate not found: $pfx" }

$signtool = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $signtool) {
  $signtool = Get-ChildItem "$env:LOCALAPPDATA\electron-builder\Cache\winCodeSign\*\windows-10\x64\signtool.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $signtool) { Write-Error 'signtool.exe not found (install Windows SDK or let electron-builder cache winCodeSign).' }

$release = 'C:\Users\Admin\petzone\apps\desktop\release'
$targets = @()
if ($Target -eq 'all' -or $Target -eq 'unpacked') {
  $targets += Join-Path $release 'win-unpacked\PetZone ERP.exe'
}
if ($Target -eq 'all' -or $Target -eq 'installer') {
  $targets += Join-Path $release 'PetZone ERP Setup 1.0.0.exe'
}

foreach ($file in $targets) {
  if (-not (Test-Path $file)) { continue }
  & $signtool sign /f $pfx /p $password /fd sha256 /tr 'http://timestamp.digicert.com' /td sha256 $file
  if ($LASTEXITCODE -ne 0) { Write-Error "Signing failed for $file" }
  $sig = Get-AuthenticodeSignature $file
  if ($sig.Status -ne 'Valid') { Write-Error "Invalid signature for $file : $($sig.StatusMessage)" }
  Write-Output "Signed: $file - $($sig.Status) ($($sig.SignerCertificate.Subject))"
}
