# N. AI slow motion: optical-flow frame interpolation (RIFE) as a local worker

Goal: Twixtor-style smooth slow motion in AE 2020 without Twixtor. AE's own Pixel Motion / Twixtor-if-installed and speed ramps are another builder's work (`aew_retime.jsx`); this module makes *real* in-between frames on the GPU and places them in the comp.

Files: `worker/interp/interp.py` (worker), `worker/interp/fetch.ps1` (engine download), `worker/interp/bench.py` (fixtures + speed/quality check, results in `worker/interp/bench.json`), `panel/jsx/aew_interp.jsx` (host), `panel/js/interp-ui.js` (Time section group), `harness/tests/v3_interp.jsx` (live AE test). Everything below was run on this PC (i5-12400F, RTX 3060 12 GB, AE 17.5x40, ffmpeg 9.0.2, Python 3.13) on 2026-12-12.

## Engine
- **rife-ncnn-vulkan release 20221029** (nihui, MIT; RIFE models by hzwer, MIT). Windows zip 431,540,241 bytes from the official release asset
  `https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-windows.zip`,
  sha256 `d8e4d772d26cd8006ef0ad0bc82eb191b53c68677d1ae2f42506d74cbbbea606`. GitHub lists no digest for this (2022) release, so the hash was recorded at first download and is pinned in `fetch.ps1`; a mismatch deletes the zip and fails.
