# H. Matte worker: build and benchmark (SAM 2.1 + ViTMatte, RTX 3060)

Date: 2026-12-12. Machine: Windows 11 Pro, i5-12400F, 16 GB RAM, RTX 3060 12 GB (driver 621.24).
I did not launch After Effects. From 02:54 an AE 2020 instance from another session was open: runs before that are "AE closed", the final regression (sections 4-5) ran with AE open and idle (1.3 GB working set), and section 6.8 covers a period when AE held 7.6 GB of RAM.
The GPU was used by one job at a time. Scratch data lives in `worker\jobs-test\` (gitignored by its own
`.gitignore`).

## 1. Bottom line

| Capability | Verdict | Evidence (1080p fixtures, 120 frames) |
|---|---|---|
| Segmentation, hard / medium edges, 1-2 objects (`crossing`, `occlusion_reentry`) | **Pass** | J 0.993 / 0.956, F 1.00 / 0.989, 0 identity swaps, re-entry recovered (failure frames 0 / 1) |
| Segmentation, wide soft edges (`soft_disc`, `motion_blur`) with `alpha:"binary"` | **Fail** (J 0.920 / 0.939 < 0.95) | SAM's mask sits outside the 50 % contour of a 32 px ramp / 64 px/frame blur |
| Same, with `alpha:"soft"` (ViTMatte) | **Pass** | J 0.980 / 0.973, F 1.00 |
| Soft alpha (ViTMatte) on soft edges and blur | **Pass** (band SAD 0.20-0.37x base, dtSSD 0.15-0.39x base) | soft_disc, motion_blur, occlusion_reentry |
| Soft alpha on hard edges (`crossing`) | **Fail vs base** (band SAD 1.56x) | the "base" is a *perfect* binary; SAM edge placement is 1-2 px off. Per design: skip the alpha stage for hard-edged subjects |
| Hair strands + 60 % glass (`semi_transparent`) | **Fail** (J 0.655, band SAD 2.06x base) | SAM fills between strands (binary silhouette) and ViTMatte keeps the eroded core at alpha 1. **Soft alpha: experimental**; hair is not solved |
| Chunk joins (3 chunks vs 1) | **Pass** | J unchanged to 3 decimals, seam IoU 0.989-0.999, nothing flagged |
| Kill mid-job + resume | **Pass, byte-identical** | 240/240 PNGs identical to the uninterrupted run; finished chunks not redone |
| Correction + `reprocess` | **Pass** (after 2 fixes) | bad first prompt: obj0 J 0.000 -> 0.988 in the reprocessed span, 0.995 after it (join failed re-validation, chunk recomputed); other object and earlier span unchanged |
| PAUSE / cancel / cuts / no-GPU / VRAM pressure | **Pass** | paused between chunks with no progress; no `out` after kill; cut at 60 found, no propagation across it; pending with reason, never a smaller model |
| Real clip (5 s, CG drone, 1080p) | **Pass by eye** | 0 corrections, warp_err soft 0.0166 vs binary 0.0167, no suspects |
| 720p benchmark | **Not run** | stopped at the coordinator's request |
| Speed at 1080p (final) | **Pass** | 1 object: binary 0.22, soft 0.30 s/frame; 2 objects: 0.31 / 0.46 (threshold 1.5); SAM base+ 6.9 / 4.7 fps (threshold 4); tiny preview 9.0 / 5.6 fps (threshold 8: fail with 2 objects) |
| Peak VRAM / RAM | **Pass** | torch reserved <= 1.25 GB, whole GPU <= 2.8 GB incl. the desktop's 1.2 GB; worker RAM <= 3.5 GB (threshold 4.5) |

## 2. What was built

| File | Purpose |
|---|---|
| `worker\matte\matte.py` | The worker: `frame`, `preview`, `final` subcommands, NDJSON protocol, chunking, cache/resume, cuts, suspects. |
| `worker\matte\bench.py` | Test + benchmark harness (fixtures, joins, resume, correction, pause, cancel, cuts, nogpu, vram, perf). Appends every case to `worker\jobs-test\bench.jsonl`. Scores with `metrics.py` (imported; thresholds untouched). |
| `worker\matte\fixtures.py`, `metrics.py` | Unchanged. |
| `worker\jobs-test\` | Scratch: fixtures (`fx1080`, `fx1080_s99`, `fx720`, `fxdev`), job dirs, QC sheets, `bench.jsonl`, logs. Has its own `.gitignore` (`*`). |

Versions: Python 3.13.12, torch 2.14.1+cu130 (CUDA 13.0, cuDNN 9.24), torchvision 0.29.1+cu130, transformers 5.27.1,
opencv-python-headless 5.1.0, numpy 2.5.4, hydra-core 1.3.8, SAM 2 at commit `2b90b9f5ceec907a1c18123530e92e794ad901a4`
(editable, no CUDA extension: hole filling is skipped with a warning), ffmpeg/ffprobe 9.0.2, NVIDIA driver 621.24.
Weights (sha256, recorded in every result): `sam2.1_hiera_base_plus.pt` `a2345aed...46004c5`,
`sam2.1_hiera_tiny.pt` `7402e0d8...deb34be69`, `vitmatte-small/model.safetensors` `bda9289d...ed788cb`.

## 3. Design as built (and where it differs from design doc E)

**Decode.** One sequential ffmpeg pipe per job (`-map 0:v:0 -fps_mode passthrough -f rawvideo -pix_fmt rgb24`):
frame k is the k-th decoded frame. The worker always decodes from frame 0 and never seeks, so resume and corrections
stay frame-exact; a short read is an error (`frame-count mismatch, never guessed`). ffprobe `-count_frames` gives
the frame count (cached per path+size+mtime). Rotation metadata swaps width/height (ffmpeg autorotates). 10/12-bit
sources are decoded to 8-bit for the models (the matte is the only output); `frame` keeps 16-bit for >8-bit sources.

**SAM 2.1.** `init_state` is handed a lazy image list (`uint8` 1024x1024 per frame, 3 MB, normalised on the GPU when
SAM indexes it) instead of a JPEG folder, so frame RAM is 3 MB/frame instead of 12.6 MB. The state's "video size" is
set to 256x256 so SAM returns its native low-res logits; the worker upsamples them (bilinear, as SAM does) to the
output size only when it writes a frame. bf16 autocast, TF32 on, `cudnn.benchmark` off + deterministic (resume is
byte-identical, section 6.2). `add_all_frames_to_correct_as_cond=true` so corrections become conditioning memory.
`final` always uses base_plus at 1024; `preview` uses tiny (setting) on a proxy decode (short side 540).

**Prompts inside a chunk** (batch emulation of the SAM 2 click loop): anchors and the join seed are added, the first
prompt frame starts tracking, then the worker propagates forward to each later prompt frame, applies that prompt on
the now-tracked frame, and continues. Point-only prompts on a tracked frame are SAM refinements (they use the tracked
mask). A **box** on a tracked frame is decoded fresh and becomes the object's only conditioning (older seed, anchor and
prompts are dropped) - added after the correction test failed without it (section 6.3). Frames before an object's
first prompt are filled by one reverse pass.

**Chunks.** `N` (own frames) = min(150, 0.5 x (free RAM - 1.5 GB) / bytes per frame), bytes per frame = 3 MB SAM
image + full-res RGB (soft/preview only) + logits; overlap `K` = 16. Chunk c processes `pre` (the last K frames of
chunk c-1) + its own frames. Seed = chunk c-1's logits at `pre[0]` via `add_new_mask`; anchors = each object's latest
self-contained prompt (first complete prompt or later box) earlier in the shot, prepended as extra frames with their
prompts. **Deviation:** the seam is fixed at the chunk boundary (frames in `pre` stay owned by chunk c-1) instead of
"switch at the highest-IoU overlap frame"; this keeps every finished chunk immutable, which resume and `reprocess`
rely on. Join IoU is measured on `pre[1:]` (the seed frame itself is excluded): `iou_seam` = last overlap frame,
plus mean/min; `needs_review` when `iou_seam` < 0.85. The plan is persisted (`plan.json`) so a resumed run uses the
same boundaries even if free RAM changed. Low RAM before a chunk: the remaining plan is re-chunked smaller
(`limit:"ram"`), and if even 2K+1 frames do not fit the worker waits. CUDA OOM: tracker state moves to the CPU
(`offload_state`, same results, slower), then the worker waits for memory; after `wait_for_memory_s` the job ends
**pending**. The model and resolution are never lowered.

**Checkpoint/cache.** `<cache_dir>\<kind>_<corekey16>\c<first>-<last>_<hash>\` holds the chunk's PNGs, `done.json`
(per-file sha256, per-frame confidence/area, joins, the prompt/anchor/seed keys it is valid for, the run ids that used
it), `tail.npz` (last K logits = next chunk's seed) and `head.npz` (overlap logits, for re-validating joins). A chunk
is written to `*.tmp` and renamed when complete. `corekey` = sha256 of the manifest core: source path + size + mtime +
stream info, range, objects, settings, segmenter (model, config, commit, weight sha256), matting (model, sha256,
trimap), runtime (torch, transformers, opencv, worker version, sha256 of matte.py itself), output class. Prompts are keyed per chunk (in-range
prompts, anchors, seed), so a correction only invalidates the chunk it lands in and the chunks after it.

**Output.** Each own frame: logits -> mask at source size -> alpha (binary: mask + Gaussian feather sigma 1 px;
soft: trimap = erode r_in / dilate r_out around the mask, ViTMatte-small fp16 on the unknown band's bounding-box crop
padded to /32, pasted back) -> 16-bit RGBA PNG (RGB 65535, straight alpha) written by a 6-thread pool. `out.partial\`
is assembled from the chunk folders by hard links, checked for completeness, then renamed to `out\` (an old `out\` is
swapped out first).

**Cuts.** Mean absolute difference of 64x36 grey thumbnails; a cut at t if d(t) > 0.12 and > 3x the median of its
+-8 neighbours. Shots are planned as separate segments: no seed, no overlap and no anchors cross a cut, so an object
is only tracked in a shot where it has its own prompt (`no_prompt_in_shot` suspect otherwise).

**Confidence and suspects.** Per frame per object: mean |2*sigmoid(logit)-1| over the 256x256 mask dilated by 2 px
(0.96-0.99 on clean tracks; 0.0 for an empty mask). Suspect spans: `empty_mask`, `low_confidence` (< 0.5),
`area_jump` (> 35 % frame to frame), `join_iou`, `no_prompt_in_shot`. This is a heuristic, not a calibrated
probability.

**GPU guard.** `preview`/`final` with no CUDA device -> `status:"pending"` with the reason (exit 3), never CPU or a
smaller model. Free VRAM is read as min(cudaMemGetInfo, nvidia-smi): under WDDM cudaMemGetInfo ignored another
process holding 8.5 GB (it reported 8.7 GB free while nvidia-smi showed 2.0 GB). Required free VRAM = need
(preview 1.5, binary 2.0, soft 3.0 GB) + `vram_reserve_gb` (3.0, for AE).

## 4. Fixture results (1920x1080, 120 frames, 24 fps, H.264 CRF 12 `source.mp4` as input)

Prompts come from the ground truth exactly as `fixtures.py` writes them: on each object's first visible frame (and on
the re-entry frame of `occlusion_reentry`) a box around GT alpha > 0.5 plus its most interior point. All numbers are
from `metrics.eval_object` with the fixed thresholds (not changed). These tables are the **final regression run with
the finished worker** (`run_final.sh`); every earlier run of the same configuration gave identical metrics (the
pipeline is deterministic on this machine), except where noted.

"base" = GT binarised at 0.5 and feathered 1 px: what a *perfect* segmenter would deliver with no alpha stage.
Binary-mask metrics (J, F, failure frames) and soft-alpha metrics (SAD, MSE, Grad, band SAD, band Grad, dtSSD) are
in separate tables. Soft rows use the default trimap r_in/r_out = 16/40 px at 1080p.

### 4.1 Segmentation (binary at 0.5): J, boundary F, failure frames

| scenario | variant | obj | J | F | fail frames | seg pass |
|---|---|---|---|---|---|---|
| soft_disc | preview (tiny, 540p) | obj0 | 0.9200 | 1.0000 | 0 | FAIL |
| soft_disc | final binary | obj0 | 0.9203 | 1.0000 | 0 | FAIL |
| soft_disc | final soft r16/40 | obj0 | 0.9804 | 1.0000 | 0 | PASS |
| motion_blur | preview (tiny, 540p) | obj0 | 0.9467 | 1.0000 | 0 | FAIL |
| motion_blur | final binary | obj0 | 0.9390 | 0.9999 | 0 | FAIL |
| motion_blur | final soft r16/40 | obj0 | 0.9728 | 1.0000 | 0 | PASS |
| semi_transparent | preview (tiny, 540p) | obj0 | 0.4478 | 0.6429 | 37 | FAIL |
| semi_transparent | final binary | obj0 | 0.6303 | 0.7303 | 0 | FAIL |
| semi_transparent | final soft r16/40 | obj0 | 0.6553 | 0.7594 | 0 | FAIL |
| crossing | preview (tiny, 540p) | obj0 | 0.9877 | 0.9999 | 0 | PASS |
| crossing | preview (tiny, 540p) | obj1 | 0.9892 | 1.0000 | 0 | PASS |
| crossing | final binary | obj0 | 0.9930 | 1.0000 | 0 | PASS |
| crossing | final binary | obj1 | 0.9936 | 1.0000 | 0 | PASS |
| crossing | final soft r16/40 | obj0 | 0.9918 | 1.0000 | 0 | PASS |
| crossing | final soft r16/40 | obj1 | 0.9931 | 0.9995 | 0 | PASS |
| occlusion_reentry | preview (tiny, 540p) | obj0 | 0.8979 | 0.9359 | 8 | FAIL |
| occlusion_reentry | final binary | obj0 | 0.9571 | 0.9890 | 1 | PASS |
| occlusion_reentry | final soft r16/40 | obj0 | 0.9642 | 0.9801 | 2 | PASS |

### 4.2 Alpha (soft-matte metrics, /1000 for SAD and Grad, dtSSD x100; base = perfect binary + 1 px feather)

| scenario | variant | obj | SAD | MSE | Grad | band SAD (base) | band Grad (base) | dtSSD (base) | ratios SAD/Grad/dtSSD | alpha pass |
|---|---|---|---|---|---|---|---|---|---|---|
| soft_disc | final binary | obj0 | 8.267 | 0.00160 | 0.1220 | 8.267 (6.961) | 0.1220 (0.1255) | 5.042 (4.466) | 1.19 / 0.97 / 1.13 | FAIL |
| soft_disc | final soft r16/40 | obj0 | 1.380 | 0.00000 | 0.0010 | 1.380 (6.961) | 0.0010 (0.1255) | 0.676 (4.466) | 0.20 / 0.01 / 0.15 | PASS |
| motion_blur | final binary | obj0 | 3.642 | 0.00060 | 0.0643 | 3.642 (3.149) | 0.0643 (0.0631) | 3.493 (2.907) | 1.16 / 1.02 / 1.20 | FAIL |
| motion_blur | final soft r16/40 | obj0 | 1.164 | 0.00010 | 0.0033 | 1.157 (3.149) | 0.0033 (0.0631) | 1.123 (2.907) | 0.37 / 0.05 / 0.39 | PASS |
| semi_transparent | final binary | obj0 | 50.846 | 0.01730 | 0.3169 | 50.186 (22.801) | 0.3043 (0.0895) | 5.968 (3.170) | 2.20 / 3.40 / 1.88 | FAIL |
| semi_transparent | final soft r16/40 | obj0 | 47.655 | 0.01490 | 0.1544 | 46.943 (22.801) | 0.1529 (0.0895) | 4.562 (3.170) | 2.06 / 1.71 / 1.44 | FAIL |
| crossing | final binary | obj0 | 0.403 | 0.00000 | 0.0072 | 0.403 (0.261) | 0.0072 (0.0019) | 0.847 (0.508) | 1.54 / 3.79 / 1.67 | FAIL |
| crossing | final binary | obj1 | 0.442 | 0.00000 | 0.0089 | 0.442 (0.261) | 0.0089 (0.0019) | 0.931 (0.508) | 1.69 / 4.68 / 1.83 | FAIL |
| crossing | final soft r16/40 | obj0 | 0.408 | 0.00000 | 0.0032 | 0.408 (0.261) | 0.0032 (0.0019) | 0.876 (0.508) | 1.56 / 1.68 / 1.72 | FAIL |
| crossing | final soft r16/40 | obj1 | 0.428 | 0.00010 | 0.0037 | 0.417 (0.261) | 0.0033 (0.0019) | 0.907 (0.508) | 1.60 / 1.74 / 1.78 | FAIL |
| occlusion_reentry | final binary | obj0 | 2.144 | 0.00030 | 0.0451 | 2.144 (1.987) | 0.0451 (0.0447) | 2.353 (2.114) | 1.08 / 1.01 / 1.11 | FAIL |
| occlusion_reentry | final soft r16/40 | obj0 | 0.746 | 0.00010 | 0.0017 | 0.736 (1.987) | 0.0017 (0.0447) | 0.750 (2.114) | 0.37 / 0.04 / 0.35 | PASS |


### 4.3 Trimap width sweep (soft mode; earlier runs, same code path)

The design default was r_in/r_out = 4/12 px. Wider bands were better on every soft fixture and neutral on hard
edges, so the default is now **16/40** (tuned on these fixtures: treat it as a starting point, not a proven optimum).

| scenario | band SAD 4/12 | 8/24 | 16/40 | base | dtSSD 4/12 | 8/24 | 16/40 | base |
|---|---|---|---|---|---|---|---|---|
| soft_disc | 3.234 | 1.886 | 1.380 | 6.961 | 2.216 | 0.933 | 0.676 | 4.466 |
| motion_blur | 1.821 | 1.374 | 1.157 | 3.149 | 1.884 | 1.349 | 1.123 | 2.907 |
| semi_transparent | 48.805 | 47.847 | 46.943 | 22.801 | 5.202 | 4.898 | 4.562 | 3.170 |
| crossing obj0 | 0.397 | - | 0.408 | 0.261 | 0.874 | - | 0.876 | 0.508 |
| occlusion_reentry | 0.940 | - | 0.736 | 1.987 | 1.030 | - | 0.750 | 2.114 |

### 4.4 QC sheets

`metrics.py qc` sheets (over black, over white, over a moving checker, alpha; every 8th frame) are in
`worker\jobs-test\jobs\fi_<scenario>_<alpha>_final\qc_obj<k>\`. By eye: soft_disc, motion_blur, crossing and
occlusion_reentry look clean on all three backgrounds (motion_blur shows the expected background spill inside the
blur, since RGB is not decontaminated). semi_transparent visibly fails: the strand fan is a solid wedge and the glass
body is opaque.

## 5. Performance (RTX 3060 12 GB, i5-12400F, 1080p, 120 frames, single chunk, cold model load included)

From the final regression run (AE 2020 was open **and idle** in another session, working set 1.3 GB). Total s/frame
includes probe, cut detection, model load and PNG writing. SAM fps = frames / time spent inside SAM.

| run (1080p) | objects | s/frame total | SAM fps | ViTMatte s/frame/object | peak VRAM (torch reserved) | GPU total (nvidia-smi, incl. ~1.2 GB desktop) | worker peak RAM |
|---|---|---|---|---|---|---|---|
| preview (tiny, 540p proxy) | 1 | 0.16-0.17 | 9.0 | - | 0.83-0.88 GB | 2.4 GB | 2.16 GB |
| preview (tiny, 540p proxy) | 2 | 0.24 | 5.6 | - | 1.00 GB | 2.6 GB | 2.16 GB |
| final binary (base+, 1024) | 1 | 0.21-0.22 | 6.9 | - | 1.04-1.08 GB | 2.6 GB | 2.04-2.32 GB |
| final binary | 2 | 0.31 | 4.7 | - | 1.20 GB | 2.75 GB | 2.05 GB |
| final soft (+ ViTMatte-small fp16, trimap 16/40) | 1 | 0.29-0.30 | 6.9 | 0.07-0.08 | 1.08-1.13 GB | 2.7 GB | 3.16-3.34 GB |
| final soft | 2 | 0.46 | 4.7 | 0.08 | 1.24 GB | 2.8 GB | 3.17 GB |
| real clip, final soft (150 frames) | 1 | 0.31 | 6.8 | 0.085 | 1.25 GB | - | 3.49 GB |

Thresholds (design E section 5): base+ >= 4 fps **pass** (6.9 / 4.7); tiny >= 8 fps **pass for 1 object (9.0),
fail for 2 (5.6)**; final incl. matting <= 1.5 s/frame **pass** (<= 0.46); peak VRAM <= 9.0 GB **pass** (1.25 GB
torch, 2.8 GB whole GPU); worker peak RAM <= 4.5 GB **pass** (3.49 GB max; soft mode holds the chunk's full-res
frames, about 6.2 MB each at 1080p).

**720p: not run.** The 720p fixtures were generated (`jobs-test\fx720`) but the perf step was stopped unstarted at the
coordinator's request (GPU needed for the live panel test). Expect lower decode/write/matting time and the same SAM
time (SAM always works at 1024x1024). The dedicated `perf` runs at 1080p were also not run; the table above uses the
regression fixture runs, which are the same configuration.

## 6. Robustness tests (all on 1080p fixtures, 120 frames, real GPU, real process kills)

### 6.1 Chunk joins: 3 chunks (N=40, K=16) vs one chunk (binary)

| scenario | variant | J (obj0 / obj1) | F | fail frames | joins (frame: seam IoU / min IoU) | flagged |
|---|---|---|---|---|---|---|
| crossing | 1 chunk | 0.9930 / 0.9936 | 1.000 / 1.000 | 0 / 0 | - | - |
| crossing | 3 chunks | 0.9930 / 0.9937 | 1.000 / 1.000 | 0 / 0 | 40: 0.9989 / 0.9969; 80: 0.9983 / 0.9783 | none |
| occlusion_reentry | 1 chunk | 0.9559 | 0.989 | 1 | - | - |
| occlusion_reentry | 3 chunks | 0.9553 | 0.989 | 2 | 40: 0.9966 / 0.9935; 80: 0.9895 / 0.834 | none |
| soft_disc | 1 chunk | 0.9203 | 1.000 | 0 | - | - |
| soft_disc | 3 chunks | 0.9208 | 1.000 | 0 | 40: 0.9978 / 0.9965; 80: 0.9971 / 0.9887 | none |

The chunked and single-chunk outputs are **not** byte-identical (73/120 files differ on occlusion_reentry, max
alpha difference 1.0 at a few edge pixels): a chunk starts from a mask seed instead of the full memory bank, so the
tracks differ slightly. Accuracy is the same to 3 decimals and no join was flagged. The `iou_min` of 0.834 at the
80 join on occlusion_reentry is inside the overlap while the object passes behind the pillar; the seam frame itself
is 0.9895.

### 6.2 Kill mid-job and resume (crossing, soft alpha, N=40 -> 3 chunks)

- The worker was killed with `taskkill /T /F` in the middle of chunk 3 (after "chunk 2/3 done" and 10 frames of
  chunk 3 written).
- After the kill: no `out\`, no `out.partial\`, one `*.tmp` chunk folder (deleted by the next start).
- Re-running the same job.json: chunks 0 and 40 were **reused**, only chunk 80 was computed.
- Compared with an uninterrupted run in another job folder: **240 / 240 PNGs byte-identical** (2 objects x 120
  frames, max alpha difference 0). Resume is exact, not "within tolerance", on this GPU/driver/torch. It relies on
  deterministic cuDNN and a fixed chunk plan; a different GPU, driver or torch version changes the cache key anyway.

### 6.3 Correction + reprocess (crossing, N=40)

Run 1: obj0 prompted **wrongly** at frame 0 (one include point on the background, no box), obj1 correctly; N=40 so the
clip has chunks 0-39, 40-79, 80-119. Run 2: the same job plus a correction for obj0 at frame 40 (box + interior
point, what a user would draw on the frame where they notice the error) and `"reprocess": {"start": 40, "end": 79}`.

| span | obj0 mean J before | obj0 mean J after | obj1 J before / after | PNG files changed |
|---|---|---|---|---|
| 0-39 (before the correction, outside the span) | 0.000 | 0.000 | 0.9947 / 0.9947 | 0 |
| 40-79 (the reprocess span) | 0.000 | **0.9882** | 0.9928 / 0.9928 | 40 (obj0 + obj1) |
| 80-119 (after the span) | 0.000 | **0.9946** | 0.9936 / 0.9936 | 80 |

- Chunk 0-39 was reused from the cache (exact key), chunk 40-79 recomputed (in the span). Chunk 80-119 was *not*
  reused: its cached head (the old wrong track) no longer matched the corrected tail, so the re-validated join failed
  and the chunk was recomputed (cascade). The final join at 80 has seam IoU 0.999.
- Nothing else broke: obj1's J is identical in every span; frames 0-39 are byte-identical. obj0 stays wrong in 0-39,
  as expected: a correction acts from its frame forward (to fix 0-39 too, the user corrects frame 0 or adds a span).
- **This test failed twice before it passed** (obj0 J 0.000 and then 0.025 in 40-79). Cause 1: a box on an
  already-tracked frame was decoded with the wrong tracked mask as an extra input; cause 2: after the box, the last 6
  tracked (wrong) frames in SAM's rolling memory pulled the track back within a frame. Fix: a box now redefines the
  object (fresh decode, the object's earlier conditioning and rolling memory dropped). Point-only clicks still refine.

### 6.4 PAUSE

PAUSE was created while chunk 1 was running (t = 12.2 s). The worker emitted `paused` at 13.2 s (right after chunk 1
was checkpointed), emitted **no progress at all while paused**, resumed at 19.2 s when the file was deleted (6 s
later), and finished all 3 chunks.

### 6.5 Cancel

Killed (`taskkill /T /F`) at frame 50 of 120 (chunk 2 running): no `out\`, no `out.partial\`, chunk 1 kept as a
finished checkpoint, chunk 2 left as `*.tmp` (removed on the next start).

A second worker started on the same job directory now exits at once with
`{"type":"error","code":"busy","message":"another worker is already running this job (worker.lock is held)"}`
(byte lock on `<jobdir>\worker.lock`, released by the OS when the holder exits or is killed). Added after two of my
own test runs collided on one job folder and corrupted each other's chunk.

### 6.6 Shot cuts

Source: `soft_disc` frames 0-59 + `crossing` (seed 99, other background) frames 60-119, concatenated with ffmpeg.
The detector found exactly one cut, at frame 60.
- Prompted only before the cut: shot 2 is never propagated into; the result has suspect span
  `{obj 0, 60-119, "no_prompt_in_shot"}` and empty mattes there.
- Prompted on both sides (frame 0 and frame 75; 60-74 are tracked backwards): J shot 1 = 0.9205 (the soft-edged
  disc, same as without a cut), J shot 2 = 0.9929.

A same-background "cut" (two fixtures rendered with the same seed) would not be detected: the detector needs the
picture to change, as in a real cut. Fades and dissolves are not handled.

### 6.7 No GPU and VRAM pressure

- `CUDA_VISIBLE_DEVICES=-1` (no CUDA device): exit 3 with `{"type":"result","status":"pending","kind":"final",
  "reason":"No CUDA GPU is available to this process (torch 2.14.1+cu130). final needs SAM 2.1 on CUDA; the job stays
  pending and is never run on a smaller model or the CPU.","limit":"vram"}`. (An *empty* CUDA_VISIBLE_DEVICES does not
  hide the GPU on Windows; the first attempt ran on the GPU.)
