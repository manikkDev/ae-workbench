# Test and benchmark report

Machine: Windows 11 Pro 26300, i5-12400F (12 logical processors), 16 GB RAM, RTX 3060 12 GB, After Effects 2020 **17.5x40**. Date: 2026-12-12.
Result classes: **host-verified** (ran in the real installed After Effects), **simulated** (ran outside AE against fixtures or a fake), **failed**, **blocked**.

How to re-run: `node harness\run-all.js` (offline), `powershell -File harness\run-test.ps1 <suite>` (live AE, disposable project), `node harness\e2e\*.js` (through the open panel).

## 1. Offline suites (simulated): 8 of 8 pass
| Suite | Result |
|---|---|
| Panel logic: registry, allowlist, arg validation, palette search, beat-grid maths, storage migrations (settings v1→v2, preset library v1→v2), staged writes | 14/14 |
| Keyframe reducer | 26/26 cases; 17,201 between-frame samples identical; ES3 lint clean |
| MCP server contract against a fake panel (stale, precondition, slow, hang, dropped connection, retry-once, serialisation) | 35/35 |
| Recommender | held-out top-3 relevance 20/21 (0.952; pass mark 0.75 set beforehand); 0 compatibility violations over 48 labelled + 2,000 random contexts. Relevance labels are the model's provisional judgments, not the editor's. |
| Beat tracker unit tests | pass |
| Beat tracker strict fixtures | 10/10 (see section 4) |
| Cadence fixtures | 10/10 exact |
| Matte metrics self-test | pass |

## 2. Live After Effects suites (host-verified)
| Suite | Checks | What it proves |
|---|---|---|
| `t_actions` | 44/44 | Null / Adjustment / Precompose with no selection, one layer, several layers; placement, timing range, dimensions, selection afterwards; explicit parent-to-null with locked layer skipped; 3D follow; discontiguous warning; trim; leave-attributes allowed for one layer and refused for two; matte pair kept together; external parent warned; text + camera; locked layers refused with a reason; stale selection refused; **one Undo restores each** |
| `t_markers_presets` | 34/34 | Markers snapped to 23.976 fps frames; two beats on one frame collapse; existing marker kept (skip) or merged with its comment preserved; re-analysis replaces only tagged markers; layer target; locked layer refused; stagger on beats; effect add; **two-step recipe with a missing effect refused before any change; failure in step 2 rolled back completely**; recipe success undone in one step; native .ffx applied; missing .ffx refused |
| `t_dup` | 24/24 | Diamond graph: both branches point at **one** cloned child; expression-only controller comp found and cloned; clone's expression retargeted, original's untouched; locked layer relinked and still locked; edits to the copy leave the original's text and controller unchanged; **one Undo restores item count and references**; dynamically built `comp()` target reported and independence not claimed; two roots share one child clone |
| `t_shelf_a` | 38/38 | Capture leaves the source project file byte-date unchanged; portable copy includes the whole image sequence; no partial package left; existing package not overwritten; unrelated destination with a colliding comp name: collision reported before paste, imported comp renamed and its own references kept, my comp untouched; unrelated donor comp pruned; layer order and relative timing kept; paste at playhead and at original time; pasted text editable; explicit remove-paste restores the project and is itself undoable |
| `t_render_a` + `t_render_b` | 2/2 + 9/9 | Rendered-frame proof, section 3 |
| `t_keys_extras` | 40/40 | Exact removal counts on known redundant linear keys (opacity 3, rotation 1, position 1), **0 changes to hold keys, the eased key and the hold pair**; curve identical between frames; expression reading `numKeys` protects everything; one Undo; retime set/compare (original untouched); even-cadence copy keeps the original layer and audio; matte attach as alpha track matte; anchor move keeps a rotated, scaled layer in place; rename preview; audit; align to title-safe; effects off/on restores exactly; easing preset |
| `t_recipes` | 43 of 45 recipes | Every starter recipe applied to a real layer and undone. The 2 not applied need Red Giant Universe effects that are not installed and were correctly refused. One recipe had an out-of-range value and was fixed. |

Known gap: "no active comp" was not exercised by a live test (the fallback to the last active comp made the old test moot).

## 3. Rendered-frame comparisons (host-verified, 8-bit RGBA, exact match required)
| Comparison | Max channel difference |
|---|---|
| Independent duplicate, clone vs original before any edit | **0** |
| Original after editing the copy's nested title and controller vs original before | **0** |
| Edited clone vs original (must differ) | 204 (22,920 pixels differ; both nested branches show the edit) |
| Shelf, portable package **moved**, original media folder hidden, AE restarted, pasted twice into an unrelated project with a colliding root comp name: paste 1 vs donor | **0** |
| Same, paste 2 vs donor | **0** |