- Installed to `worker/third_party/rife-ncnn-vulkan/` (git-ignored, zip cached in `worker/third_party/_dl/`), plus `AEW-VERSION.txt` written by `fetch.ps1`.
- Runs through Vulkan (no Python, no CUDA): `[0 NVIDIA GeForce RTX 3060] fp16-p/s/a=1/1/1`. No Vulkan driver → `interp.py status` returns `error: "The engine cannot run on this PC (it needs a Vulkan GPU driver): …"` and the panel disables Run (not a crash).
- Only `rife-v4*` models are offered (`rife-v4.6` default, `rife-v4`): older models only do t = 0.5, so 4x/8x would need recursive passes. Why not others: Practical-RIFE PyTorch would need the 2.7 GB torch venv and is no better at the same model version; FILM/IFRNet/EMA-VFI have no prebuilt Windows GPU binary; DAIN is far slower.
- `-j 4:4:8` (load:proc:save threads), measured for 240 frames at 1080p: 1:2:2 12.4 s, 2:2:4 7.3 s, 4:4:8 5.3 s, 8:4:8 marginally faster again (PNG load/save is CPU-bound). `-u` (RIFE's UHD mode, flow at half resolution) is used automatically above 2560×1440, untested here (no 4K fixture).

### Timing mapping (verified)
Directory mode with `-n M` for C input frames puts output i at source position `i·C/M`, clamped to the last frame (3 frames, `-n 6`: positions 0, .5, 1, 1.5, 2, 2). The worker asks for `M = C·factor`, so output i sits exactly at `i/factor`; the trailing factor−1 frames hold the last source frame, which makes the clip exactly factor× as long as the source range (N source frames → N·factor frames). Long ranges are cut into chunks that overlap by one source frame; the overlap frame is dropped from every non-final chunk. A run forced into 7 chunks gave **bit-identical frames (framemd5) to the single-chunk run**.

## Worker (`interp.py`, standard library only, system Python)
```
python worker\interp\interp.py status
python worker\interp\interp.py estimate --src F --in S --out S (--factor 2..8 | --fps F) [--model rife-v4.6] [--fast]
python worker\interp\interp.py run      --src F --in S --out S (--factor N | --fps F) [--model M] [--fast] [--gpu ID] [--job-dir D]
```
- `--in/--out`: seconds in the file's own timeline (frame k starts at k/fps; frames with in ≤ t < out). The host returns them as `firstFrame/nativeFps`, so they map 1:1 onto AE's frames.
- `--fps T`: smallest whole factor 2..8 whose output rate T divides exactly (24 → 60 fps: 5× = 120 fps, the 60 fps comp shows every 2nd frame; 23.976 → 59.94 likewise). No such factor → refused. Non-integer factors are deliberately not offered: they cannot be chunked on a common time grid without drift.
- Pipeline: ffmpeg decodes the range to 8-bit PNG (accurate seek to `(first − 0.5)/fps`, colour matrix from the file's tags, untagged HD = BT.709) → engine per chunk → each finished chunk encoded to a ProRes segment while the engine works on the next → segments joined by stream copy. Temp PNGs: the source range plus at most two chunks (chunk = 2.5 GB of engine output).
- NDJSON on stdout: `{"type":"progress","stage":"decode|interpolate|encode|paused","done","total","eta","note"}`, then `{"type":"result",file,frames,factor,fps,out_fps,width,height,model,fast,first_frame,source_frames,matrix,timings}` or `{"type":"error","code":"refused"|"error","message"}`. Exit 0 / 1 error / 2 refused. `status`/`estimate` print one JSON object.
- **Pause**: a `PAUSE` file in the job folder suspends the engine and ffmpeg (`NtSuspendProcess`), removing it resumes; paused time is excluded from timings and ETA. **Cancel**: the panel kills the process tree; the next run sweeps `work/` and `out.partial/` of earlier `interp-*` jobs (one job runs at a time). Checked: frames 55 → 55 over 4 s paused, 55 → 151 three seconds after resuming; killed job left `work/`, the next job removed it and its own.
- Output staged in `<job>/out.partial/`, renamed to `<job>/out/` (`result.mov`, `result.json`); logs `decode.log`, `engine.log`, `encode.log` stay in the job folder. Default job folder `Documents\AEWorkbench\jobs\interp-<time>` (the panel passes `P.jobDir("interp")`).
- **Refusals** (estimate and run, nothing written): engine missing; fewer than 2 frames; larger than 4096×2304; model not installed; more than 20,000 output frames; estimated GPU time over 2 h (40 Mpx/s of output, conservative from the bench, + 3.2 s per engine start); disk need (source PNGs + two chunks + ProRes, doubled when parts are joined) + 5 GB reserve over free space.

### Intermediate format: ProRes 422 HQ `.mov` (ffmpeg `prores_aw`, 10-bit 4:2:2)
Chosen over a PNG sequence because it is one file AE 2020 imports natively on Windows (one footage item, easy to move or relink), about a third of the size (1080p: 1.1 MB/frame vs ~3 MB for PNG of real footage, 370 MB for 240 frames of this fixture), and visually lossless for editing (10-bit; the even frames, which are copies of source frames, score Y 45.5 dB against the truth vs 55.0 dB for the H.264 source itself: the 8-bit RGB round trip, decode to PNG and back to 4:2:2, costs about 9 dB but stays well above the ~40 dB where differences become visible). Cost: not mathematically lossless and chroma is 4:2:2. `prores_aw` instead of `prores_ks`: 240 frames 2.8 s vs 8.6 s (`-threads` did not help ks). Tags: the encoder gets `setparams` because PNG frames carry sRGB tags that otherwise overrode `-color_trc` (first output was tagged `iec61966-2-1`). In AE the same source frame rendered through the ProRes layer and through the H.264 layer differs by mean RGB (149,137,135) vs (150,139,136): no matrix or range shift.

## Host (`aew_interp.jsx`)
| id | | args | result |
|---|---|---|---|
| `interp.source` | R | `{}` (one selected layer) | `{layerIndex, layerName, path, fps (interpreted), nativeFps, width, height, firstFrame, frames, srcIn, srcOut, fileIn, fileOut, startTime, inPoint, outPoint, locked, hasAudio, compFps, compDuration, notes}`. Refused (precondition, nothing changed): precomp ("pre-render it"), solid, still, image sequence, audio-only, missing file, time-remapped, stretch ≠ 100 %. |
| `interp.place` | M | `{path, factor, mode:"slowmo"\|"smooth", layerIndex, expectSource?, firstFrame?}` | `{layer, index, item, mode, factor, fps, frames, inPoint, outPoint, sourceLayer, sourceVideoOff:true, extendsPastComp, notes}` |

`interp.place`: imports the file, conforms it (slowmo → source fps, so it plays factor× slower; smooth → source fps × factor, same duration), **duplicates the source layer and replaces its source** (keeps transform/keys, effects, masks, parenting, blending, 3D), starts it at the source time of `firstFrame`, turns frame blending off on it, switches the source layer's **video** off (audio untouched), selects it, all in one undo group. If the layer moved during the job it is re-found by its source path. Smooth mode never changes the comp frame rate; when the comp is slower than the result it says which frames AE will show and that the editor can change Composition Settings. The import is done inside the undo group: the "Undo group mismatch" quirk in DECISIONS is for importing an `.aep` project (shelf paste), not footage (same as `matte.attach`/`project.importFile`); verified: one Ctrl+Z removes the item and the layer and turns the source video back on.

## Panel (`interp-ui.js`, Time section, group "AI slow motion (frame interpolation)")
Engine line (checked with a 2-frame GPU test the first time the group is opened; **Download engine** shows only when it is missing and runs `fetch.ps1` after a second confirming click), **Use selected layer**, factor chips 2×/4×/8×/**Match comp rate**, model select, **Fast** (half resolution), estimate (frames, GPU time, disk or the refusal), **Run** (job bar with progress, Pause, Cancel; ETA in the group), mode select (Slow motion / Smooth) and **Place in comp**. The result is mode-independent, so the mode is chosen at placement. Uses `python` from PATH.

## Measurements (`python worker\interp\bench.py fixture && … run`; `bench.json`)
Fixture: synthetic 1080p scene rendered at 120 fps lossless (fractal panning 240×120 px/s, square on a sine path, bar flying at 1080 px/s = 36 px per source frame, scrolling text, testsrc2 card). Source = every 4th frame, H.264 CRF 12 4:2:0 at 30 fps. Motion is a whole number of pixels per truth frame (earlier versions with `t`-based speeds and overlay's default yuv420 made the truth itself jitter and gave misleading 25 dB results). Scores: only interpolated frames, last source interval excluded; "ceiling" = the frames that coincide with source frames (codec loss only). Y = BT.709 luma, RGB = all planes (RGB is capped at ~26 dB by the 4:2:0 source losing the fractal's fine chroma, so Y is the meaningful number).

**Speed** (RTX 3060, 120 source frames at 1080p; the PC was shared with other jobs, so runs of the same setting varied up to 2.5×):
| run | output frames | interpolation | total incl. decode + ProRes | output frames/s |
|---|---|---|---|---|
| 2× rife-v4.6 | 240 | 5.9–14.2 s | 10.4–18.2 s | 17–41 |
| 4× rife-v4.6 | 480 | 13.3–15.1 s | 22.2–22.9 s | 32–36 |
| 8× rife-v4.6 (2 chunks) | 960 | 43.9–54.0 s | 59.9–76.3 s | 18–22 |
| 2× rife-v4 | 240 | 5.2–22.7 s | 9.4–33.8 s | 11–46 |
| 2× rife-v4.6 fast (960×540) | 240 | 2.6–2.8 s | 5.3–5.9 s | 84–93 |
| ffmpeg minterpolate 2× (CPU) | 240 | 60–65 s | | ~4 |
| AE Pixel Motion, one 1080p frame | 1 | ≈0.5–0.8 s per frame (saveFrameToPng, 250 ms polling) | | ~1.5 |

**Quality vs truth** (2× unless noted):
| method | Y PSNR | Y SSIM | RGB PSNR | RGB SSIM |
|---|---|---|---|---|
| H.264 source frames vs truth (no pipeline) | 54.95 | 0.9988 | 26.35 | 0.9402 |
| ceiling (source frames through the pipeline) | 45.52 | 0.9958 | 26.43 | 0.9323 |
| **RIFE 4.6, 2×** (119 frames) | **38.52** | **0.9915** | 25.97 | 0.9310 |
| **RIFE 4.6, 4×** (357 frames, ¼ ½ ¾ positions) | **38.66** | **0.9918** | 26.00 | 0.9307 |
| RIFE 4.0, 2× | 37.71 | 0.9900 | 25.88 | 0.9306 |
| RIFE 4.6 fast, 2× (half-res ceiling: Y 32.0) | 30.84 | 0.9640 | 23.95 | 0.9144 |
| ffmpeg minterpolate mci/aobmc, 2× | 37.50 | 0.9930 | 25.39 | 0.9345 |
| frame blending 50/50 (= Frame Mix), 2× | 23.60 | 0.8845 | 19.19 | 0.8474 |

Single withheld frame (truth 242 = midway between source frames 60 and 61), rendered in AE 17.5 in a 60 fps comp:
| | Y PSNR | Y SSIM |
|---|---|---|
| AE source frame 60 vs truth 240 (AE's own ceiling) | 52.77 | 0.9987 |
| **RIFE 4.6** (worker output, frame 121) | **36.62** | **0.9917** |
| AE Pixel Motion | 24.29 | 0.9086 |
| AE Frame Mix | 23.51 | 0.8747 |
| 50/50 blend (ffmpeg) | 23.46 | 0.8738 |

Pixel Motion smears the occluded edge of the moving square into the background (crop saved as `fixtures/generated/interp/compare_pixelmotion_vs_rife.png`, left Pixel Motion, right RIFE); RIFE keeps the edge and only cross-fades the testsrc2 frame counter, which no interpolator can predict. minterpolate scores close to RIFE on this fixture because every motion is a rigid translation that block matching handles well, but it is 5–10× slower and on CPU; the fixture does not test deformation, motion blur, lighting changes or real occlusions, where block methods break first.

## Live AE test (`harness/tests/v3_interp.jsx`, 49/49)
Fresh project; imports `src30a.mp4` (fixture with an audio track) at start 1 s. Checks `interp.source` (path, fps, frames, file seconds, trimmed in/out → frame 15 / 75 frames), refusals for precomp, solid, still, time-remapped and stretched layers (each leaves the project identical), `interp.place` slowmo (layer on top, conform 30 fps, 8 s, in 1 / out 9, source video off and audio on, no frame blending, selected, one item + one layer) and its single undo, smooth (conform 60 fps, same 4 s span, comp stays 30 fps, note says "every 2nd"), missing result refused, and renders the ProRes/H.264 colour check and the Pixel Motion / Frame Mix / source frames used above. Ends with a new empty project.

## Limits
- 8-bit pipeline (PNG): 10-bit/HDR sources are interpolated in 8 bits; alpha is dropped. Odd frame sizes were not tested with ProRes 4:2:2 (needs even width).
- VFR sources: flagged (`vfr_suspect`), not fixed. Image sequences, precomps, time-remapped or stretched layers are refused (pre-render or reset first).
- Interpolation cannot invent unseen content: text/counters that change between frames cross-fade, large occlusions and fast non-rigid motion can still warp; cuts inside the range are interpolated across (trim at cuts first).
- Fast mode costs about 8 dB luma PSNR here (half-res ceiling); it is a preview-quality option.
- Speed figures come from a machine shared with other jobs; ETA during a run uses the live rate.
- Results stay in `Documents\AEWorkbench\jobs\interp-*` as long as a project uses them; nothing deletes them automatically.
- Not done: registry/palette entries for `interp.source` / `interp.place` (the panel calls them through `P.host`/`P.run` directly), panel tested only by syntax check (the live panel was not reloaded, per the shared-AE rules).