- A second process held 8.5 GB of VRAM (2.5 GB left), soft final needs 3.0 + 3.0 reserve:
  - `wait_for_memory_s` 20: progress records with `"limit":"vram"` ("need 6.0 GB free VRAM (have 1.9)"), then
    `status:"pending"`, exit 3. No model was loaded.
  - memory released after 15 s: the worker waited 11.7 s and then ran the job normally on **base_plus** (it never
    switches model).
- The first version of this test passed the job straight through: under WDDM `cudaMemGetInfo` in a new process
  reported 8.7 GB free while nvidia-smi showed 2.0 GB free. Fixed by taking the smaller of the two.
### 6.8 RAM pressure with After Effects open (unplanned, real)

From 02:54 an After Effects 2020 instance started by another session (with the Workbench CEP panels) held 7.6 GB
working set / 12 GB private; free RAM dropped to 0.5 GB. The worker then did what it is meant to do, on the real
drone clip: the first plan was sized from free RAM (43 frames), the next chunks were re-planned to the minimum
(`"low RAM: shrinking chunks to 33 frames"`, `"limit":"ram"`), and when even 33 frames did not fit above the 1.5 GB
reserve it emitted `"waiting for memory (chunk frames) ..." "limit":"ram"` every 5 s and continued when AE released
memory. Model and resolution were never changed. With AE open but idle (1.3 GB working set) later, everything ran
normally. Lesson for the panel: on a 16 GB machine, AE's RAM cache decides whether the matte worker can run; show
the `limit` notes and offer "purge AE cache" rather than letting the job look stuck.

