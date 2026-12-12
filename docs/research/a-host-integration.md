# A. Host integration and project fidelity on After Effects 17.5

Research only, dated 2026-12-12. AE and aerender were **not** launched. Evidence labels used below:

- **[documented]**: stated in an Adobe or docsforadobe source.
- **[measured]**: read from files on this machine (file versions, strings in binaries, registry), with nothing executed.
- **[inferred]**: my reasoning from the sources, not checked.
- **[needs-live-test]**: only running AE can settle it.

## Sources (all accessed 2026-12-12)

| # | Source | Used for |
|---|---|---|
| S1 | https://github.com/Adobe-CEP/CEP-Resources/blob/master/CEP_10.x/Documentation/CEP%2010.0%20HTML%20Extension%20Cookbook.md | CEP 10 runtime, AEFT host table, contexts, events, key events, panel lifecycle, PlayerDebugMode |
| S2 | https://ae-scripting.docsforadobe.dev/introduction/changelog/ | Which scripting API arrived in which AE version |
| S3 | https://ae-scripting.docsforadobe.dev/introduction/overview/ | `afterfx -r` and `-s`, Startup folder, ScriptUI Panels folder, ES3 |
| S4 | https://ae-scripting.docsforadobe.dev/general/application/ | undo groups, executeCommand, findMenuCommandId, scheduleTask, exitCode |
| S5 | https://ae-scripting.docsforadobe.dev/general/project/ | reduceProject, importFile, save, itemByID, layerByID (22.0), `dirty` (17.5, undocumented) |
| S6 | https://ae-scripting.docsforadobe.dev/item/item/ | Item.id persistence |
| S7 | https://ae-scripting.docsforadobe.dev/layer/layercollection/ | precompose, addNull, addSolid |
| S8 | https://ae-scripting.docsforadobe.dev/layer/layer/ | applyPreset, marker, comment, id (22.0) |
| S9 | https://ae-scripting.docsforadobe.dev/layer/avlayer/ | adjustmentLayer, frameBlendingType, timeRemapEnabled, setTrackMatte (23.0) |
| S10 | https://ae-scripting.docsforadobe.dev/property/property/ | expression read/write, setValue(TextDocument), essentialPropertySource (22.0) |
| S11 | https://forums.creativeclouddeveloper.com/t/after-effects-is-adding-uxp-plugin-support-public-beta-now-open/12446 (posted 2026-11-17) | AE UXP public beta: AE (Beta) 27.1.0.045, UXP 9.4, CEP end-of-life dates |
| S12 | https://community.adobe.com/questions-529/afterfx-com-r-returns-immediately-instead-of-waiting-the-script-execution-when-ae-is-already-up-55273 | `-r` returns at once when AE is already running |
| S13 | https://community.adobe.com/questions-529/afterfx-exe-always-returns-1-on-the-command-line-29250 | exit codes from AfterFX.exe vs AfterFX.com |
| S14 | https://community.adobe.com/t5/after-effects-discussions/afterfx-command-line-quot-restores-quot-maximized-window-any-way-to-duplicate-extendscript/m-p/6057118 | `-r` restores the maximized window; list of undocumented switches |
| S15 | https://community.adobe.com/questions-529/json-is-undefined-error-67647 and https://community.adobe.com/questions-529/unexpected-removal-of-json-object-in-scripting-59663 | ExtendScript has no native JSON (Adobe staff) |
| S16 | https://community.adobe.com/questions-529/unable-to-execute-script-at-line-0-after-effects-error-can-not-run-a-script-while-a-modal-dialog-is-waiting-for-response-62285 | "Can not run a script while a modal dialog is waiting for response" |
| S17 | https://community.adobe.com/t5/premiere-pro-discussions/keyboard-shortcut-not-working-on-cep-panel/td-p/14255074 | CEP-1889: focus not returned correctly after leaving a CEP panel |
| S18 | https://digitalproduction.com/2020/10/23/after-effects-17-5-release/ and https://www.cgchannel.com/2020/10/adobe-ships-after-effects-17-5/ | 17.5 = October 2020: Roto Brush 2, 3D Design Space |
| S19 | https://digitalproduction.com/2026/04/17/adobe-after-effects-26-2-adds-object-matte-and-more.md and https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/object-matte.html | Object Matte arrived in 26.2 (April 2026) |
| S20 | https://helpx.adobe.com/after-effects/desktop/using/video/roto-brush-refine-matte-video.html | Next-Gen Roto Brush 3 (Version 3.0 in the effect) |
| S21 | https://nofilmschool.com/adobe-local-mcp-integrations (2026-11-10) | Adobe local MCP for PS, AI, PR and AE, "early 2027" |
| S22 | `aerender.exe` 17.5.0.40 embedded usage text, read with `strings` | Full aerender flag list for this build **[measured]** |

