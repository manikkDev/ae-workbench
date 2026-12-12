# Runs each sampler candidate alone for 5 s warm-up + 60 s, 2 s interval, and measures ITS OWN process:
# CPU% (normalised to all logical CPUs, like Task Manager) and private bytes. stdin is kept open (AeSampler exits on EOF).
param([int]$Seconds = 60, [int]$WarmupSeconds = 5, [string[]]$Only)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$exe = Join-Path (Split-Path $here) 'AeSampler.exe'
$cands = [ordered]@{
  'AeSampler (C#/.NET Fx 4.8, PDH)' = @($exe, '--interval 2000')
  'PowerShell 5.1 Get-Counter -Continuous' = @("$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File `"$here\cand_getcounter.ps1`"")
  'Python 3.13 ctypes PDH' = @((Get-Command python).Source, "-I `"$here\cand_pdh.py`"")
  'Node 22 os-only (not equivalent)' = @((Get-Command node).Source, "`"$here\cand_node_os.js`"")
}
$n = [Environment]::ProcessorCount
$rows = foreach ($name in $cands.Keys) {
  if ($Only -and -not ($Only | Where-Object { $name -like "*$_*" })) { continue }
  $psi = New-Object Diagnostics.ProcessStartInfo $cands[$name][0], $cands[$name][1]
  $psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.CreateNoWindow = $true
  $p = [Diagnostics.Process]::Start($psi)
  $lines = 0
  $job = Register-ObjectEvent -InputObject $p -EventName OutputDataReceived -Action { if ($EventArgs.Data) { $global:aeLines++ } }
  $global:aeLines = 0
  $p.BeginOutputReadLine()
  Start-Sleep -Seconds $WarmupSeconds
  $p.Refresh(); $cpu0 = $p.TotalProcessorTime; $t0 = [Diagnostics.Stopwatch]::StartNew()
  $peakPriv = 0; $privs = @()
  while ($t0.Elapsed.TotalSeconds -lt $Seconds) {
    Start-Sleep -Seconds 2; $p.Refresh()
    $privs += $p.PrivateMemorySize64; $peakPriv = [math]::Max($peakPriv, $p.PrivateMemorySize64)
  }
  $p.Refresh(); $cpu1 = $p.TotalProcessorTime; $wall = $t0.Elapsed.TotalMilliseconds
  $startupCpu = $cpu0.TotalMilliseconds
  $p.StandardInput.WriteLine('quit'); $p.StandardInput.Close()
  if (-not $p.WaitForExit(3000)) { $p.Kill() }
  Unregister-Event -SourceIdentifier $job.Name
  [pscustomobject]@{
    candidate = $name
    'cpu%_avg' = [math]::Round(($cpu1 - $cpu0).TotalMilliseconds / $wall / $n * 100, 3)
    'cpu_ms_per_sample' = [math]::Round(($cpu1 - $cpu0).TotalMilliseconds / ($Seconds / 2), 1)
    'startup_cpu_ms' = [math]::Round($startupCpu, 0)
    'private_MB_end' = [math]::Round($privs[-1] / 1MB, 1)
    'private_MB_peak' = [math]::Round($peakPriv / 1MB, 1)
    'private_MB_first' = [math]::Round($privs[0] / 1MB, 1)
    lines = $global:aeLines
  }
}
$rows | Format-Table -AutoSize | Out-String -Width 200
$rows | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $here 'last-results.json')