- Not tested: a CUDA OOM *during* a chunk (the code path moves tracker state to the CPU, then waits). WDDM pages VRAM
  to shared memory before it raises OOM, so on this machine the failure mode is "slow", not "crash".

**Final regression coverage:** with the finished `matte.py` the fixtures (all 5 x preview/binary/soft) and the real
clip were re-run; the joins, resume, correction, cuts and perf steps of `run_final.sh` were **stopped before
running** at the coordinator's request. Their results in section 6 come from earlier runs of the same chunk/resume
code; the later changes (box-redefine, worker.lock, nvidia-smi VRAM gate, preview mp4 frame rate, worker source hash
in the cache key) were each tested by the test that motivated them.

## 7. Real-footage sanity clip

Source (owner-approved, read-only, decoded in place; no copy of the video was made, no frames are in this report):
one clip from the owner's own recordings folder (H.264 1920x1080, 30/1 fps), frames 300-449 (5.0 s).
It is a rendered drone in a sky shot with a compressed, graded look, a caption, and a stylised HUD transition near
the end (tint change, rings and text overlays crossing the subject). One prompt: box + one include point at frame 300.
(Most clips in the two folders are OneDrive cloud-only placeholders; reading them would have downloaded them, so they
were not used.)

| run | chunks | s/frame (total) | SAM s | matting s | peak VRAM torch | peak RAM | suspects | confidence min / mean |
|---|---|---|---|---|---|---|---|---|
| preview (tiny, 960x540) | 1 | 0.176 | 16.8 | - | 908 MB | 2.29 GB | none | 0.950 / 0.963 |
| final binary | 1 | 0.300 | 21.8 | 0.8 | 1110 MB | 2.41 GB | none | 0.960 / 0.976 |
| final soft | 1 | 0.306 | 22.0 | 12.8 | 1246 MB | 3.49 GB | none | 0.960 / 0.976 |
| preview under AE RAM pressure | 5 (N=33) | 0.239 | 21.1 | - | 762 MB | 1.98 GB | none; 4 joins, seam IoU 0.969-0.993 | 0.946 / 0.964 |