helpx.adobe.com returned HTTP 403 to the fetcher for the aerender and "what's new 17.5" pages, so the aerender facts come from the binary on this machine (S22).

### Measured on this machine (read-only)

| Item | Value |
|---|---|
| AfterFX.exe | 17.5 (build string `17.5x40`, in aerender) |
| PlugPlug.dll / CEPHtmlEngine.exe | 10.0.0.64 / 10.0.0, so the CEP runtime is **CEP 10** |
| libcef.dll | CEF 74.0.0-3729, Chromium **74.0.3729.157** |
| node.dll | NW.js **0.38.1** (S1 gives Node.js **12.3.1** for CEP 10) |
| extendscript.dll | 4.5.6.1 |
| PlugPlugExternalObject.dll | present (needed for JSX to dispatch CSXSEvent to the panel) |
| Registry | `HKCU\Software\Adobe\CSXS.10\PlayerDebugMode = "1"` |
| AfterFX.exe switch strings | `-noui -re -rq -rquiet -noerr -headlessonly -m -mp -debug -livelink -selflink -nohomeonlaunch` (`-r` and `-s` are documented in S3) |
| aerender hidden switches | `-port`, `-usepid` (aerender talks to AE over 127.0.0.1), `-noui`, `-mp`, `-doSavePrefsOnQuit` |
| Third-party effects | Twixtor 7 (`Twixtor_64.aex`, `TwixtorPro_64.aex`, `TwixtorProVectorsIn_64.aex`, `CreateMotionVectors_64.aex`, © 1999-2018) in `C:\Program Files\Adobe\Common\Plug-ins\7.0\MediaCore\Twixtor7AE` |
| Roto Brush | built into AfterFXLib (internal name "Samurai"); there is no separate .aex |
| Installed CEP examples | copy-pasta (manifest 6.0, CSXS 9.0, `AEFT [0.0,99.9]`, `--enable-nodejs --mixed-context`); MotionDuck (CSXS 10.0, `AEFT [14.0,99.9]`) |

## Findings

### Q1. Which host surfaces work on 17.5

| Surface | Status on 17.5 | Label |
|---|---|---|
| **ScriptUI dockable panel** (`Scripts/ScriptUI Panels/*.jsx`, appears in the Window menu) | Works. It is ES3 only, with no Node and no web UI. It can run processes through `system.callSystem` (blocks) and has a raw `Socket` object. | documented (S3); process/socket parts inferred |
| **CEP panel** | **Works: CEP 10.** Chromium 74.0.3729.157, Node 12.3.1 (NW.js 0.38). S1's host table lists AEFT "17.1.4 (CEP 10)". | documented (S1) + measured |
| CEP manifest | `<Host Name="AEFT" Version="[17.0,99.9]"/>`, `<RequiredRuntime Name="CSXS" Version="9.0"/>` (works on CEP 9 and 10; 10.0 is also fine on 17.5). `ExtensionManifest Version` of 6.0 or 7.0, since copy-pasta's 6.0 loads here. Unsigned extensions load because PlayerDebugMode is set. | documented (S1) / measured |
| Node in CEP | Needs `--enable-nodejs`. With `--mixed-context`, `require`, `process` and `Buffer` live in the page's window context. Without it, Node is a separate context and is only available in the main frame. Use absolute paths for `require` of local modules (S1). | documented (S1) |
| **UXP** | **Not available on 17.5.** AE UXP first appeared in AE (Beta) **27.1.0.045** with UXP 9.4 and UXP Developer Tool 2.4, as a public beta posted **2026-11-17**. Hybrid (C++) UXP plugins are "not supported in After Effects yet". Standalone UXP scripting is planned "after NAB 2027". Adobe's schedule: CEP **disabled by default December 2028**, **removed December 2029**. "There are no deprecation dates set for ExtendScript." | documented (S11) |
| **AEGP / C++ SDK** | Possible (`AEGP_ExecuteScript`, idle hooks, menu commands), but it needs the 2020-era SDK and Visual Studio, and only gives Node/HTML through your own IPC. It adds nothing that CEP+JSX lacks for this brief, except true keyboard shortcuts and idle callbacks. | inferred |

