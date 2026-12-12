<#
.SYNOPSIS
  Open N ordered folders as N tabs in ONE File Explorer window this tool owns; on repeat, reuse and focus it.

.DESCRIPTION
  Windows has no documented API to create Explorer tabs (IShellWindows / IWebBrowser2 only see them).
  Mode Tabs (default):
    1. First reachable path: launch explorer.exe "<path>", find the new CabinetWClass HWND via
       Shell.Application.Windows() (an HWND that did not exist before the launch).
    2. Mark the window: SetProp(hwnd, "AeEssentials.FolderWorkspace", <random token>) and persist
       {hwnd, token, pid} to the state file. Identity on repeat = IsWindow + class + GetProp == token.
    3. Each further path: UI Automation InvokePattern on that window's own TabView "AddButton"
       ("Add New Tab"), wait for a new Shell.Application.Windows() entry with the same HWND, then
       IWebBrowser2.Navigate2(path) on that entry. No SendKeys, no clipboard, no address-bar typing.
    4. Verify every tab via COM (Document.Folder.Self.Path / LocationURL) and the visible tab strip order
       via UIA TabItem names.
  Mode Windows (FALLBACK): one plain Explorer window per path. No tabs, no reuse.

  Paths are de-duplicated (case-insensitive, first occurrence wins). Paths that do not exist, or do not
  answer within -ReachTimeoutMs (UNC), are skipped and reported. Output: one JSON object on stdout.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File Open-FolderWorkspace.ps1 -PathsFile C:\tmp\paths.json
  (from Node: write the JSON array as UTF-8, spawn with that argv, read one JSON object from stdout)
#>
[CmdletBinding()]
param(
  [string[]]$Path,
  # UTF-8 JSON array of paths. Use this when spawning from Node: powershell.exe -File cannot take a string[].
  [string]$PathsFile,
  [ValidateSet('Tabs', 'Windows')][string]$Mode = 'Tabs',
  [int]$ReachTimeoutMs = 1500,
  [int]$StepTimeoutMs = 5000,
  [string]$StatePath = (Join-Path $env:LOCALAPPDATA 'AeEssentials\folder-workspace.json'),
  [switch]$NoFocusGuard
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # JSON may contain Unicode paths; Node reads UTF-8

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
if (-not ('AeFw.Native' -as [type])) {
  Add-Type -Namespace AeFw -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern bool SetProp(IntPtr h, string name, IntPtr data);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr GetProp(IntPtr h, string name);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder sb, int max);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
'@
}
$MarkerName = 'AeEssentials.FolderWorkspace'
$result = [ordered]@{ mode = $Mode; ok = $false; hwnd = $null; reused = $false; requested = @($Path)
  opened = @(); skipped = @(); tabs = @(); tabStripOrder = @(); orderVerified = $false; error = $null }

