# F. Windows integration, desktop UX, system monitor, MCP: research and verified results

Date: 2026-12-12. All sources accessed 2026-12-12.
Machine: Windows 11 Pro 26H2, build 26300.10248 (Insider-level), Windows PowerShell 5.1.26100, .NET Framework 4.8.1 (release 534296), .NET SDK 9.0.315, Node v22.22.2, Python 3.13.12 (no psutil), i5-12400F (6C/12T), 15.9 GB RAM, RTX 3060, single 1920x1080 display at 100 % (AppliedDPI 96). Process was not elevated.
After Effects 2020 17.5 is installed. It was **not launched**. Its install shows **CEP 10**, not 9: `PlugPlug.dll` 10.0.0.64, `CEPHtmlEngine.exe` 10.0.0, `libcef.dll` Chromium 74.0.3729.157, `node.dll` from NW.js 0.38.1.

## Recommendation (TL;DR)

1. **Explorer workspace: works.** There is no documented tab API. `tools/Open-FolderWorkspace.ps1` opens 5 ordered folders as 5 tabs in one window it owns and marks. It uses only UIA Invoke on that window's own "Add New Tab" button plus COM `Navigate2`. The order was verified twice: through COM paths and through the UIA tab strip. Reuse, duplicate, missing, UNC, foreign-window and focus-loss cases were all tested live. `-Mode Windows` is the labelled fallback.
2. **Sampler: `tools/sampler/AeSampler.exe`.** C# 5, built by the Windows-bundled csc, nothing to install. It keeps one PDH query and emits JSON Lines on stdout, with stdin commands (`pause`, `resume`, `interval`, `pids`, `quit`; EOF also quits). Measured overhead: about 0.004–0.03 % CPU of the machine and about 27 MB private, flat over 5 minutes. Show `cpu.time` (matches Task Manager on 24H2+ / 26300) and keep `cpu.utility` as a secondary value.
3. **MCP:** Adobe ships nothing local for AE 17.5. The only route is our own local stdio MCP server bridging to the panel or ExtendScript. Register it with `claude mcp add --transport stdio --scope project <name> -- node <server.js>` and remove it with `claude mcp remove <name> --scope project`.
4. **CEP:** AE 17.5 runs **CEP 10** (Chromium 74, Node 12.3.1). Theme comes from `appSkinInfo` plus `ThemeColorChanged`. DPI and minimum width must be checked with the experiment in section 5.

Legend: **[VERIFIED]** = observed by a real run on this machine. **[DOC]** = from a cited source only. **[UNVERIFIED]** = my inference; not tested.

---

## 1. Explorer: N ordered folders as N tabs in one owned window

### 1.1 What the documented APIs give you

| Question | Answer | Source |
|---|---|---|
| When did Explorer get tabs? | Windows 11 22H2, build 22621.675 (KB5019509, Oct 18 2022). Release Preview got it on Oct 11 2022. | [S1], [S2] |
| Is there a documented API to create a tab? | **No.** IShellWindows only enumerates and registers windows: FindWindowSW, Item, Count, Register, OnNavigate. Tabs are not mentioned. The Explorer developer page says windows are programmed through IShellWindows and IWebBrowser2.Navigate2. | [S3], [S4] |
| `navOpenInNewTab` (0x800) for Navigate2? | Documented as an Internet Explorer 7 flag only. No source says Explorer honours it. Not used. | [S5] |
| Microsoft's own answer (Q&A, April 2026) | Tabs are "not exposed for third-party automation" and there is "no official or supported API". | [S6] |
| Anything new on build 26300 / 26H2? | No release note found for a tab API (searched Dec 2026). Probed live: tabs on 26300 are still a WinUI `Microsoft.UI.Xaml.Controls.TabView` inside `CabinetWClass` (see 1.3). | [S6], probe |
| How do tabs appear to COM? | One `Shell.Application.Windows()` entry per tab. All entries share the top-level HWND and are listed in creation order. **[VERIFIED]**, matches [S9]. | [S9] |
| Undocumented alternative | `WM_COMMAND 0xA21B` sent to `ShellTabWindowClass` opens a new tab [S7], [S8]. It is undocumented and may break in any update, so **not used**. | [S7], [S8] |

### 1.2 Design implemented: `tools/Open-FolderWorkspace.ps1` (PowerShell 5.1)

