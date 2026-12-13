# AE Workbench

A personal editing panel for After Effects 2020 (17.5) on Windows 11: over 100 one-click tools in 14 colour-coded sections, preset libraries with live previews (64 animations, 23 text animations, 20 expressions, 76 effect looks, 26 gradients, 15 palettes), a cross-project shelf, beat markers you can correct before committing, keyframe/cadence/retime diagnostics, a local subject matte, offline suggestions, folder workspaces and a live system monitor. Everything core works with the network disconnected.

Status of every workflow, what was actually tested and what is still assisted: **[docs/STATUS.md](docs/STATUS.md)**. Test evidence: **[docs/TEST-REPORT.md](docs/TEST-REPORT.md)**.

## Install, update, uninstall
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```
Then restart After Effects and open **Window > Extensions > AE Workbench**. Dock it like any panel; AE reopens it on the next launch. Re-run the same command after pulling changes (the panel is a link to this folder, so most updates only need the panel closed and reopened).

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1
```
Uninstall removes only the panel link. Your shelf, presets and settings stay in `Documents\AEWorkbench`. Add `-RemoveData` to delete those too. Rollback: `git checkout <earlier commit>` and reopen the panel.

Requirements already present on this PC: After Effects 2020, CEP debug mode (unsigned panel), Python 3.13 + `uv`, Node 22, ffmpeg. Heavy tools use their own environments under `worker\` (`.venv-beats`, `.venv-cadence`, `.venv-matte`); models are in `worker\models` (about 0.6 GB) and the matte environment is about 5 GB.

## What is in the panel
The icon rail on the left (a strip across the top when the panel is docked narrow) switches between sections. **Ctrl+K** searches every tool and every preset. Hover any control for what it does. Every change is one Ctrl+Z.

| Section | What it holds |
|---|---|
| Layers | Null, adjustment, solid, background, text, camera, light, shapes; parent to null; switches; select by type; label colours; rigs (orbit ring, fake 3D depth, glass card, follow path, split masks, luma matte, precompose each) |
| Transform | Live position / scale / rotation / opacity / anchor fields that follow the selection, three clipboard slots, anchor and align grids, fit, flip, distribute, reset |
| Motion | 64 animation presets with animated tiles (hover plays, click opens the large preview, double-click applies); **Keyframe curves**: 76 curves in 10 categories (Flow-style), big draggable editor, favourites, recents, your own folders, import/export and paste of "x1, y1, x2, y2" lists, apply to both sides / into key / out of key, read from keys, speed and influence readout; 20 expressions with sliders |
| Time | Sequence, trim, split, loop, freeze, reverse, beat markers; **Duplicate frame remover** (accuracy, small movements, fast mode, Remove KF); **Smooth slow motion** with Twixtor / Twixtor Pro when installed or AE Pixel Motion, plus 7 speed-ramp presets; **AI slow motion**: local RIFE frame interpolation on your GPU, 2×/4×/8× |
| FX | 76 looks with **real After Effects renders** as previews (hover plays, Before/After in the large view, or *Render preview from my comp*), your saved presets and .ffx files, an effects manager (turn off or delete every instance of an effect in the comp or project) |
| Text | 23 text animations by character, word or line, number counter, subtitles from an .srt file, font replacer, case, split |
| Color | Colour apply and read-back, 15 palettes, 26 gradients, randomise colours |
| Shapes | New shapes, controls for the selected shape layer (stroke, fill, trim paths, dashes), operators |
| Comps | Navigator, new comp sizes, resize, crop, save frame, **True duplicate** (nested comps copied too), reference viewer; **My outros**: save your own outro comps with a rendered preview, then add one to the end of any edit in any project |
| Project | Paste image from the clipboard, organise, unused footage, save +1, purge memory; the shelf: any number of comps, selected layers, or the **whole timeline** of a comp, pasted into another project |
| Matte, Ideas, Folders, Stats | Subject matte on a footage or precomp layer (a precomp is rendered at full size first), offline suggestions, Explorer folder workspaces, working time and system monitor |

**Is this a plugin or a script?** It is a panel extension, the same kind of plugin as the commercial toolbars it was compared against (an HTML panel driving After Effects through its scripting engine). A native C++ plugin (`.aex`) is only needed for new pixel effects, which this tool does not add; it drives the effects you already have. What it does not have yet is a signed one-click installer (`.zxp`).

## First edit: a five-minute walkthrough
The steps below name the older tab layout; the same tools now live in the sections above (Shelf is in Project, Beats in Time, keyframe checks in Motion and Time).

1. **Folders tab → Open.** Your folder set opens as tabs in one Explorer window. Edit the example set or add your own; order is tab order.
2. Open a comp. The top row (**Null, Adjustment, Precompose**) acts on the selection. With nothing selected, Null and Adjustment span the whole comp; with layers selected they sit just above the topmost one and span the selection. Each is one Ctrl+Z.
3. **Ctrl+K** (with the panel focused) opens the action search. Type `pre`, `beat`, `roto`… Enter runs it, **Shift+Enter** pins or unpins it. Right-click a pinned button to unpin. Greyed actions say what selection they need.
4. **Shelf tab.** Open last week's project, select the title comp, **Copy comp** (tick *Portable* to carry the media along). Open today's project, **Paste**. If the package needs an effect or media you do not have here, you are asked before anything is imported. **Duplicate independently** clones a comp with all its nested comps so edits to the copy never touch the original.
5. **Beats tab.** Select the music layer, **Analyze**. Click the waveform to add or remove a beat, Shift-click to select one and nudge it by a frame, use ½ / ×2 / Phase if the tempo was read at half or double. **Audition** plays it with a click on every beat. **Commit markers** shows exactly what will be added before it does it.
6. **Motion tab.** Three separate checks: redundant keyframes, repeated source frames, retime artifacts. Plus "Is it just the preview?".
7. **Matte tab.** Select the shot, **Load frame**, click the subject (Alt-click marks background), **Preview**, then **Make final matte** and **Attach**.
8. **Ideas tab.** Type what you want ("make the reveal punchier") and get up to three suggestions that only use effects you have. **Try it**, then **Keep** or **Revert**.
9. The strip at the bottom is the **System** monitor; click it for details, ❚❚ pauses it.

## Things that behave differently from what you might expect
- **Undoing a shelf paste:** AE 2020 cannot undo a project import with Ctrl+Z. Use **Remove this paste** at the top of the Shelf tab.
- **Shelf copies come from the saved project file.** Leave *Save project first* ticked, or the copy is the last saved version.
- **Beat analysis reads the layer's own audio file.** A time-remapped or nested-comp music layer is refused with instructions (render the mix to WAV and analyse that).
- **Native Roto Brush is guided, not automatic.** AE 2020 does not let scripts paint or propagate. The Matte tab's own path is the automatic one.
- **Purge memory clears After Effects' undo history.** The button asks twice.
- **Font replacement cannot check that a font is installed** (After Effects 2020 cannot list fonts). If the font is missing the change is refused and rolled back.
- **Gradients are two-colour** (the built-in Gradient Ramp); extra stops in a library gradient are dropped and the result says so.
- **Look previews** are real After Effects renders on a sample scene; the 3 looks whose effects are not installed here show no preview. *Use my frame* falls back to a drawn approximation, marked as such.
- **Folder sets have no limit**: a 12-folder set opened as 12 tabs in one Explorer window.
- **AI slow motion** needs the RIFE engine (430 MB, downloaded once from its official GitHub release when you click Download in the panel). Results are ProRes files in `Documents\AEWorkbench\jobs`; delete old ones yourself.
- **Files that exist only in OneDrive's cloud** (not downloaded) cannot be read by AE or ffmpeg. Make them available offline first.

## Optional: let Claude drive it (local MCP)
The panel exposes seven allow-listed commands over a local connection (inspect selection, detect beats, preview/commit/list markers, list/apply presets). No scripts, shell or file access are exposed; a preset applied through it can only run the 12 layer-level recipe steps. Setup and teardown: [mcp/README.md](mcp/README.md). The project already contains `.mcp.json`; Claude Code asks once to approve it. The control channel is local, but Claude itself still runs in the cloud.

## Data, cache and privacy
| What | Where |
|---|---|
| Settings, pins, suggestion history (only if you opt in) | `Documents\AEWorkbench\settings.json` |
| Presets and imported .ffx files | `Documents\AEWorkbench\presets\` |
| Shelf packages | `Documents\AEWorkbench\shelf\` |
| Folder sets | `Documents\AEWorkbench\folders.json` |
| Job scratch and decode cache (safe to delete) | `Documents\AEWorkbench\jobs\`, `cache\` |
| Error log | `Documents\AEWorkbench\logs\panel-errors.log` |

System monitor → *Measure cache* / *Clear expendable cache* manages the scratch folders; presets, shelf and settings are never touched by cleanup. Nothing is uploaded anywhere. Footage and audio never leave this PC.

## For development
```powershell
python worker\beats\fixtures.py; python worker\cadence\fixtures.py; python worker\cadence\retime_source.py   # regenerate test media (not stored in the repo)
node harness\run-all.js            # unit + contract tests (no After Effects needed)
powershell -File harness\run-test.ps1 t_actions,t_markers_presets,t_dup,t_shelf_a,t_keys_extras,t_recipes   # live tests in a disposable AE project
powershell -File harness\verify.ps1   # one-command check of prerequisites, install and smoke tests, writes a report
```
Layout and interfaces: [docs/CONTRACTS.md](docs/CONTRACTS.md). Decisions and host quirks found: [docs/DECISIONS.md](docs/DECISIONS.md). Third-party notices: [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).