function Get-ClassName([IntPtr]$h) { $sb = New-Object Text.StringBuilder 256; [void][AeFw.Native]::GetClassName($h, $sb, 256); $sb.ToString() }
function Norm([string]$p) { try { [IO.Path]::GetFullPath($p).TrimEnd('\') } catch { $p.TrimEnd('\') } }

# Existence check in a throwaway runspace so an unreachable UNC share cannot hang us.
function Test-Reachable([string]$p, [int]$timeoutMs) {
  $ps = [PowerShell]::Create().AddScript({ param($x) [IO.Directory]::Exists($x) }).AddArgument($p)
  $h = $ps.BeginInvoke()
  if (-not $h.AsyncWaitHandle.WaitOne($timeoutMs)) { return 'timeout' }  # abandoned; dies with the process
  if ($ps.EndInvoke($h)[0]) { 'ok' } else { 'missing' }
}

$shell = New-Object -ComObject Shell.Application
function Get-Tabs([int64]$hwnd) {
  # One Shell.Application.Windows() entry per tab, all sharing the top-level HWND, in creation order.
  @($shell.Windows() | Where-Object { try { [int64]$_.HWND -eq $hwnd } catch { $false } })
}
function Get-TabPath($w) { try { $w.Document.Folder.Self.Path } catch { $null } }
function Wait-Until([scriptblock]$cond, [int]$ms) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $ms) { $r = & $cond; if ($r) { return $r }; Start-Sleep -Milliseconds 100 }
  $null
}
function Assert-Focus([int64]$hwnd) {
  # Abort if the user moved focus elsewhere after we brought our window forward.
  if ($NoFocusGuard -or -not $script:hadFocus) { return }
  $fg = [AeFw.Native]::GetAncestor([AeFw.Native]::GetForegroundWindow(), 2)  # GA_ROOT
  if ([int64]$fg -ne $hwnd) { throw "aborted_focus_lost: foreground is 0x{0:X}, not the workspace window" -f [int64]$fg }
}
function Focus-Window([int64]$hwnd) {
  $h = [IntPtr]$hwnd
  if ([AeFw.Native]::IsIconic($h)) { [void][AeFw.Native]::ShowWindow($h, 9) }  # SW_RESTORE
  [void][AeFw.Native]::SetForegroundWindow($h)
  Start-Sleep -Milliseconds 150
  $script:hadFocus = ([int64][AeFw.Native]::GetForegroundWindow() -eq $hwnd)
}
function Get-AddTabButton([int64]$hwnd) {
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$hwnd)
  $cond = New-Object Windows.Automation.AndCondition(
    (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty, 'AddButton')),
    (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)))
  $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $cond)
}
function Get-TabStrip([int64]$hwnd) {
  $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$hwnd)
  $cond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::TabItem)
  @($root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond) | ForEach-Object { $_.Current.Name })
}
function Get-Workspace {
  if (-not (Test-Path -LiteralPath $StatePath)) { return $null }
  $s = Get-Content -LiteralPath $StatePath -Raw -Encoding UTF8 | ConvertFrom-Json
  $h = [IntPtr][int64]$s.hwnd
  if (-not [AeFw.Native]::IsWindow($h)) { return $null }
  if ((Get-ClassName $h) -ne 'CabinetWClass') { return $null }
  if ([int64][AeFw.Native]::GetProp($h, $MarkerName) -ne [int64]$s.token) { return $null }  # HWND reused by someone else
  [int64]$s.hwnd
}
function New-Workspace([string]$first) {
  $before = @($shell.Windows() | ForEach-Object { [int64]$_.HWND })
  Start-Process -FilePath "$env:WINDIR\explorer.exe" -ArgumentList ('"{0}"' -f $first)
  $new = Wait-Until { @($shell.Windows() | Where-Object { $before -notcontains [int64]$_.HWND }) | Select-Object -First 1 } $StepTimeoutMs
  if (-not $new) {
    # Explorer may have opened it as a tab in an existing window ("open folder links in new tab" setting). We do not touch that window.
    throw 'no new Explorer window appeared (folder may have opened as a tab in an existing window); use -Mode Windows'
  }
  $hwnd = [int64]$new.HWND
  [void](Wait-Until { (Get-TabPath $new) -ne $null } $StepTimeoutMs)
  $token = Get-Random -Minimum 100000 -Maximum 2000000000
  if (-not [AeFw.Native]::SetProp([IntPtr]$hwnd, $MarkerName, [IntPtr]$token)) { throw 'SetProp marker failed' }
  [uint32]$procId = 0; [void][AeFw.Native]::GetWindowThreadProcessId([IntPtr]$hwnd, [ref]$procId)
  New-Item -ItemType Directory -Force -Path (Split-Path $StatePath) | Out-Null
  [ordered]@{ hwnd = $hwnd; token = $token; pid = $procId; created = (Get-Date).ToString('o') } |
    ConvertTo-Json | Set-Content -LiteralPath $StatePath -Encoding UTF8
  $hwnd
}
function Add-Tab([int64]$hwnd, [string]$p) {
  $n = (Get-Tabs $hwnd).Count
  $btn = Get-AddTabButton $hwnd
  if (-not $btn) { throw 'Add New Tab button (AutomationId AddButton) not found in workspace window' }
  Assert-Focus $hwnd
  $btn.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
  $tabs = Wait-Until { $t = Get-Tabs $hwnd; if ($t.Count -gt $n) { , $t } } $StepTimeoutMs
  if (-not $tabs) { throw "new tab did not appear for $p" }
  $tab = $tabs[$tabs.Count - 1]   # newest entry = the tab just created
  Assert-Focus $hwnd
  $tab.Navigate2($p)
  if (-not (Wait-Until { (Norm (Get-TabPath $tab)) -eq (Norm $p) } $StepTimeoutMs)) { throw "tab did not reach $p" }
}

