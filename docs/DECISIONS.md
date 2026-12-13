# Implementation and decision log

Newest entries at the bottom. Machine: Windows 11 Pro 26300, i5-12400F, 16 GB RAM, RTX 3060 12 GB. Host: After Effects 2020 **17.5x40** (the only AE installed).

## Architecture decision (2026-12-12)
**Chosen: one CEP 10 panel + ExtendScript host + local worker processes.** Tested build: AE 17.5x40, CEP 10 (Chromium 74, Node 12.3.1).

| Surface | Result on this machine | Verdict |
|---|---|---|
| CEP panel + ExtendScript | Docked/floated, reopened, read selection and exact frame at 23.976 fps, created and undid layers, spawned and cancelled workers | **Chosen** |
| ScriptUI panel only | Would work for layer actions; no canvas (waveform, matte clicks), no process spawning | Rejected: cannot host beats/matte UI |
| UXP | Not available in 17.5 (public beta only in AE Beta 27.1) | Not possible here |
| Native AEGP/effect (C++ SDK) | Not needed by any requirement so far; highest install and maintenance cost | Rejected |
| Companion workers (Python) | Needed for audio, cadence and matte compute off the UI thread | **Used**, behind the panel |

**Migrate when:** you move to an AE version where UXP is out of beta and covers these APIs, or when Adobe switches CEP off by default (announced for December 2028).

## Spike results (live AE 17.5x40)
- `AfterFX.exe -r <script>` targets the running instance but **fails silently when the path contains spaces**; the harness uses a stub in `%TEMP%`. The Home screen is modal and blocks scripts until closed.
- Native `JSON` exists in this build's ExtendScript. `Project.dirty` does **not** (so unsaved edits cannot be detected; shelf copy offers an explicit "Save project first").
- `app.project.activeItem` becomes null while the panel has focus; the host falls back to the comp last active in the timeline.
- Importing a project (`importFile` of an .aep) **cannot be undone** with Edit > Undo, and calling it inside an undo group raises "Undo group mismatch". Shelf paste therefore has its own "Remove this paste" command.
- Reserved words (`package`) are illegal as property names in ExtendScript; the harness now turns load errors into a result file instead of a blocking dialog.
- CEP 10's Chromium ignores flex `gap`; the mixed Node context hides UMD exports unless `module` is masked while those files load.
- Roto Brush strokes, propagation and freeze are not scriptable; Twixtor 7 (`Twixtor 45`) and Roto Brush (`ADBE Samurai`) can be added by script.

## Choices
- **One registry** (`panel/js/registry.js`) feeds buttons, palette, recipes, the MCP server and the bridge allowlist. Host objects never cross the boundary; commands carry a selection `revision` and re-resolve targets.
- **Undo:** every mutating host command is one undo group. Before its first change a command makes a self-cancelling guard change (adds and removes a folder), so the group is never empty; a failure after that is rolled back with one Undo that can only hit our own group. (The first version could undo the editor's previous step when a command failed before changing anything; found by the independent review.) Exception: shelf paste, which cannot be undone by AE and is reversed by a receipt.
- **Recipes** may only contain 12 layer-level commands; project-level commands and Undo are refused as steps.
- **Markers:** at most 1,500 per commit (AE 17.5 used more than 12 GB of RAM adding 5,000 from a script).
- **Keyframe verification tolerance** fixed before testing: pixels 0.05, degrees/percent 0.001, colour/generic 0.0001. Pixels is looser than the collinearity test because AE's spatial path evaluation moved a mid-frame sample by 0.011 px after removing a provably collinear key.
- **Beats:** own DSP tracker (worker/beats) is the default; librosa's tracker failed the strict click fixtures. Analysis reads the layer's *source audio*; time-remapped or nested audio is refused with instructions rather than guessed.
- **Matte:** SAM 2.1 base+ for the final, tiny for labelled previews, ViTMatte-small for soft alpha (weights trained on research-only data: fine for personal use, flagged for distribution).
- **Data location:** `Documents\AEWorkbench` (survives uninstall). Models and venvs live under `worker\` on D:.
- **Downloads approved by the owner on 2026-12-12:** PyTorch cu130, SAM 2.1 weights, ViTMatte-small (about 2.7 GB, sha256 recorded in the install log).

## Version 2 findings (live AE 17.5x40)
- A test script that closes or replaces the project while a frame save is still pending makes After Effects raise "internal verification failure {no current context}" a little later. `saveFrameToPng` on a just-created 4K comp can take longer than 15 s; the command now reports "still rendering" instead of failing, and the tile self-test skips it.
- A harness script that closes and replaces the project (e.g. `ui_scene.jsx`) is followed by AE's "internal verification failure {no current context}" dialog even when the Workbench panel makes no calls at all (checked with polling paused and every host call logged). Not caused by the panel; seen only after `-r` scripts that swap projects, never after opening a project from the menu or Explorer. Dismiss it before clicking through.
- The panel stops polling while the harness runs a script (flag file `Documents\AEWorkbench\cache\HARNESS`).
- `app.executeCommand(16)` (Undo) does nothing right after a `-r` script has replaced the project until After Effects receives a click; in normal use (user clicking in the app) it works. The tile self-test must be started after one click in After Effects.
- `layer.canSetCollapseTransformation` must be checked; text layers refuse the switch.
- `copyToComp` inserts above the target comp's selected layer: clear the target selection before pasting.
- Twixtor on this PC: Twixtor Pro and Twixtor Lite (Speed % matchNames `Twixtor 45-0005`, `Twixtor 45 Lite-0005`); found by the name "Speed %" at run time for other builds.
- Layer stretch scales in and out points around startTime.
- Matte on a precomp: the panel starts `saveFrameToPng` for 6 frames per host call and waits for the files in Node (waiting inside the script was unreliable because 17.5 writes after the script returns), packs them into lossless FFV1/MKV and gives that to the worker. MKV reports no per-stream frame count or duration, so the panel passes the count it rendered.
- Importing footage inside an undo group is fine and undoable; only importing an `.aep` project breaks the group ("Undo group mismatch").
- AI slow motion uses rife-ncnn-vulkan (Vulkan, no Python deps) and writes ProRes 422 HQ; AE Pixel Motion scored 24.3 dB vs RIFE 36.6 dB on a withheld frame (docs/research/n-interp.md).
- Chromium 74: a native double-click also fires two clicks, so opening the large preview is delayed 260 ms to keep double-click-to-apply from moving the grid.
- Other quirks (copyToComp with parents, inPoint/outPoint order, Time Remap keys, shape group references): end of [research/j-host-v2.md](research/j-host-v2.md).

## Blocked or carried forward
- One research subagent (competitive matrix and the two reference videos) was refused by the permission system; that research is done in-session instead.