- **warp_err** (no-GT temporal stability, DIS flow at 960x540): soft 0.0166, binary 0.0167 -> soft is no worse than
  the binary base (the real-footage criterion).
- **QC by eye** (black / white / moving checker / alpha every 16 frames, `worker\jobs-test\real\drone_qc\`): the
  matte holds the wings, the nose, the tail boom and the small under-wing parts through the HUD transition, with no
  HUD element pulled in and no visible sky spill. Pass by eye.
- **Corrections needed:** 0 for 5 s (the criterion is <= 6 per footage minute). One clip, CG subject, hard edges; it
  says nothing about hair or people.
- The total time includes per-job overhead that does not scale with the range: ffprobe `-count_frames` over the whole
  48 s file (cached after the first run), decoding frames 0-299 to reach frame 300, and model loading.

## 8. Failures, known limits, labels

**Labels for the panel:** `alpha:"binary"` = default, production for hard- and medium-edged subjects. `alpha:"soft"` =
**experimental**: it passes every alpha check on soft edges and motion blur, does not beat a perfect binary on hard
edges, and **fails on hair and semi-transparent material**.

What failed (numbers kept in sections 4-6):
1. **Hair / semi-transparency (`semi_transparent`)**: J 0.63-0.66, F 0.73-0.76, band SAD 2.1x base in every mode.
   SAM 2 draws one silhouette around the strand fan (the gaps between strands become foreground) and the 60 % glass
   body is inside the eroded trimap core, so ViTMatte never sees it and it is delivered at alpha 1.0. Widening the
   trimap (4/12 -> 16/40) moved band SAD only from 48.8 to 46.9. **Hair fidelity vs binary silhouette:** a binary
   mask can only say "inside the outline"; strands thinner than ~4 px at 1080p (one 256-px logit cell is 4.2 px
   wide at 1080p, 8.4 px at 4K) are either filled in or dropped. Soft alpha helps only within `r_in`/`r_out` of the
   SAM outline. Fixing this needs a matting model that predicts alpha inside the object (a much wider unknown region
   driven by an uncertainty map, or a video matting model such as MatAnyone 2, which is non-commercial).
2. **Binary mode on wide soft edges** (`soft_disc` J 0.920, `motion_blur` J 0.939 < 0.95): SAM puts the outline
   outside the 50 % contour of a 32 px ramp / 64 px-per-frame blur. Soft mode fixes both (J 0.980 / 0.973).
3. **Soft alpha on hard edges** (`crossing`): band SAD 1.56x, Grad 1.68x, dtSSD 1.72x the *perfect-binary* base. The
   base has the exact GT outline; ours is off by 1-2 px. Design rule kept: skip the alpha stage for hard-edged
   subjects (default `binary`).
4. **Preview** (tiny, 540p) is not accurate enough for final use (soft_disc J 0.920, occlusion_reentry J 0.911 with
   7 failure frames, semi_transparent J 0.448). It is labelled PROXY everywhere and can never be imported as final.
5. **Tiny at 8 fps** is met for 1 object (9.0 fps) but not for 2 objects (5.6 fps); base+ >= 4 fps is met for both
   (6.9 / 4.7 fps). Cost grows with objects because SAM 2 runs memory attention per object.
6. **The first versions failed three tests, all fixed:** the box correction reproduced the bad track (old mask fed as
   decoder input, then the last 6 tracked frames pulled it back), the VRAM guard trusted cudaMemGetInfo under WDDM,
   and `frame` extracted frame 0 for any index (a stray `-map 0:v:0` added the unfiltered stream to the output).

Known limits (not failures of a fixed threshold):
- Not measured with After Effects open (the brief forbade launching it). The 3 GB VRAM reserve is the design's
  estimate for AE, not a measurement.
- The confidence value is a heuristic (mean logit sharpness around the mask), not a calibrated probability. On clean
  fixtures it sits at 0.96-0.99, so `low_confidence` (< 0.5) never fired; `empty_mask` and `area_jump` did.
- Corrections act from the corrected frame forward inside a chunk (frames before it keep the earlier track), and
  `reprocess` works at chunk granularity: a span inside one chunk recomputes the whole chunk.
- The join seam is fixed at the chunk boundary (not "best-IoU frame in the overlap"); chunked and single-chunk runs
  agree on accuracy but are not byte-identical.
- Cut detection is a frame-difference threshold: hard cuts only; fades, dissolves and flashes are not handled, and
  a cut between near-identical pictures is invisible to it.
- VFR sources are only flagged (`vfr_suspect` = r_frame_rate != avg_frame_rate); the design's "stop and offer a CFR
  intermediate" is left to the panel.
- Every run decodes from frame 0 (frame-exact, no seeking); a matte starting deep into a long clip pays that decode
  time (about 1 s per 130 frames of 1080p H.264 here). `frame` uses ffmpeg's `select` and also decodes from 0.
- File numbering is 5 digits (`%05d`, up to 99,999 frames).
- No foreground colour decontamination: RGB is white, AE keeps the original plate, so edge spill stays (visible on
  the QC sheets of motion_blur and semi_transparent).
- Hole filling from SAM's CUDA extension is off (the extension is not built); SAM prints a warning to stderr.
- CUDA OOM inside a chunk was not reproduced (WDDM pages VRAM to shared memory before it raises).
- ViTMatte weights: Composition-1k training data, research-only rights (design doc E, section 6). Fine for private
  use only.

## 9. Panel contract (the panel writes job.json, reads NDJSON + result JSON)

### 9.1 Spawning

```
worker\.venv-matte\Scripts\python.exe worker\matte\matte.py <frame|preview|final> --job <jobdir>\job.json
```

- One process per job. Stdout is NDJSON only (all library output is redirected to stderr; keep stderr for logs).
- Exit codes: `0` done, `1` error (an `error` record was written), `3` pending (a `result` with
  `status:"pending"` was written). A killed process has no exit record.
- Pause: create `<jobdir>\PAUSE`; the worker finishes the current chunk, then emits
  `{"type":"progress","note":"paused (PAUSE file present)","paused":true}` and waits. Delete the file to go on
  (`"note":"resumed"`).
- Cancel: kill the process tree (`taskkill /PID <pid> /T /F`; ffmpeg is a child). `out\` is never partial: it only
  appears by renaming `out.partial\` after every frame is written and checked. Finished chunks stay in the cache, so
  re-running the same job.json resumes.
- One worker per job directory at a time: a second one exits with `code:"busy"` (byte lock on
  `<jobdir>\worker.lock`, released by the OS on exit or kill). Stale `out.partial\` and `*.tmp` chunk folders are
  deleted at start.

### 9.2 job.json

```jsonc
{
  "schema": 1,
  "source": { "path": "D:/footage/clip.mp4" },     // required; first video stream; the worker fills size/mtime itself
  "frame": 120,                                    // `frame` only: 0-based index in decode order
  "range": { "first": 0, "last": 239 },            // optional, inclusive source frame indices (default: whole clip)
  "coords": "normalized",                          // "normalized" (default: x/width, y/height in 0..1) | "pixels"
  "objects": [                                     // preview/final: one entry per subject; `id` is the identity
    { "id": 1, "label": "dancer",
      "prompts": [
        { "frame": 0,  "box": [0.31, 0.12, 0.58, 0.97],                 // [x0,y0,x1,y1]
                       "points": [[0.45, 0.40, 1], [0.70, 0.20, 0]] },  // [x, y, 1=include | 0=exclude]
        { "frame": 96, "points": [[0.52, 0.33, 1]] }                    // a correction at a later frame
      ] }
  ],
  "settings": {                                    // all optional; defaults shown
    "alpha": "binary",            // final: "binary" (SAM mask, feathered) | "soft" (ViTMatte, experimental)
    "output": "separate",         // "separate" (out/obj<id>/) | "combined" (out/combined/) | "both"
    "feather_px": 1.0,            // binary: Gaussian sigma in source px (0 = hard 0/1)
    "trimap": { "r_in": 4, "r_out": 12 },          // soft: px at 1080p, scaled by height/1080
    "chunk": { "frames": 0, "overlap": 16 },       // frames 0 = sized from free RAM; overlap = warm-up + join check
    "cuts": { "detect": true, "threshold": 0.12 },
    "preview": { "model": "tiny", "short_side": 540, "stride": 1 },
    "suspect": { "confidence_min": 0.5, "area_jump": 0.35, "join_iou_min": 0.85 },
    "vram_reserve_gb": 3.0, "ram_reserve_gb": 1.5, "wait_for_memory_s": 600
  },
  "reprocess": { "start": 96, "end": 140 },        // optional: recompute only chunks overlapping this span
  "cache_dir": "C:/Users/<user>/Documents/AEWorkbench/cache/matte"   // optional; default <jobdir>/cache
}
```

Prompt rules (the panel UI should follow them):
- Coordinates are normalised by default, so a click on the PROXY frame applies unchanged at full resolution.
- A prompt is **complete** when it has a box or at least one include point. The object starts at its first complete
  prompt. A later complete prompt **redefines** the object from that frame on (older conditioning for that object is
  dropped inside the chunk, and only the latest one is carried into later chunks as the identity anchor).
- An **exclude-only** prompt (only label-0 points) refines the already-tracked mask on that frame; it is ignored where
  the object is not tracked yet.
- Entries for the same object and frame are merged (points concatenated, the last box wins). Prompts outside `range`
  are ignored. Frames before the first prompt are tracked backwards from it.
- Object ids must be unique non-negative integers and must stay the same between a job and its corrections.
- After a correction, either re-run the same job.json with the new prompts (everything from the changed chunk on is
  recomputed) or add `reprocess` (only chunks overlapping the span are recomputed; the next chunk is reused only if
  its join still has seam IoU >= `join_iou_min`, otherwise it is recomputed too). Keep `cache_dir` the same.
- Cache reuse requires the same source path + size + mtime, the same settings, model weights (sha256), SAM 2 commit,
  torch/transformers/opencv versions and worker version (all part of the cache key).

### 9.3 Records on stdout

```jsonc
{"type":"progress","done":57,"total":240,"note":"frame 57"}
{"type":"progress","done":120,"total":240,"note":"chunk 1/2 done"}          // also "chunk 2/3 reused (exact)"
{"type":"progress","done":0,"total":0,"note":"waiting for memory (...)","limit":"vram"}   // or "ram"
{"type":"progress","done":120,"total":240,"note":"paused (PAUSE file present)","paused":true}
{"type":"error","code":"precondition|source|busy|error","message":"...","trace":"..."}   // trace only for code "error"
{"type":"result","status":"pending","kind":"final","reason":"No CUDA GPU ...","limit":"vram"}
```

### 9.4 `frame` result

```jsonc
{"type":"result","status":"done","kind":"frame","frame":120,"width":1920,"height":1080,
 "file":"<jobdir>\\out\\frame_00120.png",                     // source resolution, 8 or 16 bit RGB
 "bit_depth":8,
 "proxy":{"file":"<jobdir>\\out\\frame_00120_PROXY_960x540.png","width":960,"height":540,"scale":0.5,"label":"PROXY"},
 "fps":"30/1","frames":1449,"vfr_suspect":false,"coords_hint":"...","timings":{"total_s":0.4}}
```

### 9.5 `preview` / `final` result (also written to `out\result.json`; `out\manifest.json` holds the cache manifest)

```jsonc
{"type":"result","status":"done","kind":"final",
 "quality":"final",                 // "preview" for preview; the AE importer must refuse quality!="final"
 "resolution_class":"final",        // "proxy" for preview
 "usable_as_final":true,            // false for preview
 "alpha":"binary",                  // or "soft"; null for preview
 "alpha_stage":"binary+feather",    // "vitmatte-small" | null
 "width":1920,"height":1080,"source_width":1920,"source_height":1080,
 "fps":"24/1","avg_frame_rate":"24/1","vfr_suspect":false,   // fps = ffprobe r_frame_rate (rational string)
 "frames":120,"first_frame":0,"last_frame":119,
 "frame_list":null,                 // preview with stride: the explicit list of source frames that have masks
 "objects":[{"id":0,"label":"obj0"}],
 "outputs":{                        // one folder per object (and/or "combined"); preview: "PROXY_obj<id>" + "preview_mp4"
   "obj0":{"dir":"<jobdir>\\out\\obj0","firstFile":"<jobdir>\\out\\obj0\\00000.png","count":120,"pattern":"%05d.png"}},
 "firstFile":"<jobdir>\\out\\obj0\\00000.png",
 "confidence":{"0":[0.98, 0.97, ...]},          // per object, per frame in frame order; 0.0 = empty mask
 "suspects":[{"obj":0,"start":60,"end":66,"reason":"empty_mask"}],
             // reasons: empty_mask | low_confidence | area_jump | join_iou | no_prompt_in_shot
 "joins":[{"frame":40,"obj":0,"iou_seam":0.999,"iou_mean":0.998,"iou_min":0.997,"needs_review":false,
           "revalidated":true}],      // revalidated only on reprocess reuse
 "cuts":[60],                         // a cut at t means a new shot starts at frame t
 "chunks":{"planned":3,"N":[40],"K":16,"computed":[0,40,80],"reused":[],"revalidated":[]},  // by first own frame
 "timings":{"decode_s":..,"sam_s":..,"matting_s":..,"write_s":..,"wait_s":..,"total_s":..,
            "s_per_frame":..,"frames_computed":120},
 "peak_vram_mb":1120.0,"peak_vram_allocated_mb":..,"peak_ram_mb":3201.4,
 "model":{"segmenter":{"model":"sam2.1_hiera_base_plus","code_commit":"2b90b9f5...","weights_sha256":"...",
                       "working_size":1024,"autocast":"bf16",...},
          "matting":{"model":"vitmatte-small-composition-1k","weights_sha256":"...","r_in":4,"r_out":12}|null,
          "runtime":{"torch":"2.14.1+cu130","transformers":"5.27.1","opencv":"5.1.0","worker_version":"1.0.0"}},
 "offload_state":false,"manifest_sha256":"...","cache_key":"..."}
```

Output files: `out\obj<id>\NNNNN.png` (or `out\combined\`), **16-bit RGBA PNG, RGB = 65535 (white), alpha = matte,
straight**, NNNNN = source frame index (5 digits, decode order, so frame 0 of the matte = decoded frame 0 of the
source). Import as a sequence starting at `first_frame`, set `conformFrameRate` from `fps`, `alphaMode = STRAIGHT`,
then use as an Alpha track matte (design doc section 4). Combined = 1 - prod(1 - alpha_i).
Preview: `out\PROXY_obj<id>\PROXY_NNNNN.png` (8-bit grey, proxy size) and `out\PROXY_preview.mp4` (overlay with
"PROXY PREVIEW" burned in).

## 10. Commands run (reproduce)

All from `D:\Web-Projects\Ae Essentials plugin\worker` (Git Bash; PowerShell works the same with `\`).

```
# fixtures (CPU; 1080p x 120 frames took 25 min 46 s for all five)
.venv-matte-eval/Scripts/python.exe -I matte/fixtures.py --out jobs-test/fx1080 --w 1920 --h 1080 --frames 120 --fps 24
.venv-matte-eval/Scripts/python.exe -I matte/fixtures.py --out jobs-test/fx720  --w 1280 --h 720  --frames 120 --fps 24 --only crossing soft_disc
.venv-matte-eval/Scripts/python.exe -I matte/fixtures.py --out jobs-test/fx1080_s99 --w 1920 --h 1080 --frames 120 --fps 24 --only crossing --seed 99

# the worker itself
.venv-matte/Scripts/python.exe -I matte/matte.py frame   --job jobs-test/real/sih/job.json
.venv-matte/Scripts/python.exe -I matte/matte.py preview --job jobs-test/real/drone_pv/job.json
.venv-matte/Scripts/python.exe -I matte/matte.py final   --job jobs-test/real/drone_fi/job.json

# tests and benchmarks (each case appends one JSON line to jobs-test/bench.jsonl)
P=.venv-matte/Scripts/python.exe
$P -I matte/bench.py fixtures                      # preview + final binary + final soft, 5 scenarios, QC sheets
$P -I matte/bench.py fixtures --only semi_transparent soft_disc motion_blur --alphas soft --no-preview \
     --tag _tri8 --settings '{"trimap":{"r_in":8,"r_out":24}}'          # trimap sweep (also _tri16 = 16/40)
$P -I matte/bench.py joins | resume | correction | pause | cancel | cuts | nogpu | vram
$P -I matte/bench.py perf --tag 1080 --only soft_disc crossing
$P -I matte/bench.py perf --fx jobs-test/fx720 --tag 720 --only soft_disc crossing
bash jobs-test/run_final.sh                        # the final regression of everything with the finished worker
```

QC sheets: `worker\jobs-test\jobs\fi_<scenario>_<binary|soft><tag>\qc_obj<k>\qc_NNNNN.png` (2x2: over black,
over white, over a moving checker, alpha; every 8th frame).