try {
  # No @() here: PS 5.1 ConvertFrom-Json emits a JSON array as ONE object; @() would nest it.
  if ($PathsFile) { $Path = (Get-Content -LiteralPath $PathsFile -Raw -Encoding UTF8 | ConvertFrom-Json); $result.requested = $Path }
  if (-not $Path) { throw 'pass -Path or -PathsFile' }
  # 1. Validate + de-duplicate
  $seen = @{}; $todo = New-Object Collections.Generic.List[string]
  foreach ($p in $Path) {
    $k = (Norm $p).ToLowerInvariant()
    if ($seen.ContainsKey($k)) { $result.skipped += [ordered]@{ path = $p; reason = 'duplicate' }; continue }
    $seen[$k] = 1
    $state = Test-Reachable $p $ReachTimeoutMs
    if ($state -ne 'ok') { $result.skipped += [ordered]@{ path = $p; reason = $state }; continue }
    $todo.Add((Norm $p))
  }
  if ($todo.Count -eq 0) { throw 'no reachable paths' }

  if ($Mode -eq 'Windows') {
    # FALLBACK: separate windows, no ownership tracking, no tab verification.
    foreach ($p in $todo) { Start-Process -FilePath "$env:WINDIR\explorer.exe" -ArgumentList ('"{0}"' -f $p); $result.opened += $p; Start-Sleep -Milliseconds 300 }
    $result.ok = $true
  } else {
    $hwnd = Get-Workspace
    if ($hwnd) { $result.reused = $true } else { $hwnd = New-Workspace $todo[0]; $result.opened += $todo[0] }
    $result.hwnd = $hwnd
    Focus-Window $hwnd
    $result.focusGuard = if ($NoFocusGuard) { 'off' } elseif ($script:hadFocus) { 'armed' } else { 'not-armed (SetForegroundWindow refused)' }
    $existing = @(Get-Tabs $hwnd | ForEach-Object { $x = Get-TabPath $_; if ($x) { (Norm $x).ToLowerInvariant() } })
    foreach ($p in $todo) {
      if ($existing -contains $p.ToLowerInvariant()) { continue }  # already a tab: never duplicate
      Add-Tab $hwnd $p
      $existing += $p.ToLowerInvariant(); $result.opened += $p
    }
    Focus-Window $hwnd
    $result.tabs = @(Get-Tabs $hwnd | ForEach-Object { [ordered]@{ path = (Get-TabPath $_); url = $_.LocationURL } })
    $result.tabStripOrder = Get-TabStrip $hwnd
    # Requested order holds if the requested paths appear in the workspace in the same relative order.
    $actual = @($result.tabs | ForEach-Object { (Norm $_.path).ToLowerInvariant() })
    $idx = @($todo | ForEach-Object { [array]::IndexOf($actual, $_.ToLowerInvariant()) })
    $sorted = @($idx | Sort-Object)
    # ...and the visible tab strip (UIA TabItem names = folder display names) matches the COM order.
    $leafs = @($result.tabs | ForEach-Object { Split-Path -Leaf $_.path })
    $result.orderVerified = (($idx -notcontains -1) -and (($idx -join ',') -eq ($sorted -join ',')) -and
      (($leafs -join '|') -eq ($result.tabStripOrder -join '|')))
    $result.ok = $true
  }
} catch {
  $result.error = $_.Exception.Message
}
[Console]::Out.WriteLine(($result | ConvertTo-Json -Depth 5)); [Console]::Out.Flush()
# Hard exit: an abandoned UNC probe runspace would otherwise keep powershell.exe alive ~20 s (SMB timeout).
[Environment]::Exit([int](-not $result.ok))
