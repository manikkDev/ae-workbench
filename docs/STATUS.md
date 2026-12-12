# Status: what works, what is assisted, where the evidence is

Tested configuration (the only one these results apply to): After Effects 2020 **17.5x40**, Windows 11 Pro 26300, i5-12400F, 16 GB RAM, RTX 3060 12 GB. Date 2026-12-12.
"Live" means it ran in the real installed After Effects. Evidence lives in [TEST-REPORT.md](TEST-REPORT.md) unless another file is named.

## Version 3 (2026-12-12): editing tools from the user's list
- Keyframe curve library (Flow-style), duplicate frame remover, smooth slow motion (Twixtor Pro / Twixtor / Pixel Motion) with speed ramps, AI slow motion (RIFE, local GPU), real rendered look previews, My outros library, shelf whole-timeline copy, True duplicate tile.
- Each was clicked through in the live panel on a scratch project (see TEST-REPORT section 18); the shelf whole-timeline UI only through its live suite.
- Already present before and answered: unprecompose (Layers → Un-precomp), any number of comps on the shelf, no folder-set limit.

## Version 2 (2026-12-12): new interface and tool set
- Interface rebuilt: icon rail with 14 colour-coded sections, search over every tool and preset, pinned tools, collapsible groups, live-preview cards with a large preview, tooltips on the tools. Checked live at about 315, 750 and 1100 px wide: no overlap or clipping found.
- About 80 new After Effects commands (list and exact arguments: [research/j-host-v2.md](research/j-host-v2.md)); 565 live checks pass, see TEST-REPORT section 17.
- Libraries: 64 animation presets, 23 text animations, 20 expressions, 45 recipes + 31 looks, 26 gradients, 15 palettes. One preset file drives both the panel preview and what After Effects receives.
- Feature comparison with the two reference toolbars: [research/i-reference-videos.md](research/i-reference-videos.md).
- Not done: signed `.zxp` installer; three-stop gradients; loop-type text animations do not loop past their first cycle; DPI 125/150 % still untested; the panel-only tools (subtitle import, paste image, reference viewer, effects manager, shape controls, counter) were built against tested commands but only spot-checked by hand.