Frames were written with `saveFrameToPng` in the running application. `aerender` could not be used while the AE window is open (it reports that AE is busy), which is recorded as a limitation.

Found and fixed by these tests: AE's own "files are missing" modal during package import (now suppressed and replaced by the paste report); AE refusing the exact media file it had indexed before the folder move (paste now relinks through a fresh copy inside the package and says so).

## 4. Beats
Thresholds were fixed before evaluation: on clean click/offset fixtures every expected beat within ±1 frame with no extras at 24000/1001, 30 and 60 fps; silence commits nothing.

| Measure (synthetic, simulated) | Result |
|---|---|
| Strict fixtures | 10/10 |
| Timing error | median 0.3 ms, p95 0.7 ms |
| Silence, −60 dBFS and −30 dBFS noise | 0 beats |
| 10-minute drift (127.3 BPM, 48 kHz) | −0.003 ms/min; 36 MB peak memory; 5–8 s |
| librosa baseline on the same fixtures | fails every strict fixture at 60 fps (about 18 ms late), 41–43 beats on pure noise |
| mir_eval default (5 s trim) vs whole-window score | trim hides intro errors: 1.000 vs 0.966 and 0.992 on two fixtures; this report scores the whole window |
| Held-out synthetic (click, groove, MP3/AAC, stereo 48 kHz) | F1 1.000, 0 extras |
| Known failures, each fixed by one button | syncopated groove locks to the off-beat (**Phase**); 8th-note hats under ~100 BPM read at double tempo (**½**) |
| Downbeats | labelled "estimated"; wrong on one held-out case |

**Real music (host-verified, one track, not a genre study):** a 45 s excerpt of a slowed-and-reverbed track from the owner's music folder, layer offset 2 s and trimmed 3 s, comp at 23.976 fps. 94 beats, confidence 0.43, tempo read as 189.7 BPM (likely double the felt tempo; the ½ button applies). Committed through the panel in 2.3 s; every marker on an exact frame.
**Rendered sync:** 12 two-frame flashes staggered onto every fourth beat marker, comp rendered with audio, then beats re-detected in the *rendered* audio and flash frames read from the *rendered* video: all 12 within one frame; median 11.8 ms, worst 23.9 ms (one frame = 41.7 ms).
Not done: per-genre scores on annotated real music (no annotated, cleared set was available), and the value of manual correction in numbers.

## 5. MCP and bridge
| Test | Class | Result |
|---|---|---|
| MCP server ↔ fake panel | simulated | 35/35 |
| MCP stdio client → server → live panel → After Effects: inspect, detect downbeats, plan, apply bound to the selection revision, list | host-verified | 23 markers; inspect 24 ms, detect 1.9 s, apply 59 ms |
| Stale selection | host-verified | refused |
| Unknown argument | host-verified | rejected before reaching AE |
| Two concurrent calls | host-verified | serialised; the list saw the 23 markers |
| Retry / re-apply | host-verified | replaces its own 23, adds no duplicates |
| Missing preset name | host-verified | error result, nothing changed |
| Panel closed, bad token, timeout, dropped connection | simulated | clear errors |
| **The actual Claude client** | host-verified | Claude Code (desktop) called the tools itself: section 10. The separate `claude` command-line client is not logged in and was not tested. |

## 6. Folder workspace (host-verified, real Explorer, launched from the panel inside AE)
Five real folders opened as five tabs in order in one new Explorer window; a second click reused that window (still five tabs, order verified). The script's own suite (15/15) also covers spaces, Unicode, duplicates, a missing drive, an unreachable share (each skipped within 1.5 s), an unrelated Explorer window left untouched, focus loss (aborts) and the separate-windows fallback. Not tested: display scaling other than the current one, multiple monitors, and the Explorer option that opens folders as tabs in an existing window (detected, then aborts).

## 7. System monitor (host-verified)
**Readings vs Windows' own counters** (`node harness\sampler_crosscheck.js`: the sampler and `Get-Counter` over the same 31 s window, 2 s interval, 14 samples each, matched counter definitions):

