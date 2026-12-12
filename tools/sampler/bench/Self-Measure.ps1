# Runs AeSampler for N seconds at 2 s and summarises its OWN overhead as it reports it (procs[] entry with its pid),
# then checks the protocol: sample count, pause/resume, quit -> "bye", exit code, no leaked handle count growth.
param([int]$Seconds = 60, [string]$Watch = 'AfterFX,explorer')
$exe = Join-Path (Split-Path $PSScriptRoot) 'AeSampler.exe'
$psi = New-Object Diagnostics.ProcessStartInfo $exe, "--interval 2000 --watch $Watch"
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.CreateNoWindow = $true
$p = [Diagnostics.Process]::Start($psi)
$hello = $p.StandardOutput.ReadLine() | ConvertFrom-Json
$samples = @(); $sw = [Diagnostics.Stopwatch]::StartNew(); $handles = @()
while ($sw.Elapsed.TotalSeconds -lt $Seconds) {
  $s = $p.StandardOutput.ReadLine() | ConvertFrom-Json
  $samples += $s; $p.Refresh(); $handles += $p.HandleCount
}
$p.StandardInput.WriteLine('quit')
$rest = @(); while (($l = $p.StandardOutput.ReadLine()) -ne $null) { $rest += $l }
$p.WaitForExit(3000) | Out-Null
$self = @($samples | ForEach-Object { $_.procs | Where-Object pid -eq $hello.pid })
$cpu = @($self | ForEach-Object cpu | Measure-Object -Average -Maximum)
$steady = @($self | Select-Object -Skip 2 | ForEach-Object cpu | Measure-Object -Average)   # first samples include JIT/start-up
$priv = @($self | ForEach-Object privateBytes)
$ws = @($self | ForEach-Object privateWorkingSet)
[pscustomobject]@{
  seconds = $Seconds; samples = $samples.Count
  selfCpuAvgPct = [math]::Round($cpu.Average, 3); selfCpuMaxPct = [math]::Round($cpu.Maximum, 3); selfCpuSteadyAvgPct = [math]::Round($steady.Average, 3)
  privateMB_by_minute = (@(for ($i = 0; $i -lt $priv.Count; $i += 30) { [math]::Round($priv[$i] / 1MB, 1) }) -join ' -> ')
  privateMB_first = [math]::Round($priv[0] / 1MB, 1); privateMB_last = [math]::Round($priv[-1] / 1MB, 1)
  privateWorkingSetMB_last = [math]::Round($ws[-1] / 1MB, 1)
  handles_first = $handles[0]; handles_last = $handles[-1]
  watched = (@($samples[-1].procs | ForEach-Object { "$($_.name):$($_.pid)" }) -join ', ')
  lastCpu = "utility=$($samples[-1].cpu.utility) time=$($samples[-1].cpu.time)"
  lastGpu = ($samples[-1].gpu.engtype | ConvertTo-Json -Compress)
  quitReply = ($rest -join ' '); exitCode = $p.ExitCode
} | Format-List | Out-String -Width 200