## Named workflows
| Workflow | Capability today | Remaining manual step | Tested how |
|---|---|---|---|
| **A. One-click actions** (Null, Adjustment, Precompose) | Working. Defined behaviour for no selection / one / many; locked, discontiguous, matte pairs, external parents, 2D/3D handled; one Undo each | none | Live, `t_actions` 44/44 and reviewer edge cases `r_precomp` 27/27, `r_undo` 31/31; clicked in the panel. Undo checks compare layer/item counts, not every property |
| **A. Personal presets** | Save, name, tag, favourite, update, delete, export/import a library; apply native `.ffx` and multi-step recipes (12 layer-level step types). A recipe that fails part-way is rolled back; a step that cannot run (missing effect, wrong layer type) is refused before anything changes | **Saving a new `.ffx` is guided**: AE 2020 scripts cannot write `.ffx`, so the panel opens AE's own Save dialog and you import the file | Live, `t_markers_presets` 34/34, `t_recipes` 43/45; migrations in offline tests. Import/export dialogs were not clicked through |
| **B. Shelf: Copy / Paste across projects** | Working for comps and layer groups; several items persist across projects and AE restarts; linked or portable (media copied, relative paths, manifest); dependency report before paste; collisions renamed safely | **Undo of a paste is the "Remove this paste" button**, not Ctrl+Z (AE 2020 cannot undo a project import). It removes only what that paste imported and leaves, and lists, anything of yours that uses it. Fonts are listed, not checked (no font API in 17.5). Not tested: a corrupt 0-byte project inside a package | Live, `t_shelf_a` 38/38, reviewer cases `r_shelf` 23/23; moved-package render test 9/9, pixel-identical |
| **B. Duplicate Independently** | Working: clones the comp graph by item identity, one clone per nested comp, retargets literal expression references, reports what it cannot trace | Essential/Master Property overrides cannot be read by scripts in 17.5 (they ride along on the duplicated layers) | Live, `t_dup` 24/24, reviewer cases `r_dup` 13/13 (same-named comps, escaped quotes, 50 uses of one nested comp); render proof: original unchanged, max difference 0. Not tested: proxies, track mattes that point at nested comps |
| **C. Beat markers** | Working: onsets, beats, estimated downbeats; waveform review, half/double/phase/subdivide/offset, add/remove/nudge, audition with clicks, plan before commit, tagged markers preserved on re-analysis, silence commits nothing | **Time-remapped or nested-comp music is refused** with instructions (render the mix to WAV). Downbeats are estimates. Tempo can read half/double: one button fixes it. At most 1,500 markers per commit. **Fragile on soft, low-transient music**: on one real slowed/reverb track it abstained on one 30 s window and found 94 beats on a window 3 s later; expect manual placement there | Strict fixtures 10/10 (simulated); one real track live with rendered sync inside one frame. No per-genre study on annotated real music |
| **D. Keyframe cleanup** | Working: only provably redundant linear keys; holds, eased, roving, spatially curved and expression-observed keys are never touched; curve re-sampled after removal, rolled back on any difference | Expressions in *other comps* that count this property's keys are not scanned | Offline 26/26; live `t_keys_extras`. The reviewer did not get to keyframe edge cases (separated dimensions, colour, 1,000 keys, mask/text/shape properties) |
| **D. Footage cadence** | Working as a diagnosis: exact repeats, near-duplicates, holds, twos/threes, 3:2-style repeats, VFR, freezes, cuts, flashes. Offers an automatic even-cadence copy only for a regular repeat pattern; original and audio kept | Everything except regular pulldown is a report, by design. Dark, low-contrast slow motion can be misread as repeats (it fails safe: no change) | Fixtures 10/10 exact; fresh seeds 91/100 with zero changes to intentional holds; live apply test. Not yet run on your real anime/gameplay shots |
| **D. Retime** | Per-shot choice of none / Frame Mix / Pixel Motion, plus a side-by-side loop including Twixtor if installed | **Twixtor's own Speed % must be set by you** in its effect; the tool does not drive Twixtor's parameters. Artifact scoring of AE's own interpolators on withheld frames was not run in AE | Live command tests; offline scorer on ffmpeg interpolation only |
| **D. "Is it just the preview?"** | Lists what makes playback slow in this comp and current memory headroom | Cannot time a RAM preview from a script | Live smoke only |
| **E. Automatic matte** | Working: click the subject on a frame, labelled proxy preview, final matte computed from the original footage in a separate process (SAM 2.1), suspect spans listed, attach as an alpha track matte without touching the footage; resumable after a crash with identical output; waits rather than lowering quality when memory is short. Hard-edged and soft/motion-blurred subjects pass the pre-set thresholds | **Hair and semi-transparent edges fail** (soft alpha is experimental there). Pick the mode per shot: hard-edged (default) or soft edges. Corrections, two subjects and pause/cancel were tested in the worker but not clicked through in the panel | Worker benchmarks on known-alpha fixtures; one full run through the live panel with AE-rendered composites (TEST-REPORT section 15) |
| **E. Native Roto Brush** | **Guided only**: adds the effect and shows the steps | You paint, propagate and freeze by hand (not scriptable in 17.5) | Live: effect added |
| **F. Suggestions** | Working offline: at most three, each with exact steps, reason, visible changes and render cost; never offers an effect you lack; abstains when nothing fits; try / keep / revert / tune / dismiss; opt-in local history with delete | Relevance labels behind the score are the model's own provisional judgments, not yours | Offline eval 20/21 held-out, 0 compatibility violations; 43 recipes applied live; suggest → try → revert clicked through in the panel |
| **F. Claude automation (MCP)** | Working locally with seven allow-listed commands, typed plans, selection binding, safe retry | The separate `claude` command-line client is not logged in and was not tested | Simulated 35/35; live through an MCP stdio client; **and by the actual Claude client** (this Claude Code desktop session called the tools and committed 23 markers): TEST-REPORT section 10 |
| **G. Folder workspaces** | Working: five real folders as five ordered tabs in one Explorer window from one click in the panel; second click reuses it | Sets are edited as a list of paths (one per line) | Live from the panel; script suite 15/15 |
| **H. System monitor** | Working: CPU, RAM, commit, AE process, tool processes, GPU engines and memory, disk throughput/latency, free space, cache size on request, pause, sample age | SSD temperature/wear shown as Unavailable (needs administrator rights; no score is derived) | Live in the panel; overhead in TEST-REPORT.md section 7 |
| **I. Performance, recovery** | Monitor overhead +0.06 pp CPU, no idle disk writes; panel and monitor cause no measurable slowdown of commands or renders; failed commands roll back only their own changes; soak results in TEST-REPORT | Preview frame time is not measurable from scripts in 17.5; low-disk and low-memory fault injection was done only for the matte worker (see its report) | TEST-REPORT sections 7, 8, 9, 11 |

