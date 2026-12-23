$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\Admin\petzone'
Set-Location $repo

git add -A
$changes = git status --porcelain
if (-not $changes) {
  Write-Output 'No local changes to push.'
} else {
  $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
  git commit -m "Sync PetZone ERP ($stamp)"
}

git push -u origin HEAD:master
Write-Output 'PetZone ERP synced to GitHub.'