**Recommended surface: a CEP 10 panel (mixed context) with an ExtendScript (ES3) core.** Migration should happen only on evidence:

1. The owner installs an AE of 27.x or later with UXP out of beta, and the APIs the panel uses exist there.
2. CEP becomes default-off (December 2028).
3. Adobe's announced local MCP for AE (S21, "early 2027") ships **and** supports the installed AE version. Most likely it only supports current versions, so it is no use on 17.5.

Keep every host mutation in plain `.jsx` files. That code survives a move to UXP better than DOM code does, and Adobe states no end date for ExtendScript.

Two runtime limits follow from the CEP 10 stack [inferred]:

- Chromium 74 has no `?.`, no `??`, and no class private fields, so the UI must be transpiled to about ES2018.
- Node 12.3.1 is too old for many current npm packages. Run heavy work in an **external** Node 22 or Python 3.13 worker, and keep CEP's Node as a thin spawner and IPC layer.

### Q2. Driving a running AE 17.5 from outside (Windows)

| Topic | Finding | Label |
|---|---|---|
| `AfterFX.exe -r C:\path\x.jsx` | Runs the script "in the existing instance" and does not start a new one. Use a full path. If AE closes right after the command, remove the quotes around the script path. | documented (S3) |
| `-s "script text"` | Runs an inline string. Quoting inside quotes is fragile on Windows, so prefer `-r`. | documented (S3) |
| Return behaviour | With AE already running, `AfterFX.com -r` **returns immediately** and does not wait for the script. AfterFX.exe "always returns 1". AfterFX.com gives somewhat more useful codes; `app.exitCode` is reset to 0 per script and can be set. | community (S12, S13), documented (S4) |
| `-m` | Forces a new instance and waits for the script to finish. On 16 GB RAM, a second AE instance is costly. | community (S12) |
| `-noui` | Present in the binary [measured]. Reported as inconsistent or doing nothing. Do not rely on it. | community (S14) |
| Side effect | `-r` restores the AE window from maximized. | community (S14) |
| Returning results | No stdout channel exists, so use a **file drop**. The JSX writes `result.json.tmp`, then renames it to `result.json` (an atomic marker). The caller polls with a timeout. This needs "Allow Scripts to Write Files and Access Network", which is already on. | inferred |
| Modal dialog blocks scripts | AE refuses with "Can not run a script while a modal dialog is waiting for response". aerender's own error text names the same cause ("AE may be waiting for response from a modal dialog") [measured]. **There is no API to ask whether a modal is open.** Two detection methods: (a) a heartbeat: send a no-op JSX that touches a file, and if it is missing after N seconds, treat AE as blocked or busy; (b) from the outside, enumerate top-level windows of the AfterFX.exe PID for dialog-class (`#32770`) or owned popups using Win32 or UI Automation. | documented (S16, S22) + inferred |
| Avoiding self-inflicted modals | Never call `alert`/`confirm` in automated JSX. Wrap in `app.beginSuppressDialogs()` … `app.endSuppressDialogs(false)`. Avoid `newProject()`/`open()` on a dirty project (they prompt), avoid `executeCommand` of dialog commands, and avoid `save()` on a never-saved project (it prompts). | documented (S4, S5) |
| **aerender (17.5.0.40) flags** | `-project`, `-comp`, `-rqindex`, `-RStemplate`, `-OMtemplate`, `-output`, `-log`, `-s` (start frame), `-e` (end frame, inclusive), `-i` (increment), `-mem_usage img% max%`, `-v ERRORS or ERRORS_AND_PROGRESS`, `-close DO_NOT_SAVE_CHANGES / SAVE_CHANGES / DO_NOT_CLOSE`, `-sound ON/OFF`, `-version`, `-continueOnMissingFootage`, `-reuse`, `-teamproject`. **No `-mfr`** (Multi-Frame Rendering is 22.0+). Without `-comp` or `-rqindex`, `-RStemplate`, `-OMtemplate`, `-output`, `-s`, `-e` and `-i` are ignored. | measured (S22) |
| aerender and a running AE | By default it launches a **new** AE instance, even if one is running, and quits it afterwards. `-reuse` asks the running AE instead, and fails if a script, a render or a modal dialog is busy. A new instance renders the **saved file on disk**: unsaved edits are invisible to it. | measured (S22) |
| Frame comparison recipe | `aerender -project snap.aep -comp "X" -s 120 -e 120 -RStemplate "Best Settings" -OMtemplate "<still template>" -output D:\cmp\x_[#####].png -v ERRORS -log D:\cmp\log.txt`. Whether a PNG output-module template exists in this install's defaults needs a live check; fallback: the "TIFF Sequence with Alpha" template, then convert with ffmpeg. | partly needs-live-test |
| In-process still | `CompItem.saveFrameToPng(time, file)` is undocumented. It exists in community use and is reported to write asynchronously. Probed in the experiment below. | needs-live-test |

