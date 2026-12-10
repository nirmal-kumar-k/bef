# Copies the Azure VM's database backups to this PC, so a lost VM does not
# take its backups with it. Downloads dumps that are missing here OR whose
# size differs from the server's copy (repairs a copy that was cut off, e.g.
# by the PC shutting down mid-transfer). Each download lands in a .part file
# and is only renamed once its size matches, so an interrupted copy never
# looks complete. Never deletes a dump on either side.
#
# Run by hand:
#   powershell -ExecutionPolicy Bypass -File D:\BEF\scripts\pull-backups.ps1
#
# Scheduled daily by a Windows task (see docs/TODO-CHANGES.md for the
# Register-ScheduledTask command). Appends to pull-backups.log in -Dest.

param(
  [string]$KeyFile = 'D:\BEF\BEF_key.pem',
  [string]$Server  = 'azureuser@20.238.27.79',
  [string]$Remote  = '/home/azureuser/bef-backups',
  [string]$Dest    = 'D:\BEF-backups'
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Dest | Out-Null
$log = Join-Path $Dest 'pull-backups.log'
function Log($msg) { "[{0:yyyy-MM-dd HH:mm:ss}] $msg" -f (Get-Date) | Tee-Object -FilePath $log -Append }

$sshOpts = @('-i', $KeyFile, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20')

# "<bytes> <path>" for every dump on the server. A failed connection (e.g. a
# network blip - seen 2026-12-09, which cost two days of copies) is retried:
# up to 4 attempts, 5 minutes apart.
$remoteFiles = $null
for ($attempt = 1; $attempt -le 4; $attempt++) {
  $remoteFiles = & ssh @sshOpts $Server "stat -c '%s %n' $Remote/*.dump 2>/dev/null"
  if ($LASTEXITCODE -eq 0 -and $remoteFiles) { break }
  Log "could not reach $Server (attempt $attempt of 4, exit $LASTEXITCODE)"
  if ($attempt -lt 4) { Start-Sleep -Seconds 300 }
}
if (-not $remoteFiles) {
  Log "ERROR: could not list $Remote on $Server after 4 attempts"
  exit 1
}

$copied = 0; $repaired = 0
foreach ($line in $remoteFiles) {
  $size, $path = $line -split ' ', 2
  $size = [long]$size
  $name = Split-Path $path -Leaf
  $local = Join-Path $Dest $name
  $isRepair = $false
  if (Test-Path $local) {
    if ((Get-Item $local).Length -eq $size) { continue }
    $isRepair = $true   # present but wrong size: an earlier copy was cut off
  }
  $part = "$local.part"
  if (Test-Path $part) { Remove-Item $part }
  & scp @sshOpts "${Server}:$path" $part
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $part) -or (Get-Item $part).Length -ne $size) {
    Log "ERROR: failed to copy $name (expected $size bytes)"
    if (Test-Path $part) { Remove-Item $part }
    exit 1
  }
  Move-Item -Force $part $local
  if ($isRepair) { Log ("repaired {0} - local copy had the wrong size ({1:N0} KB)" -f $name, ($size / 1KB)); $repaired++ }
  else { Log ("copied {0} ({1:N0} KB)" -f $name, ($size / 1KB)); $copied++ }
}

$total = (Get-ChildItem $Dest -Filter '*.dump').Count
Log "done: $copied new, $repaired repaired, $total dump(s) on this PC"
