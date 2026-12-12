# One-command verification for this PC. Checks prerequisites and the install, runs the offline tests, and (if After
# Effects is open with NO project of yours loaded) the live smoke tests in a disposable project. Writes a short report.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File harness\verify.ps1 [-SkipLive]
param([switch]$SkipLive)
$root = Split-Path $PSScriptRoot -Parent
$log = Join-Path $PSScriptRoot 'out\verify-report.txt'
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null
$lines = New-Object System.Collections.Generic.List[string]
function Say($s) { $lines.Add($s); Write-Host $s }
function Check($name, $ok, $detail) { Say(('{0}  {1}{2}' -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $(if ($detail) { "  ($detail)" } else { '' }))); if (-not $ok) { $script:bad++ } }
$bad = 0
Say "AE Workbench verification  $(Get-Date -Format s)"
Say "Windows $([Environment]::OSVersion.Version)  PowerShell $($PSVersionTable.PSVersion)"
$ae = 'C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\AfterFX.exe'
Check 'After Effects 2020 installed' (Test-Path $ae) $(if (Test-Path $ae) { (Get-Item $ae).VersionInfo.ProductVersion })
Check 'CEP debug mode on (unsigned panel can load)' ((Get-ItemProperty 'HKCU:\Software\Adobe\CSXS.10' -ErrorAction SilentlyContinue).PlayerDebugMode -eq '1') ''
$link = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.aew.workbench'
Check 'Panel linked into CEP extensions' (Test-Path (Join-Path $link 'CSXS\manifest.xml')) $link
foreach ($t in 'node', 'ffmpeg', 'ffprobe') { Check "$t on PATH" ([bool](Get-Command $t -ErrorAction SilentlyContinue)) '' }
foreach ($v in '.venv-beats', '.venv-cadence', '.venv-matte') { Check "worker\$v present" (Test-Path "$root\worker\$v\Scripts\python.exe") '' }
foreach ($m in 'sam2.1_hiera_base_plus.pt', 'sam2.1_hiera_tiny.pt', 'vitmatte-small\model.safetensors') { Check "model $m" (Test-Path "$root\worker\models\$m") '' }
Check 'Sampler built' (Test-Path "$root\tools\sampler\AeSampler.exe") ''
Say ''; Say 'Offline tests:'
$o = & node "$root\harness\run-all.js" 2>&1; $o | ForEach-Object { Say "  $_" }; if ($LASTEXITCODE -ne 0) { $bad++ }
if (-not $SkipLive) {
  Say ''; Say 'Live After Effects tests (disposable project only):'
  $p = Get-Process AfterFX -ErrorAction SilentlyContinue
  if (-not $p) { Say '  SKIPPED: After Effects is not running. Start it, close the Home screen, leave no project of yours open, and run again.' }
  elseif ($p.MainWindowTitle -notmatch 'Untitled Project|Ae Essentials plugin') { Say "  SKIPPED: a project is open ($($p.MainWindowTitle)). Live tests only run against an untitled or fixture project." }
  else {
    $o = & "$PSScriptRoot\run-test.ps1" t_actions, t_markers_presets, t_dup, t_keys_extras -TimeoutSec 120 2>&1; $o | ForEach-Object { Say "  $_" }; if ($LASTEXITCODE -ne 0) { $bad++ }
    $bridge = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AEWorkbench\bridge.json'
    if (Test-Path $bridge) { $r = & node "$PSScriptRoot\e2e\bridge.js" selection.inspect 2>&1 | Out-String; Check 'Panel answers over its local bridge' ($r -match '"ok": true') '' } else { Say '  Panel is not open (Window > Extensions > AE Workbench): bridge check skipped.' }
  }
}
Say ''; Say $(if ($bad) { "RESULT: $bad problem(s). See above." } else { 'RESULT: all checks passed.' })
$lines | Out-File $log -Encoding utf8
Say "Report: $log"
exit $bad