1. Check each path in a throwaway runspace with a timeout (default 1500 ms). This means a dead UNC share cannot hang the tool. Paths are de-duplicated case-insensitively, ignoring a trailing `\`; the first occurrence wins. Missing, duplicate and timed-out paths are skipped and reported.
2. Create the window: `explorer.exe "<first path>"`. Its HWND is the Shell.Application.Windows() entry whose HWND did not exist before the launch.
   - If no new HWND appears, the tool aborts and touches nothing. That happens when Explorer is set to open folders as tabs in an existing window.
3. Mark the window as ours: `SetProp(hwnd, "AeEssentials.FolderWorkspace", <random token>)`.
   - `{hwnd, token, pid, created}` is persisted to `%LOCALAPPDATA%\AeEssentials\folder-workspace.json`.
   - On a repeat run, the window counts as ours only if all three hold: `IsWindow`, class `CabinetWClass`, and `GetProp == token`. A recycled HWND therefore cannot be mistaken for the workspace.
4. Add each further tab:
   - Call UIA `InvokePattern.Invoke()` on **that window's own** `AutomationId=AddButton` ("Add New Tab") button.
   - Wait for a new Windows() entry with the same HWND, then call `IWebBrowser2.Navigate2(path)` on that entry.
   - Wait until `Document.Folder.Self.Path` equals the path.
   - There is no SendKeys, no clipboard, and no typing into the address bar.
5. Focus guard: the tool foregrounds its own window (`SetForegroundWindow`). Before every Invoke or Navigate it checks that the foreground root window is still ours. If not, it stops with `aborted_focus_lost`. The `focusGuard` field reports whether the guard was armed.
6. Verify:
   - The tab list comes from COM (path and LocationURL per tab).
   - The visible tab-strip order comes from the UIA `TabItem` names.
   - `orderVerified` = the requested paths appear in requested order **and** the strip names equal the COM leaf names in the same order.
7. Repeat run: reuse the marked window. Add only the paths that are missing, as new tabs at the end. Existing tabs are never duplicated, closed or reordered. Then focus the window.
8. **FALLBACK, clearly labelled: `-Mode Windows`.** Opens one plain Explorer window per path. No tabs, no ownership, no reuse.

Interface: `powershell -NoProfile -ExecutionPolicy Bypass -File Open-FolderWorkspace.ps1 -PathsFile <utf8 json array>`.
- `-PathsFile` exists because `powershell.exe -File` cannot receive a `string[]`. Verified: `-Path a,b` arrives as the single string `"a,b"`.
- The tool writes one UTF-8 JSON object to stdout and exits 0 when ok, 1 otherwise.
- It ends with `[Environment]::Exit`. Without that, an abandoned UNC probe kept `powershell.exe` alive for about 20 s. **[VERIFIED]**: 21.4 s before the fix, 2.7 s after.

Calling it from the CEP panel (Node 12 inside CEP 10):
```js
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const pf = path.join(os.tmpdir(), 'aefw-paths.json');
fs.writeFileSync(pf, JSON.stringify(paths), 'utf8');
const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', toolPath, '-PathsFile', pf], { windowsHide: true });
let out = ''; ps.stdout.setEncoding('utf8'); ps.stdout.on('data', d => out += d);
ps.on('close', code => { const r = JSON.parse(out); /* r.ok, r.tabs, r.skipped, r.orderVerified, r.error */ });
```

### 1.3 UIA probe of a real Explorer window on 26300 [VERIFIED]

A window was opened by the probe and closed afterwards. These elements were found inside the window's own HWND:

| Element | Detail |
|---|---|
| `Tab` | id `TabView`, class `Microsoft.UI.Xaml.Controls.TabView` |
| `TabItem` | Name = folder display name (class `ListViewItem`) |
| `Button` | Name `Add New Tab`, id `AddButton` (capital N, which differs from older reports [S11]) |
| `Button` | Name `Close Tab`, id `CloseButton` |
| `Edit` | Name `Address Bar`, id `TextBox`. ValuePattern was not needed, because Navigate2 does the navigation. |
| `Pane` | class `ShellTabWindowClass` |

### 1.4 Real test run: `tools/Test-FolderWorkspace.ps1` [VERIFIED, final run: 15 PASS / 0 FAIL]

Setup:
- An unrelated Explorer window (Downloads, HWND 198176, opened by the user) stayed open the whole time.
- Its HWND and LocationURL were snapshotted before the run and compared after it. It was never focused, navigated or closed.
- Fixtures are in `fixtures/folders/`: `01 Alpha`, `02 Beta with spaces`, `03 Unicode Ünïcødé 日本語`, `04 Delta`, `05 Epsilon (final)`.

| Run | Input | Result |
|---|---|---|
| 1 | 5 fixtures in order, plus `02` again in upper case with a trailing `\`, plus `Z:\nope`, plus `\\10.255.255.1\share` | **5 tabs in one new window, in order.** COM paths = requested order. UIA tab strip = `01 Alpha \| 02 Beta with spaces \| 03 Unicode Ünïcødé 日本語 \| 04 Delta \| 05 Epsilon (final)`. `orderVerified=true`. Skipped: duplicate, missing, timeout. `focusGuard=armed`. About 6.9–8.2 s including the 1.5 s UNC timeout. |
| 2 | Same 5 paths again | `reused=true`, same HWND, 0 tabs opened, still 5 tabs. 3.3 s. |
| 3 | 5 paths plus a 6th folder | Reused. Exactly 1 tab appended at the end. 6 tabs, `orderVerified=true`. |
| - | Foreign window check | Unchanged after runs 1–3, and again at the end. |
| 4 | Workspace closed, state file left stale | Detected as stale (`IsWindow` false). A fresh window was created, no crash. |
| 5 | `-Mode Windows` (fallback), 2 paths | 2 separate new windows. |
| Focus loss (separate script) | Decoy Explorer window opened 2.2 s into a run | Aborted: `aborted_focus_lost: foreground is 0x50C42`. 2 tabs were open at that point. All windows created by the test were cleaned up. |

On the unreachable UNC share: a cold attempt reports `timeout`. When Windows has recently cached the failure, the same path returns `missing` quickly. The test accepts both. Both outcomes mean the path is skipped without delay.

Findings from the live runs:
- On tabbed Explorer, **`WM_CLOSE` and `IWebBrowser2.Quit()` close one tab, not the window.** Two consecutive `Quit()` calls in a burst lose one. To close a workspace, quit its tabs one at a time with about 250 ms between them, until no entry with that HWND remains. The test does this.
- `SetForegroundWindow` was **granted** to a process started from this agent's shell. A panel-spawned process will normally also be granted, because AE (the panel's host) is the foreground app. If it is refused, `focusGuard` reports `not-armed` and the run continues without the guard.

What was **not** verified:
- That `explorer.exe <path>` would open a new window if the 24H2+ Folder Options setting "open desktop folders and external folder links in new tab" were on. The setting was off here. The tool detects this case and aborts rather than touching the user's window.
- Multiple monitors, or DPI other than 100 %.
- A running AE, or launching from CEP. The tool was launched from PowerShell, not from CEP Node.
- Reordering tabs on reuse. The tool only appends; it cannot reorder without dragging, so `orderVerified=false` is reported in that case.
- Explorer restarts. The HWND is then gone, so a new window is made. The logic covers this, but it was not tested by killing explorer.exe.
- The last one-line edit was not re-run live. It makes `opened` also list the first path when a new window is created. Only a PowerShell parse check was done.
  - The reason: the user had started After Effects (PID 18180) part-way through this session.
  - The test foregrounds Explorer windows for about 15 s, so keystrokes meant for AE could land in Explorer.
  - Re-run `tools/Test-FolderWorkspace.ps1` when the desktop is idle.

---

## 2. System monitor sampler

### 2.1 Counter definitions (what matches Task Manager)

| Metric | Definition used | Notes |
|---|---|---|
| CPU total | `\Processor Information(_Total)\% Processor Time` → `cpu.time` (**matches Task Manager on this build**). Also `% Processor Utility` (no 100 cap) → `cpu.utility` | Task Manager used Processor Utility from Windows 8 on [S12]. Microsoft changed the Processes, Performance and Users pages to "the standard metrics" in build 26120.3360 (Feb 2025) and added a hidden "CPU Utility" column on Details [S13]. A known issue at the time: the Performance-page graph still used utility [S13]. Utility exceeds 100 under turbo [S12]. **Show `cpu.time`; keep `utility` for diagnostics.** |
| RAM | total = `GlobalMemoryStatusEx.ullTotalPhys`; available = `\Memory\Available Bytes`; used = total − available | Task Manager's "In use" excludes hardware-reserved memory and can differ slightly. |
| Commit | `\Memory\Committed Bytes` / `\Memory\Commit Limit` | Same as Task Manager's "Committed x / y". |
| Per-process CPU | Δ(kernel+user) from `GetProcessTimes` ÷ (Δwall × logical CPUs) | This is the formula Task Manager adopted in 24H2 [S13], [S14]. |
| Private bytes | `PROCESS_MEMORY_COUNTERS_EX.PrivateUsage` (commit charge) | This is Details → "Commit size", not the "Memory" column. |
| Working set / private WS | `WorkingSetSize`; `\Process V2(<name>:<pid>)\Working Set - Private` | Private WS is Task Manager's "Memory" column. Process V2 exists on 26300 [VERIFIED] and avoids `#1` instance ambiguity. |
| GPU utilisation | `\GPU Engine(*)\Utilization Percentage`. Instance `pid_X_luid_A_B_phys_N_eng_E_engtype_T`. Sum per engine across PIDs; per engtype = max over engines of that type; overall = max | This is Task Manager's rule: an adapter shows its busiest engine. Per PID: max over engines of that PID's sum. 469 instances live here. |
| GPU adapter memory | `\GPU Adapter Memory(*)\Dedicated Usage`, `Shared Usage` | There is no counter for total dedicated VRAM (needs DXGI). Not implemented. |
| GPU process memory | `\GPU Process Memory(*)\Dedicated Usage`, `Shared Usage`, summed per PID | |
| Disk | `\PhysicalDisk(*)\Disk Read Bytes/sec`, `Disk Write Bytes/sec`, `Avg. Disk sec/Transfer` | Instances look like `0 D:`, `1 C:`, `_Total`. Task Manager's "Average response time" is ms; multiply sec/Transfer by 1000. |
| Free space | `DriveInfo` for fixed, ready volumes only, every 5th sample | Network drives are never touched, because they can hang. |
| SMART / wear | `Get-StorageReliabilityCounter` | **Needs admin [VERIFIED]**: non-elevated it fails with "Access to a CIM resource was not available to the client". The Learn page says nothing about permissions [S15]. Not in the sampler. If ever shown, display the raw fields only (Temperature, Wear, error counts, PowerOnHours) and **never derive a health score**. |

