# Runs a JSX in the already-running After Effects and waits for its result file.
# Usage: .\run-jsx.ps1 -Script tests\t_actions.jsx [-TimeoutSec 60]
# The JSX must write harness\out\<scriptname>.json when done.
# AfterFX -r fails silently on paths with spaces, so a stub in %TEMP% evalFile()s the real script.
param([Parameter(Mandatory)][string]$Script, [int]$TimeoutSec = 60)
$ae = 'C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\AfterFX.exe'
$full = (Resolve-Path (Join-Path $PSScriptRoot $Script)).Path
$outDir = Join-Path $PSScriptRoot 'out'
New-Item -ItemType Directory -Force $outDir | Out-Null
$name = [IO.Path]::GetFileNameWithoutExtension($full)
$out = Join-Path $outDir ($name + '.json')
if (Test-Path $out) { Remove-Item $out -Confirm:$false }
if (-not (Get-Process AfterFX -ErrorAction SilentlyContinue)) { Write-Error 'After Effects is not running'; exit 2 }
$stub = Join-Path $env:TEMP "aew_stub_$name.jsx"
$root = (Split-Path $PSScriptRoot -Parent) -replace '\\', '/'
# try/catch so a syntax error becomes a result file instead of a modal dialog that blocks AE
"var AEW_ROOT = '$root'; try { `$.evalFile(new File('$($full -replace '\\','/')')); } catch (e) { var f = new File('$($out -replace '\\','/')'); f.open('w'); f.write('{\`"fails\`":1,\`"total\`":1,\`"results\`":[{\`"name\`":\`"LOAD ERROR\`",\`"pass\`":false,\`"detail\`":\`"' + String(e).replace(/[\`"\\\\]/g, ' ') + ' line ' + e.line + ' ' + (e.fileName || '') .replace(/[\`"\\\\]/g, '/') + '\`"}]}'); f.close(); }" | Out-File $stub -Encoding ascii
$flag = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AEWorkbench\cache\HARNESS'   # tells the open panel to stop polling AE while a test runs
try { New-Item -ItemType File -Force $flag | Out-Null } catch {}
# One script in After Effects at a time, even when several agents run tests: an exclusive lock file, waited for up to 15 min.
$lockPath = Join-Path $outDir 'AE.lock'; $lock = $null; $lw = [Diagnostics.Stopwatch]::StartNew()
while (-not $lock) {
  try { $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') } catch { if ($lw.Elapsed.TotalMinutes -gt 15) { Write-Error 'AE.lock held for 15 minutes'; exit 4 }; Start-Sleep -Milliseconds 500 }
}
$sw = [Diagnostics.Stopwatch]::StartNew()
try {
& $ae -r $stub
while (-not (Test-Path $out)) {
  if ($sw.Elapsed.TotalSeconds -gt $TimeoutSec) { Remove-Item $flag -ErrorAction SilentlyContinue; Write-Error "timeout waiting for $out (modal dialog open in AE?)"; exit 3 }
  Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 150
} finally { $lock.Dispose() }
Remove-Item $flag -ErrorAction SilentlyContinue
Get-Content $out -Raw
"`n[elapsed ms] $($sw.ElapsedMilliseconds)"
