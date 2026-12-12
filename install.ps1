# Installs AE Workbench for the current user: links the panel into After Effects' CEP extensions folder
# and builds the sampler. Re-run to update. Uninstall with uninstall.ps1 (your shelf, presets and settings are kept).
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$ext  = Join-Path $env:APPDATA 'Adobe\CEP\extensions'
$link = Join-Path $ext 'com.aew.workbench'
"AE Workbench installer"
$ae = Get-ChildItem 'C:\Program Files\Adobe' -Directory -Filter 'Adobe After Effects*' -ErrorAction SilentlyContinue
if (-not $ae) { Write-Warning 'After Effects was not found under C:\Program Files\Adobe. The panel will still be linked.' } else { "  After Effects: " + ($ae.Name -join ', ') }
foreach ($t in 'python','ffmpeg','ffprobe') { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Write-Warning "$t is not on PATH: beats, cadence and matte tools need it." } }
# Unsigned panels load only when CEP debug mode is on (per-user registry value; AE 2020 uses CSXS.10).
$dbg = (Get-ItemProperty 'HKCU:\Software\Adobe\CSXS.10' -ErrorAction SilentlyContinue).PlayerDebugMode
if ($dbg -ne '1') { Write-Warning 'CEP debug mode is off, so After Effects will refuse this unsigned panel. Enable it with:  New-ItemProperty -Path HKCU:\Software\Adobe\CSXS.10 -Name PlayerDebugMode -Value 1 -PropertyType String -Force' }
New-Item -ItemType Directory -Force $ext | Out-Null
if (Test-Path $link) { cmd /c rmdir "$link" | Out-Null }   # removes the link only, never the target
cmd /c mklink /J "$link" "$root\panel" | Out-Null
"  Panel linked: $link -> $root\panel"
if (-not (Test-Path "$root\tools\sampler\AeSampler.exe")) { & "$root\tools\sampler\build.cmd" | Out-Null; "  Sampler built" }
$data = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'AEWorkbench'
"  Your data (shelf, presets, settings): $data"
"Done. Restart After Effects, then open Window > Extensions > AE Workbench."