All counters are added with `PdhAddEnglishCounter`, so they also work on non-English Windows. `Get-Counter` takes localised paths.

### 2.2 Candidates measured (60 s at 2 s, after a 5 s warm-up, each alone)

Results are in the candidate-overhead table in section 6.
- Node: **no native option without installing an addon.** Node 22 and CEP's Node 12 have no FFI to reach PDH. Native addons (ffi-napi, koffi, node-pdh) were not installed, because downloads were out of scope. `systeminformation`-style modules spawn a shell or WMI query per sample. The Node row is an os-module floor: CPU and RAM only.
- Python: psutil is not installed, and was not installed for the same reason. The Python candidate uses stdlib `ctypes` → `pdh.dll` with the same counter set. psutil would cover CPU, RAM and process stats but **not** GPU engines.

### 2.3 Recommendation: `tools/sampler/` (AeSampler.exe, C# 5 on .NET Framework 4.8)

Why this candidate:
- It is built with the `csc.exe` that ships in every Windows 10/11, so there is nothing to install and nothing to bundle beyond an 18 KB exe.
- It holds one PDH query for its whole life and makes one `PdhCollectQueryData` per tick.
- Per-process stats come from handles held open for the watched PIDs only, so there is no process enumeration per tick.
- Measured overhead is in section 6.