## Requirement map
| Brief section | Stage | Implementation | Fixture / test | Latest result |
|---|---|---|---|---|
| §3 host choice by experiment | 0 | `docs/DECISIONS.md`, `harness/spikes/` | live spikes | CEP + ExtendScript chosen |
| §3 one command registry | 1 | `panel/js/registry.js`, `panel/jsx/aew_core.jsx` | panel unit tests | pass |
| §4A actions | 1 | `panel/jsx/aew_actions.jsx` | `t_actions` | 44/44 |
| §4A presets | 1 | `aew_presets.jsx`, `panel/js/features.js` | `t_markers_presets`, `t_recipes`, unit | pass |
| §4B shelf | 2 | `aew_shelf.jsx`, `aew_graph.jsx` | `t_shelf_a`, `t_render_b` | 38/38, 9/9 |
| §4B independent duplicate | 2 | `aew_dup.jsx` | `t_dup`, `t_render_a` | 24/24 |
| §4C beats | 3 | `worker/beats`, `panel/js/beats.js`, `aew_markers.jsx` | `evaluate.py`, `beats_e2e.js`, `beatsync_check.py` | pass |
| §4D keys / cadence / retime | 3 | `panel/jsx/lib/keyReduce.js`, `aew_keys.jsx`, `worker/cadence`, `aew_extras.jsx` | unit, fixtures, `t_keys_extras` | pass |
| §4E matte | 4 | `worker/matte/matte.py`, `panel/js/matte.js` | `worker/matte/bench.py`, metrics | see matte report |
| §4F recommender | 5 | `panel/js/recommend`, `panel/data/recipes.json`, `panel/js/ideas.js` | `eval.js`, `t_recipes` | pass |
| §4F MCP | 5 | `mcp/server.js`, bridge in `panel/js/core.js` | `mcp/test/run.js`, `mcp_e2e.js` | pass; real client blocked |
| §4G folders | 1 | `tools/Open-FolderWorkspace.ps1` | `tools/Test-FolderWorkspace.ps1`, panel click | pass |
| §4H monitor | 1 | `tools/sampler`, `panel/js/system.js` | `measure-procs.ps1` | see section 7 |
| §5 UX | 1–6 | `panel/index.html`, `css/panel.css`, `js/main.js` | screenshots in `docs/evidence` | partly verified |
| §7 install / uninstall | 6 | `install.ps1`, `uninstall.ps1`, `harness/verify.ps1` | installer run | installed |

## Known issues and limits
- Keyboard focus stays in the panel after a click (CEP limitation in 17.5); click the timeline to return to AE shortcuts.
- The Home screen and any modal dialog block every script and therefore every panel action until closed.
- OneDrive files that are cloud-only cannot be read by AE or ffmpeg.
- `aerender` cannot attach while the AE window is open; test renders used the in-app render queue.
- Only the current display scale and one monitor were exercised; 100/125/150 % scaling was not switched (it is a system setting).
