# Live test for Open-FolderWorkspace.ps1. Opens real Explorer windows, closes only the ones it created.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tools\Test-FolderWorkspace.ps1
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$tool = Join-Path $PSScriptRoot 'Open-FolderWorkspace.ps1'
$fx = Join-Path (Split-Path $PSScriptRoot) 'fixtures\folders'
$state = Join-Path $env:TEMP 'aefw-test-state.json'
Remove-Item -LiteralPath $state -ErrorAction SilentlyContinue
Add-Type -Namespace AeFwT -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$shell = New-Object -ComObject Shell.Application
function Snap { @($shell.Windows() | ForEach-Object { '{0}|{1}' -f $_.HWND, $_.LocationURL }) }
$dirs = @(Get-ChildItem -LiteralPath $fx -Directory | Sort-Object Name | ForEach-Object FullName)
if ($dirs.Count -ne 5) { throw "expected 5 fixture folders, got $($dirs.Count)" }
$foreignBefore = Snap
$fails = 0
function Run-Tool([string[]]$paths, [string[]]$extraArgs = @()) {
  $pf = Join-Path $env:TEMP 'aefw-test-paths.json'
  [IO.File]::WriteAllText($pf, (ConvertTo-Json @($paths)), (New-Object Text.UTF8Encoding $false))
  $out = & powershell -NoProfile -ExecutionPolicy Bypass -File $tool -PathsFile $pf -StatePath $state @extraArgs
  ($out | Out-String) | ConvertFrom-Json
}
function Check($name, $cond) { if ($cond) { "PASS $name" } else { "FAIL $name"; $script:fails++ } }

# Run 1: 5 ordered paths + a duplicate (different case/trailing slash) + missing drive + unreachable UNC
$args1 = $dirs + @(($dirs[1].ToUpper() + '\'), 'Z:\nope', '\\10.255.255.1\share')
$sw = [Diagnostics.Stopwatch]::StartNew()
$r1 = Run-Tool $args1 @('-ReachTimeoutMs', '1500')
$t1 = $sw.ElapsedMilliseconds
"run1 ${t1}ms hwnd=$($r1.hwnd) error=$($r1.error)"
$r1.tabs | ForEach-Object { "  tab: $($_.path)" }
"  strip: $($r1.tabStripOrder -join ' | ')"
$r1.skipped | ForEach-Object { "  skipped: $($_.path) ($($_.reason))" }
Check 'run1 ok' $r1.ok
Check 'run1 5 tabs' (@($r1.tabs).Count -eq 5)
Check 'run1 tab paths in requested order' ((@($r1.tabs | ForEach-Object path) -join '|') -eq ($dirs -join '|'))
Check 'run1 orderVerified (COM + UIA strip)' $r1.orderVerified
# Unreachable UNC: 'timeout' on a cold SMB attempt, 'missing' when Windows has cached the failed server. Both = skipped fast.
Check 'run1 skipped duplicate/missing/unreachable' ((@($r1.skipped | ForEach-Object reason) -join ',') -match '^duplicate,missing,(timeout|missing)$')
Check 'run1 finished quickly despite UNC' ($t1 -lt 15000)

# Run 2: repeat -> same window reused, no new tabs
$sw.Restart()
$r2 = Run-Tool $dirs
"run1 focusGuard=$($r1.focusGuard)"
"run2 $($sw.ElapsedMilliseconds)ms reused=$($r2.reused) opened=$(@($r2.opened).Count)"
Check 'run2 reused same hwnd' ($r2.reused -and $r2.hwnd -eq $r1.hwnd)
Check 'run2 no duplicate tabs' (@($r2.tabs).Count -eq 5 -and @($r2.opened).Count -eq 0)

# Run 3: repeat with one extra path appended -> one new tab at the end
$extra = Join-Path $fx 'extra tab'; New-Item -ItemType Directory -Force $extra | Out-Null
$r3 = Run-Tool ($dirs + $extra)
Check 'run3 appended 6th tab' ($r3.reused -and @($r3.tabs).Count -eq 6 -and @($r3.opened).Count -eq 1 -and $r3.orderVerified)

# Foreign windows untouched
$ours = [string]$r1.hwnd
$foreignAfter = @(Snap | Where-Object { -not $_.StartsWith("$ours|") })
Check 'foreign Explorer windows unchanged' (($foreignBefore -join "`n") -eq ($foreignAfter -join "`n"))

# Close only our workspace window. WM_CLOSE / IWebBrowser2.Quit close ONE tab on tabbed Explorer, so quit tabs one by one.
function Close-Workspace([int64]$h) {
  for ($i = 0; $i -lt 40; $i++) {
    $t = @($shell.Windows() | Where-Object { [int64]$_.HWND -eq $h })
    if ($t.Count -eq 0) { return $true }
    $t[0].Quit(); Start-Sleep -Milliseconds 250
  }
  $false
}
Check 'workspace closed (all tabs quit)' (Close-Workspace $r1.hwnd)
# Run 4: stale state (window closed) -> new window, not a crash
$r4 = Run-Tool @($dirs[0])
Check 'run4 stale state -> fresh window' ($r4.ok -and -not $r4.reused -and $r4.hwnd -ne $r1.hwnd)
[void](Close-Workspace $r4.hwnd)

# Run 5: FALLBACK mode -> separate windows
Start-Sleep -Milliseconds 800
$before = @($shell.Windows() | ForEach-Object { [int64]$_.HWND })
$r5 = Run-Tool @($dirs[0], $dirs[1]) @('-Mode', 'Windows')
Start-Sleep -Milliseconds 1500
$newH = @($shell.Windows() | ForEach-Object { [int64]$_.HWND } | Where-Object { $before -notcontains $_ } | Sort-Object -Unique)
Check 'run5 fallback opened 2 separate windows' ($r5.ok -and $newH.Count -eq 2)
$newH | ForEach-Object { [void][AeFwT.W]::PostMessage([IntPtr]$_, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }

Start-Sleep -Milliseconds 800
Check 'foreign windows still unchanged at end' (((Snap) -join "`n") -eq ($foreignBefore -join "`n"))
Remove-Item -LiteralPath $state, $extra -ErrorAction SilentlyContinue
"FAILS: $fails"
exit $fails