| Reading | Sampler | Windows | Difference |
|---|---|---|---|
| CPU %, Processor Time across all 12 logical processors | 34.5 % | 34.5 % | 0 |
| RAM available | 3.65 GB | 3.66 GB | 0.01 |
| Committed / commit limit | 20.93 / 42.67 GB | 20.93 / 42.67 GB | 0 |
| GPU dedicated memory in use | 1.28 GB | 1.28 GB | 0 |
| GPU 3D engine utilisation | 7.5 % | 7.5 % | 0 |
| AfterFX private bytes / working set | 1.87 / 1.40 GB | 1.87 / 1.40 GB | 0 |
| D: free space | 56.3 GB | 56.3 GB | 0 |

Task Manager itself was not read off the screen; it shows the same "Processor Time" definition since Windows build 26120.3360. "CPU utility" (turbo-weighted, about 1.8× higher here) is shown separately in the detail view. SSD temperature and wear are shown as Unavailable: `Get-StorageReliabilityCounter` needs administrator rights, and no health score is derived from anything.

**Overhead, paired 5-minute idle runs with the panel visible** (`harness\measure-procs.ps1`, CPU as % of the whole machine; this panel's three CEP processes are separated from the 15 belonging to your other extensions):

| Process | Monitor paused | Monitor running | Increment |
|---|---|---|---|
| This panel (3 CEP processes) | 0.013 % | 0.045 % | +0.032 |
| AeSampler.exe | 0.0004 % | 0.029 % | +0.029 |
| **Total added by the monitor** | | | **+0.061 percentage points** (target ≤ 1.0: pass) |
| For scale: your other CEP extensions, idle | 0.88 % | 0.84 % | |
| AfterFX.exe, idle | 0.36 % | 0.31 % | |

| Target | Result |
|---|---|
| Monitor adds ≤ 1 pp average CPU over the panel-idle baseline, 5 min visible idle | **Pass**: +0.061 pp (one paired run; not repeated) |
| Zero recurring disk writes from idle sampling/logging | **Pass**: no file under `Documents\AEWorkbench` was modified during the 5-minute window (the last write was my own pause click 5 s before it began). The "write transfer" counter is non-zero only because it counts the sampler's stdout pipe. |
| Memory | Panel 138 MB private (3 processes) with the monitor paused, 144 MB running; sampler 25–28 MB; no growth in handles (+2 / 0) over 5 minutes |

Memory budgets set from this first measurement: panel ≤ 200 MB private at idle, sampler ≤ 40 MB.

## 8. Performance of the editing path (host-verified)
Same disposable edit each time (`harness\tests\bench_seq.jsx`): a 1280×720, 3 s comp with footage, a blur, a rotating motion-blurred title; 40 one-click commands timed inside After Effects, then the comp rendered three times (first = cold, next two = warm). Three runs per condition. **The matte benchmark was running on the GPU in the background throughout, so absolute times are pessimistic and the cold renders are noisy.**

| Condition | Command median / worst p95 | Cold render (3 runs) | Warm render median (range) |
|---|---|---|---|
| Panel closed | 25 ms / 33 ms | 3.4, 13.3, 3.0 s | 1.43 s (1.34–3.27) |
| Panel open, monitor paused | 26 ms / 34 ms | 3.2, 7.1, 2.8 s | 1.41 s (1.32–1.56) |
| Panel open, monitor running | 27 ms / 37 ms | 3.1, 18.3, 2.6 s | 1.13 s (1.11–1.66) |
| Panel open + a beat-analysis worker looping | 28 ms / 38 ms | 8.3, 4.0, 14.2 s | 1.51 s (1.23–1.83) |

Reading it: the panel and monitor make no measurable difference (differences are inside run-to-run noise); a running CPU worker costs roughly 5–10 % on warm renders. Cold-render outliers (13–18 s) appear in every condition including "panel closed", so they are background contention, not the tool. Worst slowdown attributable to the tool: none measured. Closing the panel left **0** panel processes and **0** sampler processes.

| Target | Result |
|---|---|
| Simple panel controls acknowledge within 100 ms at p95 | **Pass by proxy**: host command p95 ≤ 38 ms in every condition; bridge round trip for `selection.inspect` 23–24 ms. The click-to-status time inside the panel was not instrumented separately. |
| Preview frame time / dropped frames | **Not measured**: AE 17.5 exposes no scriptable RAM-preview timing. Render time is used instead. |
| VRAM, scratch bytes, free-space low point for heavy jobs | VRAM and RAM peaks: section 15. Scratch is estimated and shown before a matte starts (211 MB for the 120-frame 720p test) and refused if free space would fall under estimate + 5 GB; the free-space low point during a job was not logged. |

Direct measurements: command milliseconds, render seconds, process CPU/memory/handles. Estimates: none in this table.

**Memory observation:** After Effects' own working set grew to about 7 GB across the repeated benchmark projects (its frame cache; governed by your AE memory preference, which this tool does not touch).

## 9. Independent review and what changed because of it
A fresh reviewer (subagent, no part in writing the code) attacked the claims in live AE. Full findings: `docs/REVIEW.md`. Its reproduction tests are kept as regression tests (`harness\tests\r_*.jsx`).

| Finding | Severity | Fix | Verified by |
|---|---|---|---|
| A command that failed before making its first real change rolled back **the editor's previous step** (empty undo group) | blocker | Every command now makes a self-cancelling guard change first, so its undo group is never empty; inputs validated before touching | `r_undo` 31/31 live |
| Shelf paste had the same hazard when the package root was not found | blocker | Same guard; undo only if this paste changed something | `r_shelf` 23/23 live |
| "Remove this paste" could delete the editor's own comps moved into the paste folder, layers of theirs using a pasted comp, or a same-named layer | major | Removal now works from a receipt of imported item ids and pasted-layer positions; anything of yours is kept and listed | `r_shelf` live |
| Recipes accepted any host command as a step (including Undo and project-level commands), widening what the MCP preset command could reach | major | Recipes are limited to 12 layer-level commands | `r_modal_recipe_undo` 3/3 live |
| A starter recipe made for solids could be applied to footage | major | Layer-type requirements are checked before applying | code review; not separately re-tested live |
| Anchor/align failed on an audio-only layer | major | Skipped with a reason | `r_undo` live |
| Null/adjustment over a layer lying wholly before time 0 got an empty range | minor | Falls back to the whole comp | `r_precomp` 27/27 live |
| Two same-named comps in one family; escaped quotes in `comp("…")` | minor | Ambiguous names are left alone and reported; escaped names handled | `r_dup` 13/13 live |
| Marker at exactly the comp end accepted; `markers.clear` left a merge tag behind; phantom "restored" from the effects toggle after Ctrl+Z | minor | Fixed | `r_markers` 24/24, `r_undo` live |
| Bridge: non-ASCII split across chunks, replay cache keyed by id only, no own queue | minor | UTF-8 decoding, replay key includes command and args, requests queued | offline MCP suite; not attacked again |
| **Found while running the reviewer's stress test:** committing 5,000 markers at once drove AfterFX past 12 GB of RAM | major | Hard limit of 1,500 markers per commit with a clear message; 500 markers commit in 1.7 s and replace in 5.1 s | `r_markers` live |

Also now proven that was only claimed before: merge keeps a marker's comment, chapter, URL, frame target, cue point, event flag, duration, label and custom parameters; layer marker times are comp times (layer at start 2 s, stretch 50 %); new layers land on exact frame boundaries at 29.97 and 23.976 fps.

**Still not attacked** (reviewer ran out of AE time): keyframe edge cases (separated dimensions, colour, 1 ms spacing, 1,000 keys, mask/text/shape properties), proxies and track mattes pointing at nested comps in duplicate, a 0-byte project inside a shelf package, capture of missing-footage or solid-only comps.

Honest limits of the earlier tests, as the reviewer pointed out: the "one Undo restores" checks compare layer and item counts, not every property; the recipe test checks success and effect count, not each parameter value against its description.

## 10. The actual Claude client (host-verified)
The Claude Code desktop session that built this project picked up the project's `.mcp.json` and was given the `ae_*` tools. As Claude, it then ran the brief's example for real: inspected the selection (comp `T_music`, layer `music_a.wav`), detected downbeats in the work area (23), previewed with the plan tool, applied once bound to the selection revision, and listed the result: **23 markers, first three at 6.089 s, 7.341 s and 8.634 s**. The separate `claude` command-line client on this PC is not logged in and was not tested; to check it after logging in:
`claude -p "Using the ae-workbench tools, inspect the selection and tell me the comp name" --mcp-config .mcp.json`

## 11. Soak: 30 minutes of edit / cancel / idle / reload (host-verified)
`node harness\e2e\soak.js 30`, driven through the live panel with a real music layer. Raw log: `docs/evidence/soak-30min.json`.

| Measure | Result |
|---|---|
| Cycles | 174 (58 full detect → plan → commit edits, 58 analyses started and cancelled mid-job, 58 idle stretches) |
| Panel reloads during the run | 8, each came back and reconnected |
| Hangs or crashes | 0 |
| Leaked worker processes | 0 (the two Python processes counted at the end belonged to the matte benchmark running alongside) |
| Partial outputs left behind after cancel | 0 |
| Duplicate changes on repeat | none: each commit replaced its own 94 markers |
| Memory growth, minute 1 → minute 30 | AfterFX +34 MB private, panel +43 MB (three processes, across 8 reloads), sampler +0.5 MB; handle counts fell slightly |
| Latency through the bridge (median / p95) | inspect 14 / 20 ms; markers.plan 21 / 27 ms; markers.apply (94 markers, replacing 94) 650 / 915 ms; beats.detect on 30 s of audio 1.45 / 1.86 s; cancel acknowledged within 1.09 s |

Found by the soak: a cancelled analysis was reported as "Beat analysis failed". It now says "Cancelled. Nothing was changed."
Not covered by this soak: the matte worker (it was benchmarked separately while this ran) and UI interaction by mouse.

## 12. Cadence and retime
**Cadence classifier (simulated fixtures):** 10/10 deterministic fixtures exact (static shot, held drawings under a pan, 24→60 repeats, VFR, hard cuts, flash, caption over motion, compressed near-duplicates, freeze, threes). On 100 fresh-seed fixture sets with nothing re-tuned: 91 exact; all 9 misses failed safe (dark low-contrast slow motion read as repeats, or one compressed duplicate missed/over-flagged); **zero automatic changes to intentional holds in all 110 runs**. The only automatic change it ever proposes is dropping the repeats of a regular 3:2-style pattern.
**Cadence on real footage (one clip, read-only):** one of the owner's exported vertical shorts (1080×1920, 30 fps, 210 frames) analysed in 1.7 s: 9 cuts and 1 flash found, 36 near-duplicate frames, 24 holds protected, 22 proposals listed for review, **0 automatic changes**. Nobody checked those 9 cuts against the video by eye. No real anime or VFR gameplay clip was available locally (the candidates in OneDrive are cloud-only), so the "uncertain real-shot cases" part of the brief is still open.
**Even-cadence copy (host-verified):** `t_keys_extras`: derived layer with hold time-remap keys, original layer and audio kept, one Undo.

**Retime, withheld frames (host-verified in AE 17.5).** A 60 fps truth clip (640×360, 180 frames, with a thin spinning line, fast crossings, a disocclusion, a flash, a pop-on and a hard cut); every other frame withheld; the 30 fps input placed in a 60 fps comp and rendered with each AE mode. Scores are on the 90 withheld frames only; a "failure" is a frame below the scorer's fixed threshold.

| Method | PSNR | SSIM | Failing frames of 90 | Render time, 180 frames |
|---|---|---|---|---|
| AE, no interpolation (repeats the previous frame) | 22.5 dB | 0.907 | 90 | 3.1 s |
| AE Frame Mix | 24.7 dB | 0.928 | 74 | 6.3 s |
| AE Pixel Motion | 23.6 dB | 0.916 | 74 | 5.9 s |
| ffmpeg `minterpolate` (reference only, not an AE option) | 31.7 dB | 0.970 | 30 | n/a |

Reading it: on this deliberately hard clip Pixel Motion scored **below** Frame Mix: its warps on crossings, the thin line and the cut cost more than Frame Mix's ghosting. That is why the tool keeps "No interpolation" one click away per shot and builds a side-by-side instead of picking for you. Render time and artifact scores are reported separately; nothing here promises warp-free interpolation.
**Not done:** Twixtor was not scored. The tool adds Twixtor to the comparison comp but does not drive its Speed % or vector settings, and its licence state on this PC is unknown. Real gameplay/anime shots were not scored (no higher-frame-rate truth for them).

## 13. Failure and recovery (host-verified unless noted)
| Scenario | Result |
|---|---|
| Worker killed from outside mid-job (beat analysis) | Panel returned an error within the same request, nothing was committed (0 markers), an immediate retry succeeded (94 beats). Message now reads "The analysis process stopped unexpectedly. Nothing was changed". |
| Job cancelled mid-flight, 58 times (soak) | No partial output, no leftover process, next job ran |
| Panel reloaded 8 times during work (soak) | Reconnected each time; settings, pins and tab restored |
| After Effects restarted (5 times tonight) | Panel reopened by itself and reconnected; shelf, presets, folder sets and settings persisted |
| Command fails after its first change | Rolled back to exactly the previous state (`r_undo`) |
| Recipe fails in step 2 or 3 | Whole recipe rolled back (`t_markers_presets`, `r_undo`) |
| Shelf package incomplete, moved or with a truncated manifest | Refused before importing; item count unchanged (`r_shelf`) |
| Shelf capture interrupted | Written to `<name>.partial` and renamed only when complete; an existing package is never overwritten (`t_shelf_a`) |
| Disk full during a settings or preset write | Simulated only: writes go to a temp file and are renamed (unit test); a real full-disk condition was not induced |
| Monitor counter missing or sampler not built | Strip shows "unavailable"; commands unaffected (code path; the sampler was never made to fail live) |
| Network disconnected | Not physically tested. No core feature makes a network request (the panel, host scripts, workers and MCP bridge are local; only the one-time model download needed the network). |
| Low memory / low VRAM, pause and resume, kill and resume of a long job | Matte worker only: see its report |

## 14. One representative session, and the native comparison
**Session (host-verified, scripted, disposable project; `harness\tests\session.jsx` plus the panel bridge).** Times are machine time for the tool's part of each step; a person's reading and deciding time is not included because nobody was at the keyboard.

| Step | Panel clicks | Tool time | Result |
|---|---|---|---|
| Open the folder workspace | 1 | about 10–20 s for Explorer to open five tabs (first open); a second click reuses the window | five tabs in order (section 6) |
| Paste last week's title pack from the shelf (portable) | 1 | 0.83 s | 2 media relinked to the package |
| Duplicate the title independently | 2 (button, confirm) | 0.05 s | 2 comps cloned, independent |
| Revise the nested text in the copy | manual edit | n/a | original untouched |
| Null over the shot, then an adjustment layer | 2 | 0.07 s | both placed over the shot |
| Retime: side-by-side comparison | 1 | 0.21 s | 3 variants looping at the playhead; Ctrl+Z removed it |
| Try a suggested look, then revert | 2 | 0.10 s | applied, reverted |
| Beat markers on the music | 3 (Analyze, Commit, confirm) | 1.4 s | **Abstained: 0 markers.** On seconds 0–30 of this slowed, reverb-heavy track the tracker's confidence was 0.18 and it refused to guess. On seconds 3–33 of the same track it returned 94 beats at confidence 0.43 (section 4). A three-second shift of the window flips the outcome, so on soft, low-transient music expect to place or correct beats by hand. |
| Isolate a subject (matte) | see the matte section | | |

Quality regressions seen: none in rendered comparisons (sections 3, 4). What could be undone: every step with one Ctrl+Z except the shelf paste, which is reversed with "Remove this paste".

**Native workflow comparison.** Interaction counts for the native route are counted from After Effects' standard menus and shortcuts, not timed with a person; the panel counts are exact. Three of these (marked *) were also timed on this machine for the tool's side.

| Task | Native After Effects 2020 | With the panel |
|---|---|---|
| Null spanning the selection, just above it | new null (1 shortcut), drag it into place in the stack, trim in and out to the selection (move playhead + Alt+[ , move playhead + Alt+]): about 6 actions | 1 click; 25–40 ms* |
| Precompose with the precomp trimmed to its contents | Ctrl+Shift+C, name, option, OK, open precomp, set work area, trim comp to work area, go back: about 9 actions | 1 click (option ticked once) |
| Reuse a title from another project | File > Import the project (dialog), find the comp among everything imported, delete the rest, relink any offline media: 10+ actions and a search | Copy comp in one project, Paste in the other: 2 clicks; 0.8 s* |
| Fully separate copy of a title with 2 nested comps and an expression-linked controller | duplicate each comp (5 ×), rename, Alt-drag-replace 4 nested layers, edit the expression text: about 20 actions, easy to miss one | 2 clicks; 0.05 s* |
| 94 beat markers | play and tap the marker key in real time (30 s) then fix each by hand | Analyze + Commit: 3 clicks; 2.3 s, when the tracker is confident |
| Open five working folders | five Explorer navigations | 1 click |

No stopwatch comparison with a human editor was possible tonight; treat the right-hand column's times as tool latency, not total task time.

## 15. Matte (automatic path and native fallback)
Full worker report with tables, commands and the job schema: `docs/research/h-matte-worker.md`. Thresholds were fixed in `worker/matte/metrics.py` before any model ran. Fixtures are synthetic 1080p, 120 frames, with exact known alpha.

**Masks and soft alpha are scored separately.**

| Case (final quality, RTX 3060) | Result | Verdict |
|---|---|---|
| Hard-edged subject, 1 and 2 objects: region accuracy J / boundary F | 0.993 / 1.00 and 0.957 / 0.989; no identity swaps at a same-colour crossing; re-entry after occlusion recovered | pass |
| Soft edges and motion blur with "Soft edges" mode | J 0.980 / 0.973; alpha error 0.20–0.37× and flicker 0.15–0.39× of a perfect binary mask | pass |
| Wide soft edges with the default hard-edged mode | J 0.920 and 0.939 (threshold 0.95) | **fail**: use Soft edges mode for these |
| Hard edges with Soft edges mode | 1.56× the error of a perfect binary mask | **fail**: keep hard-edged as the default |
| **Hair strands / semi-transparency** | J 0.655; alpha error 2.06× the binary baseline (the segmenter fills the gaps between strands) | **fail**: soft alpha stays labelled experimental; expect hand work on hair |

| Speed and memory (1080p) | 1 subject | 2 subjects |
|---|---|---|
| Final, hard-edged | 0.22 s/frame | 0.31 s/frame |
| Final, soft edges | 0.30 s/frame | 0.46 s/frame |
| Proxy preview | 0.16 s/frame (9.0 fps) | 5.6 fps (below the 8 fps target) |
| Peak VRAM / worker RAM | ≤ 1.25 GB (2.8 GB for the whole GPU including the desktop) / ≤ 3.5 GB | |

| Robustness | Result |
|---|---|
| Worker killed mid-job, then resumed | 240 of 240 output frames **byte-identical** to an uninterrupted run; finished chunks not redone |
| 3 chunks vs 1 chunk | same accuracy to 3 decimals; seam overlap ≥ 0.99; nothing flagged |
| Pause file, cancel (no output folder left), cut detection, no-GPU and VRAM-held-by-another-process (job waits, quality never lowered) | pass |
| Correction: bad first prompt, then a correction at a later frame and reprocess of that span | fixed the span (after a bug fix found by the test); details in the worker report |
| Real footage sanity clip (5 s from the owner's recordings, read-only) | clean by eye, 0 corrections needed |
| Not run | 720p timings; an out-of-memory error inside a chunk; a benchmark with After Effects deliberately holding RAM (though it happened by accident: AE held 7.6 GB and the worker shrank its chunks and waited, as designed) |

**Through the panel in live After Effects (host-verified, real clicks):** loaded the frame at the playhead, clicked the subject once, ran the proxy preview (labelled "PROXY PREVIEW · not the final matte"), ran the final (120 frames, 0.19 s/frame at 720p, no suspect spans flagged), pressed Attach. Result: a "Matte" layer above the footage as an alpha track matte; the footage layer itself unchanged. Seven composited frames rendered by AE over a flat background and compared with the fixture's known alpha:

| Frames checked | Subject centre offset | Leak outside the subject | Region overlap |
|---|---|---|---|
| 0, 30, 59, 60, 61, 90, 119 | ≤ 1.3 px (in sync from first to last frame) | 0 pixels | 0.92–0.94 |

The 0.92–0.94 is the documented weakness of the default hard-edged mode on this fixture's wide soft edge (the same number the worker benchmark gives); the edge is visibly slightly ragged in `docs/evidence/matte-composited-in-ae-frame60.png`. The Soft edges mode was not re-run through the panel.
**Not exercised through the panel:** the correction loop (click at a flagged frame and re-run), two subjects, pause/cancel buttons during a matte job, and a clip long enough to need several chunks. Those were tested at the worker level only.

**Native baseline:** Roto Brush 2 is present in 17.5 but its strokes, propagation and freeze cannot be scripted, so the native path is a guided checklist (the tool adds the effect and lists the steps). No timed manual Roto Brush session was done for comparison, and "corrections per minute" on real footage was not measured.

## 16. Install, update, uninstall and final verification (host-verified)
- `uninstall.ps1` then `install.ps1` run back to back: link removed, `Documents\AEWorkbench` kept (shelf, presets, settings, folder sets), link recreated. Not rehearsed: a first install on a PC that has never had it (the model and environment downloads are scripted in `docs/research/e-segmentation-matting.md` section 6, not in `install.ps1`).
- Cold start: After Effects was restarted five times tonight; the panel reopened and reconnected each time without being asked.
- `harness\verify.ps1` at 03:48: prerequisites, link, models and sampler present; offline suites 8/8; live suites `t_actions` 44/44, `t_markers_presets` 34/34, `t_dup` 24/24, `t_keys_extras` 40/40; panel answered over its bridge. Report in `harness\out\verify-report.txt`.
- Display scaling at 100/125/150 % was not switched (system setting); the panel was checked at about 238, 355 and 623 px wide at the current scale (`docs/evidence/panel-*.jpg`). Docking into a panel group was not done by mouse; the panel was used floating.

## 17. Version 2: new commands and interface (host-verified unless noted, 2026-12-12)
Full live run after the interface rebuild, all in After Effects 17.5x40 with the panel open:

| Suite | Checks | Failed |
|---|---|---|
| v2_layers / v2_transform / v2_time / v2_anim / v2_text | 100 / 48 / 61 / 89 / 40 | 0 |
| v2_color_shapes / v2_comps_project / v2_more / v2_batch2 | 41 / 57 / 71 / 58 | 0 |
| t_actions / t_markers_presets / t_dup / t_shelf_a / t_keys_extras / t_recipes | 44 / 34 / 24 / 38 / 40 / 4 | 0 |
| r_undo / r_modal_recipe_undo / r_precomp / r_markers / r_dup / r_shelf | 31 / 3 / 27 / 24 / 13 / 23 | 0 |

- Offline (simulated): `node harness/run-all.js` 8 of 8 suites; `node panel/js/test/anim.test.js` 35 tests (preview engine and every library file).
- Tile self-test (`node harness/e2e/selftest.js`, runs each of the 93 section tiles with its real arguments through the panel, undoes it and compares the selection before and after): 34 ran and undid cleanly, 51 were refused only because the test selection did not fit them, 0 unknown commands or bad arguments after one fix (collapse switch on a text layer). Low coverage of the refused ones here is covered by the suites above.
- By hand in the live panel: animation preset applied by double-click (inspector then showed scale 0 at the first key), text animation by character applied, *Use my frame* captured the comp and redrew every look preview, a look made for footage was refused on a text layer with a plain message, Save frame wrote a PNG, comps navigator listed the comp.
- Layout looked at in every section at about 1100 px and 750 px wide, and Motion / Transform / Color / Stats at about 315 px: no overlap; one clipped tile label and one misplaced inspector field were found and fixed.
- Not exercised by hand: effects manager, shape controls, subtitle import, paste image, reference viewer, number counter, rigs, easing editor drag, palettes and gradients apply, search palette. Their commands pass in the suites; the panel wiring around them is untested.

## 18. Version 3: tools from the user's list (host-verified, 2026-12-12)
Full live run, After Effects 17.5x40, panel open, every suite through the locked runner:

| Suite | Checks | Failed |
|---|---|---|
| v3_retime / v3_shelf / v3_interp / v3_previews / v3_outros | 127 / 23 / 49 / 10 / 19 | 0 |
| all v2 suites (9) | 565 | 0 |
| all v1 t_* and r_* suites (12) | 336 | 0 |

Offline: `run-all.js` 8 of 8 (cadence now also checks dedupe: 5 clips × 12 settings exact), curves 16, anim 35, panel 14, MCP 35.

Clicked through by hand in the live panel (scratch project in `fixtures/generated/`):
- Keyframe curves: double-clicking "Out quint" on two linear Position keys set out influence 22 % / in influence 64 % with zero landing speed, read back from AE.
- Duplicate frame remover on a clip with irregular holds: 47 frames → 20 unique (the clip's known answer is 20); Remove KF restored it.
- Smooth slow motion found Twixtor Pro; 50 % made the layer 3.13 s from 1.57 s.
- AI slow motion: 90 source frames → 180 frames in 4 s on the RTX 3060, placed above the source as a ProRes layer.
- FX looks show the rendered WebP previews; "Render preview from my comp" rendered the open comp and left it unchanged.
- My outros: saved a comp with its preview, then "Add to end of this comp" placed it at 6.00 s after the last shot and extended the comp to 11 s (option ticked).
- Folder set with 12 folders: 12 tabs in one Explorer window in 12.9 s.

Found and fixed during the run: broken Find Edges blend value and Glow Threshold scale in 7 recipes (exposed by the real previews; previews re-rendered), empty-state width in card grids, checkbox spacing, curve value field clipping. The preview build tool crashed After Effects once during development (custom render resolution, back-to-back batches); it now uses standard resolutions and waits between batches, and the panel never uses the render queue.

Not exercised by hand: shelf whole-timeline UI (live suite only), reference viewer, outro Replace and Remove-this-paste buttons (live suite only), panel at widths below 600 px for the new groups.

## 19. Matte on precomp layers (host-verified, 2026-12-13)
- `v3_matte_precomp` 12/12: info, chunks of at most 6 frames named by precomp frame, footage refused, nothing in the project changes, attach re-finds the precomp layer after it moved and starts the matte where precomp frame 30 plays, one undo removes it. `t_keys_extras` 40/40 still passes.
- In the live panel: a precomp of the bars clip, Load frame rendered its 90 frames and showed the frame in under 15 s; one click on the blue bar, Make final matte, Attach: the bar is cut out of the precomp in sync.