Files: `Sampler.cs`, `build.cmd` (builds `AeSampler.exe`), and `bench/` (candidates, `Measure-Samplers.ps1`, `Self-Measure.ps1`).

**Protocol: JSON Lines on stdout, UTF-8, `\n`.**
```
{"type":"hello","version":1,"ncpu":12,"intervalMs":2000,"pid":18472}
{"type":"sample","seq":1,"t":<unix ms>,
 "cpu":{"utility":27.6,"time":19.1},
 "mem":{"total":…,"available":…,"used":…,"committed":…,"commitLimit":…},
 "gpu":{"util":9.4,"engtype":{"3D":9.4,"Copy":0.008,…},"adapters":[{"luid":"luid_…_phys_0","dedicated":…,"shared":…}]},
 "disk":[{"name":"1 C:","readBps":…,"writeBps":…,"secPerTransfer":…},…],
 "volumes":[{"name":"C:\\","free":…,"total":…}],          // every 5th sample only
 "procs":[{"pid":…,"name":"AfterFX","cpu":…,"privateBytes":…,"workingSet":…,"privateWorkingSet":…,"gpu":…,"gpuDedicated":…,"gpuShared":…},
          {"pid":…,"name":"…","exited":true}]}            // exited PIDs are reported once, then released
{"type":"error","msg":"…"}   {"type":"bye"}
```

**stdin commands, one per line:**
- `pause`, `resume`
- `interval <ms>` (minimum 250)
- `pids <pid,pid,…>` replaces the watched set. The sampler's own PID is always included.
- `quit`

Start-up arguments: `--interval 2000 --watch AfterFX --pids 1234,5678`.

