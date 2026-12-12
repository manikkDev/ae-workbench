# Measures CPU time, memory, handles and disk-write bytes of AE, its CEP helpers and the sampler over a window.
# writeBytes is the Windows 'write transfer' counter: it includes pipe writes (the sampler's stdout), not only disk.
# Output: one JSON object. CPU % is of the whole machine (all logical processors).
param([int]$Seconds = 300, [string]$Label = 'run')
$names = 'AfterFX','CEPHtmlEngine','AeSampler'
$report = 'AfterFX','CEP-AEWorkbench','CEP-other-extensions','AeSampler'
function Snap { $o = @{}; foreach ($p in Get-CimInstance Win32_Process | Where-Object { $names -contains ($_.Name -replace '\.exe$','') }) {
    $k = ($p.Name -replace '\.exe$','')
    if ($k -eq 'CEPHtmlEngine') { $k = $(if ($p.CommandLine -match 'com\.aew\.workbench') { 'CEP-AEWorkbench' } else { 'CEP-other-extensions' }) }
    if (-not $o[$k]) { $o[$k] = @{ cpu = 0.0; write = 0.0; priv = 0.0; ws = 0.0; handles = 0; count = 0 } }
    $o[$k].cpu += ($p.KernelModeTime + $p.UserModeTime) / 1e7; $o[$k].write += $p.WriteTransferCount; $o[$k].priv += $p.PrivatePageCount; $o[$k].ws += $p.WorkingSetSize; $o[$k].handles += $p.HandleCount; $o[$k].count++ } ; $o }
$n = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
$a = Snap; $sw = [Diagnostics.Stopwatch]::StartNew(); Start-Sleep -Seconds $Seconds; $b = Snap; $el = $sw.Elapsed.TotalSeconds
$r = [ordered]@{ label = $Label; seconds = [math]::Round($el,1); logicalProcessors = $n; procs = [ordered]@{} }
foreach ($k in $report) { if ($a[$k] -and $b[$k]) { $r.procs[$k] = [ordered]@{ count = $b[$k].count; cpuPctOfMachine = [math]::Round(100 * ($b[$k].cpu - $a[$k].cpu) / ($el * $n), 4); writeBytes = [long]($b[$k].write - $a[$k].write); privateMB = [math]::Round($b[$k].priv / 1MB, 1); privateDeltaMB = [math]::Round(($b[$k].priv - $a[$k].priv) / 1MB, 2); workingSetMB = [math]::Round($b[$k].ws / 1MB, 1); handles = $b[$k].handles; handlesDelta = $b[$k].handles - $a[$k].handles } } }
$r | ConvertTo-Json -Depth 5