### Q3. CEP ↔ ExtendScript bridge on 17.5

| Topic | Finding | Label |
|---|---|---|
| `evalScript(code, cb)` | Asynchronous to the panel: the result arrives in a callback, **as a string**. It runs on AE's **main thread**, so long JSX freezes AE and the panel. Adobe advises splitting work "into small parts". On an exception, `cb` receives `"EvalScript error."`. Calls queue behind each other, so one pending call (for example a JSX modal) stalls the ones after it. | documented (S1) + community (S16) |
| JSON in ExtendScript | **No native JSON**; Adobe staff state it was never supported. A `JSON` object seen at runtime is usually injected by another panel's global. **Bundle json2.js** (load it via the manifest `<ScriptPath>` or `$.evalFile`) and return `JSON.stringify(...)` from every entry point. | documented-by-staff (S15) |
| JSX → panel events | Use `new ExternalObject("lib:PlugPlugExternalObject")`, then `new CSXSEvent()` with `.type`, `.data` and `.dispatch()`. The panel listens with `csInterface.addEventListener`. S1 lists PS, AI, PPro and Audition; the DLL ships in this AE [measured]. Use it for progress from long JSX loops. | documented (S1) + needs-live-test for AE |
| Standard host events | S1's event table has **no AEFT column**. `com.adobe.csxs.events.ApplicationActivate` (for `<StartOn>`) and `applicationBeforeQuit` must be tested on 17.5. Do not depend on `documentAfterActivate` or `documentAfterSave` in AE. Instead, poll cheaply from the panel, for example `app.project.file` and `app.project.revision` (`dirty` exists in 17.5 but is undocumented, S5). | inferred / needs-live-test |
| Panel persistence | A panel "is re-opened at start-up if open at shutdown" (it is part of the workspace). Each open is a **fresh page load**, so keep state in `localStorage` or a JSON file under `%APPDATA%`, never in JS memory. | documented (S1) |
| Keyboard focus | By default, key events go to the host unless a text input has focus. `registerKeyEventsInterest` claims keys for the panel (S1). Known bug **CEP-1889**: "Once focus leaves a CEP panel, it is not correctly returned". A focus-return trick (blur the input, then `evalScript("app.activate()")`) is unverified in 17.5. Keep text inputs minimal and blur them after submit. | documented (S1, S17) + needs-live-test |
| Talking to a local worker | Ranked: **(1) Node `child_process.spawn` in mixed context** (CEP's Node 12) launching the system Node 22 or Python worker, with newline-delimited JSON over stdio. You get lifecycle, logs and cancel for free. **(2) A localhost HTTP/WebSocket** server in the worker, for external clients such as Claude or a CLI that also need to talk to the panel. Bind to 127.0.0.1 only, on a random port, with a token in a file. **(3) A file queue**: the only option for ScriptUI-only or `-r` callers; slow and simple. | inferred |
| Cancel | `child.kill()` on Windows ends only the direct process. Use `taskkill /PID <pid> /T /F` for the whole tree. The worker should also exit when its parent PID (`CEPHtmlEngine.exe`) disappears, because a panel reload or AE crash orphans children. JSX itself is **not cancellable** from the panel once running, apart from the user pressing Esc (S3). So split long JSX into batches driven from the panel and check a cancel flag between batches. | documented (S3) + inferred |
| `window.cep.process.createProcess` | A CEP-native process API exists (S1). Node is the better choice here. | documented |

### Q4. ExtendScript API coverage on 17.5

| Need | 17.5 status | Label |
|---|---|---|
| Precompose | `comp.layers.precompose(indices, name, moveAllAttributes)`. `false` ("Leave all attributes") is allowed **only for a single layer**. It returns the new CompItem; find the new layer by `layer.source === newComp`. | documented (S7) |
| Null / adjustment layers | `layers.addNull([dur])`. Adjustment layer: `addSolid(color,name,w,h,par[,dur])`, then `.adjustmentLayer = true`. | documented (S7, S9) |
| Undo groups | `app.beginUndoGroup(name)` / `endUndoGroup()`. Groups nest (inner names are ignored). A stray `endUndoGroup` errors. Always use `try{…}finally{app.endUndoGroup()}`, otherwise later actions merge into an open group. | documented (S4) + inferred |
| Markers | Layer: `layer.marker` / `property("ADBE Marker")`. **Comp markers: `CompItem.markerProperty` (since 14.0), available.** `MarkerValue.label` and `.protectedRegion` (16.0) are available. | documented (S2, S8) |
| applyPreset / .ffx | `layer.applyPreset(File)` applies to the **selected** layers of the comp (or to a new solid if none are selected), so set `layer.selected` first. **There is no scripting API to author or save an .ffx**: the binary format is undocumented and the Save Animation Preset menu command opens a dialog. Ship hand-made .ffx files, or reproduce presets as JSX recipes (effects plus property values), which are diffable and versionable. | documented (S8) + inferred |
| Import | `app.project.importFile(new ImportOptions(file))` with `importAs` (`FOOTAGE`, `COMP`, `COMP_CROPPED_LAYERS`, `PROJECT`), `.sequence`, `.forceAlphabetical`, `canImportAs()`. Importing an .aep assigns **new item IDs** (S6). | documented (S5, S6) |
| Reduced donor project | `app.project.reduceProject([items])` is the same as File > Reduce Project and **mutates the open project**. Safe sequence: `save()` the user project → `save(File(tmp))` → reduce → `save(donor.aep)` → `app.open(original)`. This has data-loss risk if any step fails mid-way, so guard it and verify the paths first. | documented (S5) + inferred |
| Collect Files | **No scripting API.** `executeCommand(findMenuCommandId(...))` would open the Collect Files **modal**, which is unusable unattended, and `findMenuCommandId` is "not reliable across different language packages". Write your own collect: walk the FootageItems, `File.copy`, then `FootageItem.replace(newFile)`. | documented (S4) + inferred |
| Essential Properties | **Absent in 17.5.** The feature and its match name arrive in 18.0; `essentialPropertySource` in 22.0. The older Essential Graphics/MOGRT controller APIs exist (15.0 and 16.1: `addToMotionGraphicsTemplate`, `addToMotionGraphicsTemplateAs`). | documented (S2) |
| Expressions and Source Text | `prop.expression` read/write (when `canSetExpression`), `expressionEnabled`, `expressionError`. Source Text: `layer.property("ADBE Text Properties").property("ADBE Text Document")`, `setValue(TextDocument or string)`. Fonts are by PostScript name string only; `fontObject` is 24.0+. | documented (S10, S2) |
| Item identity | `Item.id` is "persistent" across save and reload, but **re-assigned on import into another project**. `project.itemByID` exists (13.0+). **`Layer.id` and `project.layerByID` are 22.0+, so layers have no stable ID on 17.5.** Tag layers yourself, for example with a UUID in `layer.comment` (S8) plus a fallback on `(comp.id, name, index)`. | documented (S6, S5, S2) |
| Roto Brush / Refine Edge | The Roto Brush & Refine Edge effect (RB2 in 17.5) can probably be added and its parameters read. **Strokes, propagation and Freeze have no API**: Freeze is a UI progress dialog [measured strings]. Refine Soft or Hard Matte parameters are ordinary effect properties. | inferred / needs-live-test |
| Frame blending | `AVLayer.frameBlendingType` read/write (`FRAME_MIX`, `PIXEL_MOTION`, `NO_FRAME_BLEND`); the comp's `frameBlending` switch must also be on to see it. | documented (S9) |
| Timewarp / Twixtor 7 | They are effect property groups, so parameters are addressable by name or matchName after `addProperty(matchName)`. Get match names from `app.effects` at runtime. Twixtor may show a licence or registration UI, so treat its first application as a possible modal. | inferred / needs-live-test |
| Time remap | `canSetTimeRemapEnabled`, then `timeRemapEnabled = true`, then keyframe `property("ADBE Time Remapping")`. It is false for stills and solids. | documented (S9) |
| Track mattes | 17.5 has only the legacy `trackMatteType`, with the matte layer directly above. `setTrackMatte` (any layer) is 23.0+. | documented (S9, S2) |

### Q5. Known 17.5 pitfalls: features a wish list may assume that arrive later

| Feature | First version | Source |
|---|---|---|
| Essential Properties, media replacement, `alternateSource`, layer `addToMotionGraphicsTemplate` | 18.0 | S2 |
| `Layer.id`, `project.layerByID`, `essentialPropertySource`, `app.setMultiFrameRenderingConfig`, Multi-Frame Rendering (and so no aerender `-mfr`) | 22.0 | S2, S22 |
| `Layer.doSceneEditDetection` | 22.3 | S2 |
| Keyframe labels (`keyLabel`, `setLabelAtKey`) | 22.6 | S2 |
| Any-layer track matte (`setTrackMatte`) | 23.0 | S2 |
| Fonts API, `TextDocument.fontObject`, paragraph and box text properties | 24.0–24.6 | S2 |
| `ThreeDModelLayer` | 24.4 | S2 |
| Next-Gen Roto Brush 3 | about 24.x (from help page dates; exact version not confirmed) | S20 |
| `app.restart()` | 25.4 | S2 |
| `Property.valueText` / `propertyParameters` (read dropdown items) | 26.0 (17.0.1 has `isDropdownEffect` and `setPropertyParameters` only) | S2 |
| Object Matte | 26.2 (April 2026) | S19 |
| Parametric meshes; layer-input-stage APIs | 26.3; 26.5 | S2 |
| UXP | 27.1 beta (2026-11-17) | S11 |
| Native MCP / local agent integration | announced for "early 2027"; no version support stated | S21 |
| Native `JSON` in ExtendScript | **never**; always polyfill | S15 |

The VS Code ExtendScript Debugger or ESTK attaching to 17.5 on this Windows build is unverified.

## Unresolved limitations

1. **No stable layer identity** on 17.5. A comment-tag scheme can be wiped by the user or lost in copy/paste, which may or may not keep `comment` (needs-live-test).
2. **No modal-dialog query.** Detection is heuristic only (heartbeat timeout plus Win32 window enumeration).
3. **JSX cannot be pre-empted.** Long operations must be batched from the panel side.
4. **Collect Files and .ffx authoring** have no API. Both need our own implementations or hand-made assets.
5. **Reduced-project export mutates the live project.** There is no in-memory "export subset" API. A second headless instance (`-m`, `-noui`) is memory-heavy at 16 GB, and `-noui` is unreliable.
6. **Roto Brush strokes, propagation and freeze** are not scriptable on 17.5.
7. Which CSXS host events AE 17.5 actually fires is not documented.
8. Keyboard focus return (CEP-1889) has no documented fix.
9. The aerender PNG output-module template and `saveFrameToPng` behaviour on 17.5 are unverified.

## One practical experiment for the lead (live AE 17.5)

**Preconditions**

- Open AE 17.5 with a **new, empty, unsaved project**. The script aborts if the project has items.
- Close any dialogs.
- Run it via File > Scripts > Run Script File, **or** from PowerShell:
  `& "C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\AfterFX.exe" -r "D:\Web-Projects\Ae Essentials plugin\docs\research\probe_a.jsx"`
  This second route also tests `-r`: time how long until `probe_a.done` appears.

Save the code below as `probe_a.jsx`. It shows no alerts and writes `probe_a.json` next to itself. Afterwards, close the project without saving, or use Edit > Undo "probe_a".

```javascript
// probe_a.jsx - AE 17.5 capability probe. ES3 only, no JSON dependency, no alerts.
(function () {
    var here = File($.fileName).parent;
    var R = {};
    function ser(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v;
        if (t === "number" || t === "boolean") return String(v);
        if (t === "string") return '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n") + '"';
        var i, a = [];
        if (v instanceof Array) { for (i = 0; i < v.length; i++) a.push(ser(v[i])); return "[" + a.join(",") + "]"; }
        for (i in v) if (v.hasOwnProperty(i)) a.push(ser(i) + ":" + ser(v[i]));
        return "{" + a.join(",") + "}";
    }
    function step(name, fn) { try { R[name] = fn(); } catch (e) { R[name] = "ERR: " + e.toString() + " @line " + e.line; } }
    function writeOut() {
        var f = File(here.fsName + "/probe_a.json"); f.encoding = "UTF-8"; f.open("w"); f.write(ser(R)); f.close();
        var d = File(here.fsName + "/probe_a.done"); d.open("w"); d.write(String(new Date())); d.close();
    }
    var t0 = new Date().getTime();
    step("env", function () { return { version: app.version, build: app.buildNumber, es: $.version, jsonType: typeof JSON,
        dirtyType: typeof app.project.dirty, layerByIDType: typeof app.project.layerByID,
        mfrType: typeof app.setMultiFrameRenderingConfig, numItems: app.project.numItems,
        exprEngine: app.project.expressionEngine }; });
    if (app.project.numItems > 0) { R.aborted = "project not empty"; writeOut(); return; }

    app.beginSuppressDialogs();
    app.beginUndoGroup("probe_a");
    try {
        var comp = app.project.items.addComp("probe_comp", 1920, 1080, 1, 5, 30);
        var A = comp.layers.addSolid([1, 0, 0], "A", 1920, 1080, 1);
        A.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2");
        A.property("ADBE Transform Group").property("ADBE Opacity").setValueAtTime(0, 0);
        A.property("ADBE Transform Group").property("ADBE Opacity").setValueAtTime(1, 100);
        var B = comp.layers.addSolid([0, 1, 0], "B", 1920, 1080, 1);
        var N = comp.layers.addNull(); N.name = "N";
        var ADJ = comp.layers.addSolid([1, 1, 1], "ADJ", 1920, 1080, 1);
        step("adjustment", function () { ADJ.adjustmentLayer = true; return ADJ.adjustmentLayer; });
        step("layerIdType", function () { return typeof A.id; });
        step("setTrackMatteType", function () { return typeof A.setTrackMatte; });
        step("layerComment", function () { A.comment = "uuid:probe-A"; return A.comment; });

        // Precompose: leave attributes (single layer) and the expected two-layer failure
        step("precomposeLeave", function () {
            var pc = comp.layers.precompose([comp.layer("A").index], "pc_leave", false), outer = null, i;
            for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).source === pc) outer = comp.layer(i);
            return { outerName: outer.name, outerIndex: outer.index, outerEffects: outer.property("ADBE Effect Parade").numProperties,
                outerOpacityKeys: outer.property("ADBE Transform Group").property("ADBE Opacity").numKeys,
                outerComment: outer.comment, innerEffects: pc.layer(1).property("ADBE Effect Parade").numProperties,
                innerComment: pc.layer(1).comment };
        });
        step("precomposeLeaveTwoLayers", function () { comp.layers.precompose([comp.layer("B").index, comp.layer("N").index], "pc_bad", false); return "no error"; });
        step("precomposeMoveAll", function () { var pc = comp.layers.precompose([comp.layer("B").index, comp.layer("N").index], "pc_all", true); return pc.numLayers; });

        // Markers on comp and layer
        step("compMarker", function () { var mv = new MarkerValue("comp marker"); mv.duration = 0.5; mv.label = 3;
            comp.markerProperty.setValueAtTime(1, mv); var k = comp.markerProperty.keyValue(1);
            return { n: comp.markerProperty.numKeys, c: k.comment, d: k.duration, l: k.label }; });
        step("layerMarker", function () { var L = comp.layer("ADJ"); L.marker.setValueAtTime(2, new MarkerValue("layer marker"));
            return { n: L.marker.numKeys, c: L.marker.keyValue(1).comment }; });

        // Item identity
        step("itemId", function () { return { id: comp.id, roundTrip: app.project.itemByID(comp.id).name }; });

        // Source Text expression read/write
        step("textExpr", function () { var T = comp.layers.addText("hello");
            var st = T.property("ADBE Text Properties").property("ADBE Text Document");
            st.expression = '"expr " + Math.round(time*10)/10;';
            return { can: st.canSetExpression, err: st.expressionError, at1: st.valueAtTime(1, false).text, font: st.value.font }; });

        // Time remap and frame blending on the precomp layer
        step("timeRemapFrameBlend", function () { var i, L = null;
            for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).source && comp.layer(i).source.name === "pc_all") L = comp.layer(i);
            var can = L.canSetTimeRemapEnabled; L.timeRemapEnabled = true;
            var tr = L.property("ADBE Time Remapping"); tr.setValueAtTime(2, 0.5);
            L.frameBlendingType = FrameBlendingType.PIXEL_MOTION; comp.frameBlending = true;
            return { can: can, keys: tr.numKeys, fb: L.frameBlendingType == FrameBlendingType.PIXEL_MOTION, solidCan: comp.layer("ADJ").canSetTimeRemapEnabled }; });

        // Effect match names for the retime and roto family (read only: nothing third-party is applied)
        step("effects", function () { var out = [], i, e, re = /twixtor|timewarp|roto|refine|pixel motion|re:vision/i;
            for (i = 0; i < app.effects.length; i++) { e = app.effects[i];
                if (re.test(e.displayName) || re.test(e.matchName) || re.test(e.category)) out.push(e.displayName + " | " + e.matchName + " | " + e.category); }
            return out; });
        step("timewarpProps", function () { var L = comp.layer("ADJ"), fx = L.property("ADBE Effect Parade").addProperty("ADBE Timewarp"), p = [], i;
            for (i = 1; i <= fx.numProperties; i++) p.push(fx.property(i).name + " | " + fx.property(i).matchName); return p; });

        // Undocumented single-frame export
        step("saveFrameToPng", function () { if (typeof comp.saveFrameToPng !== "function") return "absent";
            var f = File(here.fsName + "/probe_a_frame.png"); comp.saveFrameToPng(1, f); $.sleep(3000); return { exists: f.exists }; });

        // Undo-group nesting does not throw
        step("nestedUndo", function () { app.beginUndoGroup("inner"); app.endUndoGroup(); return "ok"; });
    } finally {
        app.endUndoGroup();
        app.endSuppressDialogs(false);
    }
    R.ms = new Date().getTime() - t0;
    step("dirtyAfter", function () { return app.project.dirty; });
    writeOut();
})();
```

**What to read in `probe_a.json`**

| Key | What it settles |
|---|---|
| `env.jsonType` | Expected `"undefined"`, which confirms that json2 is needed. |
| `layerIdType` | Expected `"undefined"`. |
| `precomposeLeave` | Whether effects, keys and the comment stay on the outer layer. |
| `precomposeLeaveTwoLayers` | Expected to be `ERR`. |
| `compMarker.l` | Expected `3`. |
| `textExpr.at1` | Expected `"expr 1"`. |
| `effects` | The real match names for Timewarp, Twixtor and Roto Brush on this machine. |
| `saveFrameToPng` | Whether an in-process still export works. |
| `.done` file timing | Whether `-r` returned before the script finished. |

As a second, optional step: while a modal is open in AE (for example File > Project Settings), run the same `-r` command and note what appears. That shows how a blocked AE looks to an external caller.

## Recommendation

1. **Host:** a CEP 10 panel. Manifest: `AEFT [17.0,99.9]`, CSXS 9.0 minimum, `--enable-nodejs --mixed-context`, Panel type. UI transpiled to about ES2018 for Chromium 74.
2. **Host-mutation layer:** plain ES3 `.jsx` modules with json2.js. Every entry point is `try/finally` with undo group and suppressed dialogs, and returns a JSON string. No alerts. Batched operations so the panel can cancel between batches. JSX → panel progress through `CSXSEvent`, verified live first.
3. **Compute:** an external Node 22 or Python 3.13 worker, spawned by the panel through `child_process`, speaking NDJSON over stdio. Kill it with `taskkill /T /F`, and it exits on its own when the parent PID dies. External agents reach AE **through the panel**: a localhost port bound to 127.0.0.1 with a token file, or a file queue it watches. `AfterFX.exe -r` plus a file drop is a fallback only, because it returns at once, restores the window, and fails on modals.
4. **Fidelity checks:** aerender in a **separate instance** on a **saved snapshot** .aep, with single-frame `-s/-e`, still output and `-log`. No `-mfr` on 17.5. Watch memory at 16 GB.
5. **Identity:** `Item.id` for items. A UUID in `layer.comment` for layers, since `Layer.id` needs 22.0+.
6. **Migrate only when:** the owner upgrades to an AE where UXP is GA and covers the used APIs, CEP default-off approaches (December 2028), or the panel needs a feature listed in Q5. Most of those just need AE 18 or later (Essential Properties), 22 or later (`Layer.id`, MFR) or 23 or later (`setTrackMatte`), all still CEP-capable. Upgrading AE fixes more than changing surface does.