Lifecycle and pause/hidden behaviour:
- Spawn **one** sampler when the panel opens, with `spawn(exe, args, {windowsHide:true, stdio:['pipe','pipe','ignore']})`. Read lines with `readline`.
- On `visibilitychange` (hidden), or when the panel is collapsed or not in front, send `pause`. Send `resume` when it is visible again.
- While paused the sampler does no PDH work. It only waits on an event.
- The first collect after `resume` is used to re-prime the rate counters and is not emitted. Otherwise it would report an average over the whole pause. [VERIFIED: about a 3 s gap and no bogus sample.]
- Send `pids` when the panel spawns or ends its own tools, for example ffmpeg or the Explorer tool.
- AfterFX: pass `--watch AfterFX` or send its PID. Inside CEP the host PID is not exposed directly; find it once by name.

Releasing handles:
- **stdin EOF = quit.** If CEP kills or reloads the panel, the pipe closes and the sampler exits by itself [VERIFIED]. This matches how Claude Code stops stdio servers on Windows: close stdin, then end the process tree after 300 ms [S19].
- On `quit` or EOF:
  - `CloseHandle` is called on every process handle.
  - `PdhRemoveCounter` is called for per-PID counters.
  - `PdhCloseQuery` closes the query and all its counters.
  - The sampler writes `{"type":"bye"}` and exits 0.
- An exited watched process is detected with `GetExitCodeProcess != STILL_ACTIVE`, reported once with `exited:true`, and its handle and counter are released immediately.
- A failed stdout write (pipe broken) also ends the loop.
- Panel side: on `window.onbeforeunload`, send `quit`, then kill the process after 500 ms if it is still alive.

### 2.4 60 s self-measurement of AeSampler

See the AeSampler self-measurement table in section 6. In short:
- 0.026–0.037 % CPU of the machine, measured steady over 60 s and 300 s.
- About 27 MB private bytes. It plateaus after about 2 minutes.
- Handle count is flat.

### 2.5 Limitations

- A CPU-time resolution of 15.6 ms makes per-sample costs under 1 ms noisy. Use the 60 s averages.
- GPU Engine instances churn as processes start and stop. PDH handles that inside the one query. Under heavy app churn, wildcard expansion cost rises.
- `cpu.time` vs Task Manager's Performance graph: the Feb 2025 known issue says the graph still used utility. Whether 26300's graph now uses time was not checked against Task Manager on screen.
- Total dedicated VRAM is not reported.
- Get-Counter (and therefore the PowerShell candidate) needs localised paths on non-English Windows.

---

## 3. MCP

### 3.1 Is there an Adobe local MCP for AE 17.5? **No.**

