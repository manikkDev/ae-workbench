# Starts After Effects 2020 if it is not running and waits until scripts are accepted.
$ae = 'C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\AfterFX.exe'
if (-not (Get-Process AfterFX -ErrorAction SilentlyContinue)) { Start-Process $ae }
$sw = [Diagnostics.Stopwatch]::StartNew()
while ($sw.Elapsed.TotalSeconds -lt 150) { $p = Get-Process AfterFX -ErrorAction SilentlyContinue; if ($p -and $p.MainWindowTitle -like 'Adobe After Effects*') { break }; Start-Sleep 2 }
"window after $([int]$sw.Elapsed.TotalSeconds)s: $((Get-Process AfterFX).MainWindowTitle)"