- **Adobe "local MCP"**: announced at MAX in Nov 2026. It covers Illustrator, Photoshop, After Effects and Premiere, usable from ChatGPT, Claude and Gemini [S16]. Reporting says it arrives in "early 2027", with no version list [S17]. Nothing says AE 2020 / 17.5 will be supported. **[DOC, absence of evidence]**
- **Adobe for creativity connector** (remote connector in Claude.ai / Claude Desktop, Apr 2026): lists Photoshop, Illustrator, Firefly, Express, Premiere, Lightroom, InDesign and Stock. **After Effects is not listed** [S18].
- **AE AI Assistant** (in-app, Adobe's own agent): public beta in **After Effects (Beta)** only, Aug–Sep 2026 [S20], [S21]. Not in 17.5.
- **Third-party local stdio servers**:
  - kumoproductions/mcp-aftereffects requires AE 2024–2026 [S22].
  - Dakkshin/after-effects-mcp requires "2022 or later" and uses a ScriptUI bridge panel plus file IPC [S23].
  - Neither claims 17.5.

### 3.2 Distinctions

| Thing | Runs where | Talks to AE 17.5? |
|---|---|---|
| AE AI Assistant | Inside AE (Beta) | No: not in 17.5 |
| Adobe connector in Claude.ai / Claude Desktop | Adobe cloud (remote MCP) | No: cloud apps, AE not listed |
| Adobe local MCP (announced) | Local, future | Unknown, unlikely for 2020 |
| Claude Desktop | Desktop chat app; can run local stdio MCP servers | Only through a server you provide |
| Claude Code | CLI/IDE agent; runs local stdio MCP servers from `.mcp.json` or `claude mcp add` | Only through a server you provide |
| Local MCP server (ours or third-party) | A process on this PC (stdio) bridging to AE via ExtendScript: a CEP panel, file or socket IPC, or `AfterFX.exe -r script.jsx` | **This is the only path for 17.5** |

### 3.3 Existing `%APPDATA%\Adobe\CEP\extensions\MCPBridgeCEP` (manifest read only, not modified)

- Bundle `com.mcp.premiere.bridge` v1.31.0, "MCP for Adobe Premiere Pro".
- Manifest 7.0. **Host `PPRO` 14.0+** (Premiere Pro), CSXS 9.0. Two extensions: a panel and a headless one (started on `ApplicationActivate`). Uses `--enable-nodejs`.
- Its `.debug` exposes the panel on port 8088 for PPRO.
- It is **not an After Effects extension**: no `AEFT` host. It is probably the CEP side of the `premiere-pro` MCP server already configured in this Claude environment.
- Note for our panel: do not reuse port 8088 in our `.debug`.

### 3.4 Claude Code setup and teardown for a local stdio server (per [S19], fetched 2026-12-12)

```powershell
# add (project scope -> writes .mcp.json in the project root; options go BEFORE the name and `--`)
claude mcp add --transport stdio --scope project ae-essentials -- node tools/mcp/ae-essentials-mcp.js
# with env vars: put another option between --env and the name
claude mcp add --env AE_BRIDGE_PORT=8099 --transport stdio --scope project ae-essentials -- node tools/mcp/ae-essentials-mcp.js
claude mcp list
claude mcp get ae-essentials
# inside a session: /mcp   (status; project servers ask for approval in interactive sessions)
# teardown
claude mcp remove ae-essentials --scope project
claude mcp reset-project-choices        # forget approve/deny choices for project .mcp.json servers
```

`.mcp.json` (project scope; check it into the repo):
```json
{
  "mcpServers": {
    "ae-essentials": {
      "type": "stdio",
      "command": "node",
      "args": ["${CLAUDE_PROJECT_DIR:-.}/tools/mcp/ae-essentials-mcp.js"],
      "env": { "AE_BRIDGE_PORT": "8099" }
    }
  }
}
```
- `${VAR}` and `${VAR:-default}` expand in command, args and env [S19].
- The docs advise running the installed binary rather than `npx` when start-up exceeds 3 s [S19].
- No `cmd /c` note was found on the current page.
- On Windows, Claude Code stops a stdio server by closing stdin, then kills the process tree 300 ms later [S19]. The server should exit on stdin EOF.

`tools/mcp/` does not exist yet. The commands above are the documented syntax. **I did not run `claude mcp add`** (no server exists to register), so they are [DOC], not [VERIFIED].

---

## 4. CEP panel UX notes for AE 17.5

- **CEP version [VERIFIED from install files]: CEP 10** (PlugPlug 10.0.0.64, CEF/Chromium 74, NW.js 0.38.1 node.dll).
  - The CEP 10 cookbook confirms "17.1.4 (CEP 10)" for AEFT. AE 17.0 was CEP 9.
  - CEP 10 = Chromium 74.0.3729.157 and **Node.js 12.3.1** [S27]. Panel JS must target ES2018 / Node 12, so no `?.` or `??` in the panel code without transpiling.
  - Use the CEP 10 `CSInterface.js` (v10.0.0) [S28]. In the manifest, use `<RequiredRuntime Name="CSXS" Version="10.0"/>`, or 9.0 to also load on AE 17.0.
  - For unsigned development, the `HKCU\Software\Adobe\CSXS.10\PlayerDebugMode=1` registry value is already set here.
- **Minimum dock width [UNVERIFIED]:** CEP takes `<Geometry><MinSize>` from the manifest; only `Size` is mandatory [S24]. AE lets docked panels shrink further than MinSize when the frame is squeezed, so the layout must not break below it. Recommendation: `MinSize` width 240 (the existing MCPBridge uses 300x200), and a single-column layout from 200 px with a horizontal scroll guard. Not measured in AE.
- **Theme colours:**
  - Read `csInterface.getHostEnvironment().appSkinInfo` [S25]: `panelBackgroundColor.color` {red, green, blue, alpha}, `appBarBackgroundColor`, `baseFontSize`, `baseFontFamily`, `systemHighlightColor`.
  - Re-read on the `com.adobe.csxs.events.ThemeColorChanged` event; AE's brightness slider fires it.
  - Derive text and border colours from the panel background's luminance instead of hard-coding. AE's default dark is roughly rgb(35,35,35) [UNVERIFIED, AE not launched].
- **Focus return to AE:**
  - CEP has no AE-specific "lose focus" event. Only Photoshop has `com.adobe.PhotoshopLoseFocus` [S24].
  - After a button action, call `blur()` on the active element so that AE shortcuts reach AE when the mouse leaves. Avoid persistent text inputs holding focus.
  - ExtendScript `app.activate()` brings the main window to the front [S26]. It is useful after the Explorer tool steals focus, but was not tested on 17.5.
  - The Explorer tool foregrounds Explorer by design; the panel should not fight it.
- **DPI 100/125/150 [UNVERIFIED, this PC only has 100 %]:**
  - CEP has supported HiDPI on Windows since 5.2; supply `@2x` icons [S24].
  - On Windows, `getScaleFactor()` "might be different from operating system's scale factor". `getMonitorScaleFactor()` is Windows-only, and `setScaleFactorChangedHandler` is Mac-only [S25]. So on Windows a panel cannot rely on a change event when it is dragged between monitors; re-check `window.devicePixelRatio` on `resize`.
  - The CEF 74 package ships only `cef_100_percent.pak` and `cef_200_percent.pak` [VERIFIED file list]. Built-in CEF UI resources at 125/150 % are scaled from these; page CSS is unaffected. Use CSS px plus SVG icons, which scale cleanly at fractional ratios.

---

## 5. One practical experiment (next step, about 15 min, needs AE open)

Build a 30-line "probe" CEP panel (AEFT, CSXS 10). The panel itself:
- shows `window.devicePixelRatio`, `csInterface.getScaleFactor()`, `csInterface.getMonitorScaleFactor()`, `window.innerWidth`, the `appSkinInfo` colours, and `document.hasFocus()`;
- has a button that spawns `AeSampler.exe --watch AfterFX` and displays the AfterFX row next to Task Manager;
- has a button that runs `Open-FolderWorkspace.ps1` with the five fixtures.

The procedure:
1. Run the panel at Windows scaling 100, 125 and 150 %, signing out between changes. Note the minimum width at which AE still docks it, and screenshot each.
2. Change AE's brightness to confirm `ThemeColorChanged`.

Pass criteria:
- the AfterFX CPU% is within ±2 of Task Manager's Processes tab;
- the Explorer tool reports `focusGuard=armed`, `orderVerified=true` when launched from CEP;
- DPI values are recorded for all three scales.

---

## 6. Measured results and commands run

Commands (all on this machine):
- `Shell.Application.Windows()` enumeration (read-only).
- UIA tree dump of a test window (`scratchpad/probe-uia.ps1`).
- `tools/Test-FolderWorkspace.ps1`: final run 15/15 PASS.
- Focus-loss script: aborted as designed.
- `Get-Counter -ListSet` for Process V2, GPU Engine, GPU Adapter Memory, GPU Process Memory, Processor Information, PhysicalDisk and Memory: all present.
- `Get-PhysicalDisk | Get-StorageReliabilityCounter`: access denied when not elevated.
- `tools/sampler/build.cmd`.
- `tools/sampler/bench/Measure-Samplers.ps1`.
- `tools/sampler/bench/Self-Measure.ps1`.
- Version reads of the AE 2020 install files.

**[MEASURED] Candidate overhead.** Each candidate ran alone: 5 s warm-up, then 60 s at a 2 s interval. Each was measured externally on its own process. CPU is normalised to 12 logical CPUs. All used the same PDH counter set, except the Node row.

| Candidate | CPU % avg (of whole machine) | CPU ms / sample | Start-up CPU ms | Private MB (start → end, peak) | Lines in 65 s | Extra dependency |
|---|---|---|---|---|---|---|
| **AeSampler (C#, .NET Fx 4.8, PDH)** | **0.004** | **~1** | 375 | 21.9 → 26.9 (27.0) | 34 | none (ships with Windows) |
| PowerShell 5.1 `Get-Counter -Continuous` | 0.035 | 8.3 | 1047 | 74.2 → 74.5 (75.2) | 33 | none; localised counter paths |
| Python 3.13 ctypes → PDH | 0.009 | 2.1 | 359 | 12.9 → 14.7 (14.7) | 33 | Python install (not on user machines) |
| Node 22 os-only (*not equivalent*: CPU/RAM only) | 0.004 | ~1 | 47 | 15.8 → 15.7 | 34 | none, but cannot read GPU, disk or other processes |

Reading the table:
- Windows charges CPU time in roughly 15.6 ms quanta, so "~1 ms/sample" means 1–2 quanta in total over 30 samples. Read the CPU figures as an order of magnitude.
- Get-Counter is about 8 times AeSampler's CPU and about 3 times its memory, and it pays its start-up cost on every restart.
- Python is the leanest in memory, but it needs an interpreter the user may not have.
- AeSampler was chosen because it has the lowest CPU with full coverage and no install. Its about 12 MB of extra memory over Python is the .NET runtime baseline.

**[MEASURED-SELF] AeSampler self-measurement.** This is AeSampler's own `procs[]` row for its own PID, from `bench/Self-Measure.ps1`, with `--watch AfterFX,explorer` and a 2 s interval.

AE 17.5 was running during these runs. The user started it, PID 18180; this agent did not launch it. It was observed read-only through `PROCESS_QUERY_LIMITED_INFORMATION`.

| Run | Samples | Self CPU % avg (steady) / max | Private bytes | Private WS | Handles | Quit |
|---|---|---|---|---|---|---|
| 60 s | 30 | 0.037 / 0.324 (the max is the first, JIT sample) | 23.7 → 27.5 MB | 13.8 MB | 309 → 311 | `{"type":"bye"}`, exit 0 |
| 300 s | 149 | **0.026** (steady) / 0.194 | 23.8 → 26.9 → 27.3 → 27.2 → 27.2 MB (per minute: **plateau**) | 14.1 MB | 309 → 309 (no leak) | `{"type":"bye"}`, exit 0 |

Findings from the self-measurement:
- With PIDs watched, the self-reported cost (~6 ms per 2 s sample) is higher than the bare benchmark (~1 ms/sample).
- The likely reason: any `\Process V2(name:pid)` counter makes PDH collect the whole Process V2 object, which covers every process, on each tick. That is still about 0.03 % of the machine.
- If that matters, drop `privateWorkingSet` and keep `privateBytes` + `workingSet` from `GetProcessMemoryInfo`. The trade-off is that the column no longer matches Task Manager's "Memory" column.
- Sample values from the same run: `cpu.time` 5.4 %, `cpu.utility` 9.5 %. Utility runs above time on this turbo CPU, as [S12] predicts. GPU 3D was 5.8 %.

---

## Sources (all accessed 2026-12-12)

- [S1] https://blogs.windows.com/windows-insider/2022/10/11/releasing-windows-11-build-22621-675-to-the-release-preview-channel/
- [S2] https://support.microsoft.com/en-us/help/5019509
- [S3] https://learn.microsoft.com/en-us/windows/win32/api/exdisp/nn-exdisp-ishellwindows
- [S4] https://learn.microsoft.com/en-us/windows/win32/shell/developing-with-windows-explorer
- [S5] https://learn.microsoft.com/en-us/previous-versions//dd565688(v=vs.85)
- [S6] https://learn.microsoft.com/en-us/answers/questions/5852400/how-can-i-add-a-tab-to-file-explorer-from-a-c-prog
- [S7] https://qiita.com/benki/items/2216c15599a1b94ce30e
- [S8] https://gist.github.com/H4M4CHi-ttr/656c57e402efb880db2fe2a7c1a04b65
- [S9] https://github.com/KnifeLemon/Filee/issues/239
- [S10] https://www.quickaccesspopup.com/windows-11-file-explorer-tab-support-limitations/
- [S11] https://github.com/yuyoyuppe/ExplorerTabUtility-dotnet8
- [S12] https://support.microsoft.com/en-us/help/3200459 and https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/cpu-usage-exceeds-100
- [S13] https://blogs.windows.com/windows-insider/2025/02/28/announcing-windows-11-insider-preview-build-26120-3360-dev-and-beta-channels/
- [S14] https://www.windowslatest.com/2025/05/26/windows-11-24h2s-task-manager-new-cpu-usage-formula-rolls-out-to-everyone (third-party; KB5058411)
- [S15] https://learn.microsoft.com/en-us/powershell/module/storage/get-storagereliabilitycounter
- [S16] https://techcrunch.com/2026/11/10/adobe-adds-more-ai-to-its-products-and-launches-an-mcp/
- [S17] https://nofilmschool.com/adobe-local-mcp-integrations
- [S18] https://blog.adobe.com/en/publish/2026/04/28/adobe-for-creativity-connector
- [S19] https://code.claude.com/docs/en/mcp
- [S20] https://blog.adobe.com/en/publish/2026/09/08/generate-create-directly-in-your-timeline-with-new-ai-powered-innovations-in-premiere-after-effects
- [S21] https://community.adobe.com/announcements-532/new-in-after-effects-beta-after-effects-ai-assistant-1635658
- [S22] https://github.com/kumoproductions/mcp-aftereffects
- [S23] https://github.com/Dakkshin/after-effects-mcp
- [S24] https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_9.x/Documentation/CEP%209.0%20HTML%20Extension%20Cookbook.md
- [S25] https://raw.githubusercontent.com/Adobe-CEP/CEP-Resources/master/CEP_9.x/CSInterface.js
- [S26] https://ae-scripting.docsforadobe.dev/general/application/

- [S27] https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_10.x/Documentation/CEP%2010.0%20HTML%20Extension%20Cookbook.md
- [S28] https://raw.githubusercontent.com/Adobe-CEP/CEP-Resources/master/CEP_10.x/CSInterface.js (same AppSkinInfo, ThemeColorChanged and scale-factor notes as CEP 9)

These could not be read (403/429): the helpx AE AI Assistant page, the helpx Adobe connector overview, cgchannel, the AutoHotkey forum, and the coderapp StackOverflow mirror.
