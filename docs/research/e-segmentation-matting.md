# E. Segmentation and alpha matting for AE 17.5: research and design

Date: 2026-12-12. Scope: research and design only. No model weights and no PyTorch were downloaded.
Machine: i5-12400F, 16 GB RAM (about 7 GB free), RTX 3060 12 GB (driver 621.24, `nvidia-smi` reports
CUDA UMD 13.5 and 10.9 GB VRAM free at idle), Python 3.13.12, uv 0.12.3, ffmpeg 9.0.2.

Evidence labels used below:
- **[doc]**: stated by the cited source, which I read on 2026-12-12.
- **[measured]**: I measured it on this machine or with a HEAD/API request (byte counts are exact).
- **[inferred]**: my reading of the code or the docs. It is not stated anywhere.
- **[needs-test]**: an open question for the experiment in section 8.

Files written in this pass:
- `worker/matte/fixtures.py` generates known-alpha synthetic clips.
- `worker/matte/metrics.py` holds the metrics, the fixed thresholds, the QC composites and a self-test.
- `worker/matte/probe_rotobrush.jsx` is a read-only AE 17.5 probe of what Roto Brush exposes to scripts.
- `worker/.venv-matte-eval` is a venv with only numpy 2.5.5 and opencv-python-headless 5.1.0.95.

---

## 0. Recommendation (summary)

| Stage | Choice | Size | Licence | Why |
|---|---|---|---|---|
| Runtime | torch 2.14.1+cu130, torchvision 0.29.1+cu130, cp313 win_amd64 | 1,990.6 MB + 6.6 MB wheels [measured] | BSD-3 | These are the newest cp313 Windows CUDA wheels that come as a matched torch/torchvision pair. torch 2.15.0+cu132 exists, but the cu132 index has no torchvision 0.30 yet [measured]. |
| Segmentation (primary) | SAM 2.1 `hiera_base_plus`, video predictor | 323.6 MB [measured] | Apache-2.0 [doc] | It takes points, boxes and masks on any frame, supports per-object ids, can add objects after tracking starts, can re-propagate a span, and its weights are ungated. |
| Segmentation (low-memory fallback) | SAM 2.1 `hiera_tiny`, same code path, with state offloaded to CPU | 156.0 MB [measured] | Apache-2.0 | No second codebase is needed. Benchmark J&F loss vs base+ is 1.7 on SA-V test. |
| Mask → soft alpha | ViTMatte-small (HF `hustvl/vitmatte-small-composition-1k`), run per frame on a trimap taken from the SAM band | 103.3 MB [measured] | Code MIT. HF weights are tagged Apache-2.0, but the training data is Composition-1k (see the rights note). | It accepts a guide (trimap) for any object class and is small. |
| Optional alpha (people only) | MatAnyone 2 | 141.4 MB [measured] | **S-Lab License 1.0: non-commercial only** [doc] | Best temporal quality for humans. Use it only if the owner accepts the licence or gets permission. |
| Native no-download fallback | Our binary matte, then **Set Matte** and **Refine Soft Matte** on the source layer in AE | n/a | n/a | Both effects can be added by script [doc, match names]. Their behaviour on 17.5 is [needs-test]. |
| Hand-off to AE | 16-bit RGBA PNG sequence, matte in **alpha** (RGB white), straight alpha, conformed fps, attached as an Alpha track matte | about 0.1–0.5 MB/frame at 1080p [inferred] | n/a | Alpha is not colour-managed. AE 17.5 imports PNG sequences reliably. It is scriptable on 17.5 with `trackMatteType`. |

Downloads after approval: about **2.7 GB**. That is 2.0 GB of torch, about 0.06 GB of dependencies,
0.58 GB of weights and the SAM 2 source. Disk use is about **6 GB on D:**, plus the uv cache (section 6).

Rejected for v1:
- SAM 3 / 3.1: checkpoints are 3.45–3.50 GB, gated with manual approval, and under the custom SAM License.
- RobustVideoMatting: GPL-3.0, humans only, and it cannot take a guide mask.
- BiRefNet-matting: it cannot take a guide, so it picks the *salient* object rather than the chosen one.
- SAMURAI: box prompts only, one object, no corrections.
- EfficientTAM, Cutie and XMem: see 2.6.

---

## 1. The native baseline on AE 17.5

### 1.1 Feature availability

| Feature | First shipped | In 17.5? | Source |
|---|---|---|---|
| Roto Brush 2 (Sensei) | 17.5, October 2020. It was in public beta from 17.1.x. | **Yes** | Adobe "Feature summary (October 2020 release)" [doc]. CG Channel, 2020-10-20 [doc]. |
| Next-Gen Roto Brush 3.0 (Version dropdown on the effect) | 24.0, October 2023. It was in beta from August 2023. | **No** | CG Channel, 2023-10-10 [doc]. Adobe community beta post [doc]. |
| Object Matte (AI subject selection; classic Roto Brush renamed Quick Selection) | 26.2. It was in beta from 2026-02-19. | **No** | Adobe community announcement "New in beta: Object Matte" and "After Effects 26.2 is here" [doc, via search snippets; the helpx pages returned 403 to the fetcher]. |

### 1.2 What ExtendScript can reach on 17.5

| Step | Scriptable? | Evidence |
|---|---|---|
| Add the effect "Roto Brush & Refine Edge" | Yes, as an empty effect: `addProperty("ADBE Samurai")` | The first-party match-name table lists `ADBE Samurai` [doc]. That it can be added on 17.5 is [needs-test; the probe checks it]. |
| Paint selection strokes (foreground/background) | **No** | The scripting API has no call for creating paint or roto strokes. Strokes are made only by tool input in the Layer panel [inferred from the scripting guide having no such API; the probe dumps the effect's property tree to confirm]. |
| Propagation / span / re-propagate | **No** | Propagation runs in the Layer panel as the user scrubs. No scripting call or menu command exists [inferred]. The probe tries `app.findMenuCommandId("Propagate")`. |
| Freeze / Unfreeze | **No** | Freeze is a button in the Layer panel, not a menu item [doc: helpx describes it as a button that caches the segmentation]. No command ID is known [inferred]. The probe checks `findMenuCommandId("Freeze")`. |
| Refine Edge tool strokes | **No** | Same as the selection strokes. |
| Effect parameters of Roto Brush & Refine Edge (feather, contrast, shift edge, reduce chatter, motion blur, decontaminate) | Probably yes | They are ordinary effect properties [inferred, probe]. |
| **Refine Soft Matte** (`ADBE RefineMatte2`), **Refine Hard Matte** (`ADBE RefineRBMatte`), **Set Matte** (`ADBE Set Matte3`), Matte Choker, Simple Choker | **Yes** | Listed with match names in the first-party effects table [doc]. These are layer effects that refine *whatever alpha the layer already has*. |
| Track matte | Yes: `AVLayer.trackMatteType` is read/write before 23.0. `setTrackMatte()` exists only from 23.0. | ae-scripting docs [doc]. |
| Render the frozen matte to files | Yes, through the render queue and output-module templates. | Standard API [doc]. |

### 1.3 What "guided native fallback" can honestly mean

On 17.5 the native fallback cannot be automated end to end. The selection, propagation, freeze and
refine strokes stay manual. The tool can do the following:

1. **Guided Roto Brush (manual core, scripted edges).**
   - Before: the script duplicates nothing. It selects the layer, opens it with `openInViewer()`
     [needs-test on 17.5] and shows a checklist in the panel: "stroke the base frame, scrub forward,
     fix drift, Freeze".
   - After: the script detects the frozen effect (via the probe property tree), sets the refine
     parameters, sets up a render of the matte (alpha-only output module) and brings that matte back
     into our pipeline. Our metrics and QC then treat it exactly like a model matte.
   - Measure **corrections per minute** and **minutes of user time per footage minute** so the native
     path can be compared with SAM 2 honestly.
2. **Native soft-alpha with no downloads.** Take a binary or feathered matte from any source (a native
   Roto Brush render, a rough mask, or a later SAM 2 mask) and build this stack on the *source* layer:
   `Set Matte` (take the alpha from the matte layer) → `Refine Soft Matte` (edge refinement,
   decontamination, motion blur). Every step can be added by script [doc]. Quality and speed on 17.5
   are [needs-test]. It also works as a fallback for the ViTMatte stage, with no Python involved.

Do not claim more than that. "Native automatic roto" is not possible on 17.5.

---

## 2. Local automatable video segmentation

### 2.1 SAM 2 / SAM 2.1 (facebookresearch/sam2)

**Licence.** Code and checkpoints are Apache-2.0. The `cc_torch` part is BSD-3-Clause [doc: README].
The weights are not gated (HF `facebook/sam2.1-hiera-large`: `gated: false`, `license: apache-2.0`)
[measured, HF API].

**Checkpoints.** Byte sizes are from HEAD requests to `dl.fbaipublicfiles.com/segment_anything_2/092824/`
[measured]. Params, FPS and J&F are from the README [doc]; the FPS figures are for an A100 with
torch 2.5.1 and compile.

| Checkpoint | Size | Params | FPS (A100) | SA-V test J&F | MOSE val J&F |
|---|---|---|---|---|---|
| sam2.1_hiera_tiny.pt | 156,008,466 B (156.0 MB) | 38.9 M | 91.2 | 76.5 | 71.8 |
| sam2.1_hiera_small.pt | 184,416,285 B (184.4 MB) | 46 M | 84.8 | 76.6 | 73.5 |
| sam2.1_hiera_base_plus.pt | 323,606,802 B (323.6 MB) | 80.8 M | 64.1 | 78.2 | 73.7 |
| sam2.1_hiera_large.pt | 898,083,611 B (898.1 MB) | 224.4 M | 39.5 | 79.5 | 74.6 |

**Requirements.** `python>=3.10`, `torch>=2.5.1`, `torchvision>=0.20.1`, numpy, tqdm, hydra-core, iopath
and pillow [doc: setup.py]. On Windows the README "strongly recommends" WSL [doc].

The CUDA extension (connected components, used for hole filling) is optional:
- `SAM2_BUILD_CUDA=0` skips building it [doc: setup.py].
- If the build fails it "can be ignored" [doc].

Python 3.13 is not named but is allowed by `>=3.10`. Native Windows with Python 3.13 is
**[needs-test]**: hydra config lookup, SDPA kernel availability on the Windows wheel, and bf16 autocast.

`vos_optimized=True` (full-model `torch.compile`, from the 2024-12-11 release) needs Triton. Triton has
no official Windows wheel, so on this machine **assume no compile** [inferred]. SAM 2's last commit on
`main` is 2b90b9f5 (2024-12-16) [measured, GitHub API]. Pin it.

**Video predictor API.** Read from `sam2/sam2_video_predictor.py` on `main` [doc: code]:
- `init_state(video_path, offload_video_to_cpu=False, offload_state_to_cpu=False, async_loading_frames=False)`
  accepts an MP4 (through `decord`) or a folder of `<idx>.jpg` files.
- `add_new_points_or_box(state, frame_idx, obj_id, points=None, labels=None, clear_old_points=True, normalize_coords=True, box=None)`
  returns `(frame_idx, obj_ids, video_res_mask_logits)`.
- `add_new_mask(state, frame_idx, obj_id, mask)` seeds an object from a mask. Chunk joins use this.
- `propagate_in_video(state, start_frame_idx=None, max_frame_num_to_track=None, reverse=False)`
  yields `(frame_idx, obj_ids, mask_logits)`.
- `clear_all_prompts_in_frame`, `remove_object` and `reset_state` are also available.
- **Corrections:** call `add_new_points_or_box(..., frame_idx=f, clear_old_points=False)` on a frame that
  was already tracked. That frame becomes a conditioning frame. Then call
  `propagate_in_video(start_frame_idx=f, max_frame_num_to_track=span)` forward, and again with
  `reverse=True` back to the previous keyframe. Frames outside the span keep their old outputs [doc: code].
- **Multi-object:** each object has a caller-chosen integer `obj_id`, mapped internally to an index.
  The current code says "We always allow adding new objects (including after tracking starts)" [doc: code].
  Outputs come back per object. Masks may overlap unless `non_overlap_masks=True`.
- The outputs are **mask logits** at video resolution, upsampled from a 256² low-res mask decoded at an
  input of **1024×1024** (`image_size: 1024` in the config) [doc: code/config]. Every source, 1080p or
  4K, is resized to 1024². **SAM 2 edges are therefore never finer than about 1/1024 of the frame.** A
  sigmoid of the logits is a confidence, not an alpha [inferred]. This is why stage 3 exists.

**Memory behaviour** [inferred from code; numbers to verify in the experiment]:
- **Frames.** `init_state` loads *every* frame up front as a float32 tensor of 3×1024×1024
  (12.6 MB per frame). Frames go to the GPU unless `offload_video_to_cpu=True`.
  `async_loading_frames` only defers the loading; it does not bound it.
  - 1 minute at 30 fps is 1,800 frames, which is **22.6 GB**. That will not fit in RAM or VRAM here.
- **Per-object state per tracked frame.** About 0.8 MB: `maskmem_features` is 64×64×64 bf16 (0.5 MB)
  and `pred_masks` is 256² fp32 (0.26 MB), plus object pointers. It lives on `storage_device`, which is
  CPU when `offload_state_to_cpu=True`, and it grows linearly with the frames tracked.
- **Model VRAM at 1024².**
  - Weights in fp32 take about the checkpoint size.
  - Activations with bf16 autocast are estimated at **about 1.5 GB (tiny), 1.7 GB (small), 2.5 GB (base+) and 4 GB (large)** [inferred, needs-test].
  - Source resolution does not change SAM 2 VRAM, because the input is always 1024². It does change decode RAM and the upsampled output.
- **Community reports.** The Kdenlive bug 499563 and a Hugging Face forum thread report OOM and VRAM
  that keeps growing on long clips unless both video and state are offloaded [doc, secondary].

**Chunking with overlap and identity across joins** (design; [needs-test] in section 8):
1. **Chunk length N from measured headroom.** At job start, read free RAM (`GlobalMemoryStatusEx`) and
   free VRAM (`torch.cuda.mem_get_info`). Reserve 3 GB of VRAM and 1.5 GB of RAM for AE and the
   desktop. Then:
   `N = floor(0.5 * (freeRAM - 1.5 GB) / (12.6 MB + 0.8 MB * objects))` when frames and state are on the CPU.
   - With 7 GB free and 2 objects this gives N ≈ 190. **Use N = 150.**
   - After the first chunk, recompute from the measured peaks: `torch.cuda.max_memory_reserved` and
     the process peak working set.
2. **Overlap K = 16 frames.** That is at least 2 × `num_maskmem` (7), so the next chunk's memory bank
   is made only of its own frames by the end of the overlap.
3. **Seeding the next chunk.**
   - Seed with `add_new_mask` at the start of the overlap, using the previous chunk's mask for each `obj_id`.
   - Add **anchor frames**: the latest user-confirmed keyframe of each object (its image and its final
     mask), prepended as extra frames 0..a-1. The user's own corrections then stay conditioning
     memory in every chunk.
   - `obj_id`s are stable integers kept in the manifest, so identity is carried by id and not by order.
   - Whether non-contiguous anchor frames help or hurt is the main [needs-test].
4. **The join.** In the overlap, compute IoU between the old and new masks for each object. Switch to
   the new chunk at the overlap frame with the highest IoU. If that IoU is below 0.85, mark the join
   `needs_review` in the manifest, and the UI jumps the user there.
5. **Objects absent at the seed frame** (out of frame or occluded) are seeded only by their anchors.
   Re-entry then relies on SAM 2's memory of the conditioning frames. The `occlusion_reentry` fixture
   tests this.
6. **Making the frame tensor lazy.** `inference_state["images"]` only needs `__getitem__`;
   `AsyncVideoFrameLoader` shows this. A lazy loader with an LRU cache that decodes JPEGs on demand would
   bound frame RAM regardless of N [inferred from code, needs-test]. If it works, chunking is only needed
   for state growth and resume points.

### 2.2 SAM 3 and SAM 3.1 (facebookresearch/sam3)

- **Releases.** SAM 3 came out in November 2025 (arXiv 2511.16719; HF `facebook/sam3` last modified
  2025-11-20). **SAM 3.1 "Object Multiplex"** came out on 2026-03-27; it is a shared-memory multi-object
  tracker, "significantly faster" [doc: README]. The repo was still being updated on 2026-12-11 [measured].
- **Licence.** The custom **SAM License** (last updated 2025-11-19). It grants a "non-exclusive,
  worldwide, non-transferable and royalty-free limited license". It does not forbid commercial use. It
  does have trade-control and ITAR exclusions, terms on redistribution and indemnity, and Meta may
  terminate it [doc: HF LICENSE]. This is not legal advice.
- **Gating.** `gated: manual`. Access must be requested on HF (name, date of birth, country,
  affiliation), and downloading needs an HF token [doc + measured].
- **Size.** `sam3.pt` is 3,450.1 MB; `sam3.1_multiplex.pt` is 3,502.8 MB; there are 848 M params
  [measured/doc].
- **Requirements.** Python ≥3.12, torch ≥2.7, CUDA ≥12.6 [doc].
- **API.** It is session based: `build_sam3_video_predictor().handle_request({type: start_session | add_prompt ...})`.
  Text-concept prompts plus point refinements in notebooks [doc]. The point/box request format is not in the README.
- **Verdict.** Not v1. The checkpoint is about 11 times base+ and has a gated, custom licence. Its
  headline feature, open-vocabulary text prompts, is not needed for click-to-select roto. VRAM on a
  12 GB card with AE running alongside is unknown. Revisit it only if base+ fails the thresholds on
  real footage and the owner accepts the SAM License and the HF gating.

### 2.3 Other candidates

| Model | Licence | Prompts | Notes | Verdict |
|---|---|---|---|---|
| **Cutie** (hkchengrex/Cutie) | MIT [measured, GitHub API] | A mask on the first frame (any frame through the API); no clicks in the scripting API [doc] | `max_internal_size` sets the working resolution. Bounded long-term memory is built for long videos [doc/inferred]. Weights: cutie-base-mega 140.4 MB, small 115.2 MB [measured]. Tested on Ubuntu only [doc]. | **Phase-2 candidate for long clips.** Seed it from SAM 2 masks. |
| XMem | MIT [measured] | Mask | Superseded by Cutie from the same author; 249 MB [measured]. | No |
| EfficientTAM (yformer) | Apache-2.0 [doc] | Points, box, mask (adapted from the SAM 2 code) [doc] | Mobile-oriented; only `efficienttam_s` is named. Last update 2025-01-05 [doc]. | No. It brings little over SAM 2.1 tiny here. |
| SAMURAI | Apache-2.0 [doc] | **One box on the first frame only**. Mask prompts are "incoming" [doc] | SAM 2.1 weights plus a Kalman motion prior. One object, no corrections. | No. It cannot take a user correction. |

### 2.4 Choice

- **Primary: SAM 2.1 base+.** Settings: `offload_video_to_cpu=True`, bf16 autocast, chunked as in 2.1.
- **Low-memory fallback: SAM 2.1 tiny** with `offload_state_to_cpu=True` as well. Same code, 156 MB.
  - It is selected automatically when free VRAM is under 5 GB, for example when AE is holding the GPU.
  - It is also selected when the base+ chunk calibration predicts N < 60.

---

## 3. Soft alpha: mask → matte

A binary mask, even one that is feathered, cannot represent the following: hair strands, motion blur
(the alpha is the *temporal average* of coverage), semi-transparent material, or fractional coverage
at 1–2 px edges. The `binary_vs_soft_gt` self-test shows this: the region is perfect (J = 1.0), but the
band SAD is about 2 times the feathered baseline and the alpha check fails [measured, section 5].

| Option | Takes a guide? | Objects | Temporal | Licence | Size | VRAM | Verdict |
|---|---|---|---|---|---|---|---|
| **ViTMatte** (hustvl, also in HF transformers as `VitMatteForImageMatting`) | **Trimap** | Any | Per image: none, so it can flicker | Code MIT [measured]. HF weights tagged Apache-2.0 [measured]. **Trained on Composition-1k** (Adobe Deep Image Matting data, distributed for research use). The commercial-use status of the weights is unclear [inferred]. | small 103.3 MB, base 386.8 MB [measured] | 1080p full frame [needs-test]. Tile or crop to the band bounding box if needed. | **v1 alpha stage** |
| **MatAnyone** (2025) / **MatAnyone 2** (CVPR 2026, code 2026-03) | Mask on the **first frame** (MatAnyone 2 builds on Cutie) | Built and trained for **humans** [doc] | Strong (memory propagation) | **S-Lab License 1.0: "use for non-commercial purpose"**; commercial use needs the authors' permission [doc: LICENSE.txt] | 141.4 MB each [measured] | Not stated. The inference script loads the **whole video** into memory and has `--max_size` [doc: code] | **Optional, people only, licence-gated** |
| RobustVideoMatting | **No guide** | Humans only | Recurrent, stable | **GPL-3.0** [measured] | mobilenetv3 15.2 MB, resnet50 107.9 MB [measured] | Low | No. It cannot be told *which* subject, and it is GPL. |
| BiRefNet (matting variants) | **No guide** (salient object) | Any salient | Per image | MIT [measured] | lite-matting 89.0 MB, HR-matting 444.5 MB, matting 884.9 MB (HF, updated 2026-08-29) [measured] | Medium to high | No for v1. A possible later edge-refiner, *intersected with the SAM band*. |

**Recommended stage** [design; quality is needs-test]:
1. **Build a trimap from the SAM mask** at full resolution, from the original frame:
   - Foreground = the mask eroded by r_in. Background = outside the mask dilated by r_out. The rest is unknown.
   - Defaults: r_in = 4 px and r_out = 12 px at 1080p, scaled with resolution.
   - **Widen r_out along the motion direction** in proportion to the mask's optical-flow magnitude, so
     motion blur falls inside the unknown band.
2. **Run ViTMatte-small** on the band's bounding-box crop, padded to a multiple of 32, in fp16.
   Paste the result back. Pixels outside the band keep the trimap value.
3. **Temporal stabilisation in the band only.** Blend 0.3 × the flow-warped previous alpha into the
   current alpha wherever the warp is valid (the forward-backward check from `metrics.warp_err`).
   Accept this step only if dtSSD and warp_err improve without band SAD getting worse.
4. **Foreground colour.** v1 does not decontaminate. RGB stays white and AE uses the original plate.
   The QC black/white composites show spill; the `semi_transparent` fixture makes it obvious.

**Skip the alpha stage** (deliver feathered binary) when any of these holds:
- The subject is hard-edged: products, vehicles, screens, graphics, architecture. On these fixtures the
  baseline is already within 10% of what the alpha stage gives (`THRESHOLDS.skip_alpha_stage_if`).
- The matte only limits an effect, as a garbage matte, a colour-correction holdout or a blur mask.
- It is an interactive proxy preview.
- The ViTMatte band output fails `alpha_pass` against the binary+feather baseline on the clip's QC
  frames. A worse alpha is never shipped.

---

## 4. Pipeline design for this machine

```
[AE panel] --job.json--> [worker process, one per job] --matte PNGs + manifest--> [AE importer JSX]
             interactive: proxy decode, SAM 2 at 1024², previews labelled PROXY
             final:       original decode at full res -> SAM 2 (1024²) -> trimap -> ViTMatte at full res -> 16-bit PNG
```

**Proxy and full resolution.**
- **Interactive pass.**
  - Decode a proxy with ffmpeg (short side 540, JPEG q2) for scrubbing and clicking.
  - Store clicks and boxes in **normalised 0..1 coordinates**, so they move to full resolution unchanged.
  - Every preview frame and file name is marked **PROXY**, and the manifest records
    `"resolution_class": "proxy"`.
  - The AE importer refuses to attach a proxy-class matte as final.
- **Final pass.**
  - Decode the **original** stream frame-exactly:
    `ffmpeg -i src -map 0:v:0 -fps_mode passthrough -f rawvideo -pix_fmt rgb48le` (rgb24 for 8-bit sources), piped.
  - Frame k is the k-th decoded frame. Check the count against `ffprobe -count_frames nb_read_frames`
    and fail on any mismatch.
  - SAM 2 receives a 1024² resize of the full-resolution frame. ViTMatte uses the full-resolution pixels.
- **VFR sources** (phone footage):
  - Detect them with an ffprobe packet-pts delta spread > 1%.
  - Stop and offer a CFR intermediate that AE and the worker both use.
  - AE 17.5's interpretation of VFR may not match ffmpeg's frame order [needs-test]. Never guess.

**Chunk size and overlap:** see 2.1. Calibrate from measured headroom, recompute after the first chunk,
and keep 3 GB of VRAM free for AE.

**Job manifest (cache validity).** Every cache key is the sha256 of canonical JSON built from the following:

```json
{
  "schema": 1,
  "source": {"path": "...", "size": 0, "mtime_ns": 0, "head_tail_sha256": "first+last 8 MiB",
             "stream": {"codec": "", "w": 0, "h": 0, "pix_fmt": "", "r_frame_rate": "", "avg_frame_rate": "",
                        "nb_read_frames": 0, "start_pts": 0, "vfr": false}},
  "range": {"first_frame": 0, "last_frame": 0},
  "objects": [{"obj_id": 1, "label": "subject"}],
  "prompts_sha256": "canonical JSON of every click/box/mask per frame per obj_id (normalised coords)",
  "segmenter": {"model": "sam2.1_hiera_base_plus", "weights_sha256": "", "code_commit": "2b90b9f5",
                "offload_video": true, "offload_state": false, "autocast": "bf16"},
  "matting": {"model": "vitmatte-small", "weights_sha256": "", "r_in": 4, "r_out": 12, "temporal": 0.3, "enabled": true},
  "chunking": {"N": 150, "K": 16, "anchors": true},
  "runtime": {"torch": "2.14.1+cu130", "worker_version": ""},
  "output": {"format": "png16_rgba_alpha_matte", "resolution_class": "final"}
}
```

**Checkpoint and resume.**
- Chunk key = job key core + chunk range + the prompts inside the range and its anchors + a hash of
  the seed mask.
- A chunk writes to `chunks/<key>.tmp/`. When it finishes, it writes `done.json` (frame count, per-frame
  png sha256) and then makes an atomic `rename` to `chunks/<key>/`. Resume skips chunks whose final
  directory exists and whose `done.json` validates.
- **After a correction**, re-propagate from the corrected frame. Stop early once the new masks match
  the old ones (IoU ≥ 0.98 for 8 consecutive frames). Downstream chunks then count as unchanged even
  though the seed bytes differ, because IoU is the measure, not hash equality.

**Cancellation.**
- The worker is a **separate process**. Process exit is the only reliable way to free VRAM.
- The worker polls a `cancel` flag file (or stdin) between frames. On cancel it finishes the current
  frame, deletes the `.tmp` chunk and exits with code 2.
- Completed chunks stay valid for resume.

**Output format for AE 17.5.**

| Format | Verdict | Reason |
|---|---|---|
| **PNG sequence, 16-bit RGBA, RGB = white, A = matte** | **Use** | PNG alpha is *straight* by specification. AE imports 8/16-bit PNG sequences [doc: AE supported formats, from memory; helpx returned 403 to the fetcher]. The matte sits in the **alpha channel, which AE colour management does not convert**, whereas a greyscale RGB matte can be shifted by a working space or linearisation [inferred, needs-test]. It is lossless, has no codec dependency, and each frame is a separate file, which resume relies on. |
| ProRes 4444 (ffmpeg `prores_ks -profile:v 4444 -pix_fmt yuva444p10le`) | Do not use for v1 | AE on Windows decodes ProRes, but ffmpeg-written ProRes alpha is sometimes misread (alpha ignored or premultiplied guess) [inferred, needs-test]. The RGB goes through YUV. A single file breaks resume per chunk. |
| OpenEXR half float | Do not use | It is imported natively but is treated as linear (colour-management risk), files are larger, and nothing is gained for a [0,1] matte. |

**Bit depth.** 16 bpc. Tell the user that an **8 bpc AE project** quantises the matte at composite time
and recommend a 16 bpc project for soft edges.

**Frame rate, timecode and alignment** (ExtendScript on 17.5, all [doc] API):
- Import with `ImportOptions` + `sequence = true`. Then set
  `item.mainSource.conformFrameRate = srcItem.frameRate`. Otherwise AE uses the "Sequence Footage"
  preference, 30 fps by default.
- Set `item.mainSource.alphaMode = AlphaMode.STRAIGHT`.
- Use matte frame 0 = source decoded frame 0. Do not use source timecode: AE layer time ignores the
  file's timecode.
- Copy `startTime` and `stretch` from the source layer. If `timeRemapEnabled`, enable it on the matte
  layer and link it by expression to the source layer's `timeRemap`.
- If the source item has a non-native `conformFrameRate`, mirror it.

**Attaching non-destructively (17.5).**
- Add the matte layer to the comp, `moveBefore(srcLayer)`, then set `srcLayer.trackMatteType = TrackMatteType.ALPHA`.
  AE hides the matte's video. Do this inside one `app.beginUndoGroup`. Nothing is deleted or precomposed.
- Do **not** call `setTrackMatte()`: it is AE 23+ only.
- Alternative: put `Set Matte` (`ADBE Set Matte3`) on the source layer and point it at the matte layer
  by index. Layer order then does not matter.
  - Set Matte reportedly ignores the matte layer's own effects and masks [inferred, needs-test].
  - Use this route when the native `Refine Soft Matte` follows it in the same effect stack (section 1.3).

---

## 5. Evaluation plan (thresholds fixed before any model runs)

**Fixtures** (`worker/matte/fixtures.py`, numpy and opencv only):
- Every frame obeys I = αF + (1−α)B before 8-bit quantisation.
- Motion blur is the mean of 24 sub-frame coverages over a background that is static within the frame.
  With 12 sub-frames the stepping was visible at 64 px/frame.
- Each scenario writes:
  - 8-bit RGB PNGs, plus `source.mp4` (H.264 CRF 12) as pipeline input;
  - 16-bit **visible** GT alpha per object;
  - `meta.json` with automatic prompts (box plus the most interior point) on each object's first and re-entry frames.

| Scenario | What it stresses |
|---|---|
| `soft_disc` | A wide soft edge on a panning, textured and checkered background |
| `motion_blur` | A fast rotating rectangle with true temporal-average alpha |
| `semi_transparent` | A 60% "glass" body plus 1–2 px hair strands at 70% opacity (fractional coverage) |
| `crossing` | Two objects of **nearly the same colour** cross. Identity must come from memory, not colour. |
| `occlusion_reentry` | The object passes behind a static pillar, leaves the frame and re-enters |

**Metrics** (`worker/matte/metrics.py`):
- **J** (region IoU) and **boundary F** (DAVIS: tolerance 0.008 × diagonal), binary at 0.5.
- **SAD/1000**, **MSE** and **Grad/1000** (Gaussian derivative, σ = 1.4) over the whole frame and in the
  **unknown band** (fractional GT ∪ 10 px around the contour).
- **dtSSD** (×100): the RMS of the difference between predicted and GT temporal derivatives. It is
  motion-compensated by construction when GT exists: it is zero for a constant offset and large for flicker.
- **warp_err** for real footage with no GT: DIS optical flow, forward-backward occlusion check, mean
  |α_t − warp(α_t−1)| near the subject.
  - Farneback flow failed on flat-coloured subjects (it recovered 0.7 px of an 8 px motion).
  - DIS recovered 7.5 px [measured]. warp_err has a floor (about 0.05 on the self-test), so it is used **relatively** only.
- **failure_frames**: frames with J < 0.5. This counts identity loss, drop-out and slow re-entry.

**Thresholds** (`THRESHOLDS` in metrics.py; fixed now). "base" means GT binarised at 0.5 and feathered
by 1 px, which is what a perfect segmenter with no alpha stage would deliver.

| Check | Pass if |
|---|---|
| Segmentation | J ≥ 0.95 (≥ 0.90 on crossing and occlusion_reentry); F ≥ 0.90 (≥ 0.85); failure_frames ≤ 2 per object per clip (so re-entry is recovered within 2 frames); **0 identity swaps** |
| Alpha stage | band SAD ≤ 0.70 × base; band Grad ≤ 0.80 × base; dtSSD ≤ 1.10 × base |
| Performance at 1080p, AE open | segmentation ≥ 4 fps (base+) or ≥ 8 fps (tiny); full final pass ≤ 1.5 s/frame including matting; **peak VRAM ≤ 9.0 GB**; worker peak RAM ≤ 4.5 GB; zero frame-count mismatches |
| Real footage (no GT) | ≤ 6 corrections per footage minute for a "usable" verdict; warp_err no worse than base; QC sheets pass by eye on black, white and moving checker |

**Self-test** [measured on this machine, `python -I metrics.py selftest` → `SELFTEST OK`]:

| Case | Result |
|---|---|
| Perfect matte | J = F = 1, SAD = MSE = Grad = dtSSD = 0, passes both checks |
| 2 px too fat | J 0.886, F 1.0 (2 px is inside the 3 px DAVIS tolerance), SAD 0.69 |
| Binary vs soft GT | J 1.0, band SAD 0.39 vs base 0.197, `alpha_pass = false` |
| Constant +0.05 offset vs ±0.05 flicker | dtSSD 0.71 vs 5.19 |
| warp_err, GT vs ±0.15 flicker | 0.050 vs 0.153 |
| Object dropped for 6 frames | failure_frames = 6, `segmentation_pass = false` |
| Fixtures with GT as the prediction | All 5 scenarios pass segmentation and alpha |
| Binarised GT as the prediction (`semi_transparent`) | Fails all three alpha checks, as intended |

**How to measure each run:**
- **Time:** wall time per stage per frame (decode, SAM, trimap, matting, write).
- **Peak VRAM:** `torch.cuda.max_memory_reserved()`, plus 1 Hz `nvidia-smi` sampling to include the
  allocator and other processes.
- **Peak RAM:** the process `PeakWorkingSetSize`.
- **Corrections per minute:** logged by the panel.
- **QC sheets:** `metrics.py qc` (black, white, moving checker, alpha) every 8 frames.

---

## 6. Install plan (do not run until the owner approves; about 2.7 GB of downloads)

```powershell
# Keep uv's cache on D: so hardlinks work and torch is not stored twice across drives
$env:UV_CACHE_DIR = "D:\uv-cache"
cd "D:\Web-Projects\Ae Essentials plugin\worker"
uv venv .venv-matte --python 3.13

# 1) PyTorch CUDA 13.0 build (driver 621.24 supports CUDA 13.5). Pin the exact pair.
uv pip install --python .venv-matte "torch==2.14.1+cu130" "torchvision==0.29.1+cu130" --index-url https://download.pytorch.org/whl/cu130
#    torch-2.14.1+cu130-cp313-cp313-win_amd64.whl = 1,990,610,146 B; torchvision = 6,566,281 B [measured HEAD]
#    deps from the same index (numpy, pillow, sympy, networkx, jinja2, fsspec, filelock, typing-extensions): about 40 MB [inferred]

# 2) SAM 2 source at a pinned commit, no CUDA extension (optional hole-filling only)
git clone https://github.com/facebookresearch/sam2 third_party\sam2      # repo about 135 MB with history; use --depth 1 to save
git -C third_party\sam2 checkout 2b90b9f5ceec907a1c18123530e92e794ad901a4
$env:SAM2_BUILD_CUDA = "0"
uv pip install --python .venv-matte --no-build-isolation -e third_party\sam2   # hydra-core, iopath, tqdm: about 5 MB

# 3) Matting stage plus I/O
uv pip install --python .venv-matte "transformers==5.27.1" safetensors huggingface_hub opencv-python-headless   # about 25 MB

# 4) Weights (verify and record sha256 in the manifest)
mkdir models
curl.exe -L -o models\sam2.1_hiera_base_plus.pt https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_base_plus.pt   # 323,606,802 B
curl.exe -L -o models\sam2.1_hiera_tiny.pt      https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_tiny.pt        # 156,008,466 B
.venv-matte\Scripts\hf.exe download hustvl/vitmatte-small-composition-1k model.safetensors config.json preprocessor_config.json --local-dir models\vitmatte-small   # 103,294,572 B
Get-FileHash models\* -Algorithm SHA256

# 5) Smoke test
.venv-matte\Scripts\python.exe -c "import torch;print(torch.__version__, torch.cuda.is_available(), torch.cuda.get_device_name(0), torch.cuda.is_bf16_supported())"
```

**Totals.**
- Downloads: about **2.0 GB** of torch, about 0.07 GB of Python dependencies, about 0.04–0.14 GB of
  SAM 2 source, and **0.583 GB** of weights. That is **about 2.7 GB** in all.
- Disk: about 5 GB for the venv (CUDA libraries unpacked) [inferred], 0.6 GB for models and 0.1 GB for
  the source, so **about 6 GB on D:**. A uv cache on D: adds little through hardlinks. A cache on C:
  duplicates about 5 GB (uv warned about cross-drive hardlinks when it built the eval venv).

**Optional, only with the owner's explicit OK:**
- MatAnyone 2, `matanyone2.pth`, 141.4 MB, non-commercial licence.
- SAM 3.1, 3.5 GB, gated, needs an HF account approval.

**Rights note per weight file:**

| File | Licence and rights |
|---|---|
| `sam2.1_hiera_{tiny,base_plus}.pt` | Apache-2.0 (Meta). Commercial use allowed. Keep the licence and NOTICE when redistributing. Not gated. |
| `vitmatte-small-composition-1k/model.safetensors` | The HF card says Apache-2.0 and the code is MIT. **But** the weights were trained on Composition-1k, which is built from Adobe's Deep Image Matting dataset, released for non-commercial research [inferred]. Fine for private use. Before any distribution or paid client work, get a ruling or retrain or replace the model. |
| `matanyone2.pth` / `matanyone.pth` | **S-Lab License 1.0: non-commercial only** without the authors' permission [doc]. |
| `sam3.pt` / `sam3.1_multiplex.pt` | SAM License (custom, Meta). Royalty-free, but with trade-control, ITAR and indemnity terms, termination by Meta, and gated access [doc]. |
| `rvm_*.pth` | GPL-3.0. Fine for private use. Distributing it bundled forces GPL on the tool. |
| BiRefNet `*-matting` | MIT. |
| Cutie / XMem | MIT. |

---

## 7. Findings by confidence

**Documented**
- Roto Brush 2 is in 17.5. RB3 arrived in 24.0 and Object Matte in 26.2.
- The match names `ADBE Samurai`, `ADBE RefineMatte2`, `ADBE RefineRBMatte` and `ADBE Set Matte3` exist.
- `trackMatteType` is read/write before 23.0, and `setTrackMatte` is 23.0 or later.
- `conformFrameRate` and `alphaMode` are read/write.
- SAM 2.1 is Apache-2.0. Its API signatures are as quoted. New objects are allowed after tracking
  starts. The input is 1024². The README recommends WSL on Windows. `SAM2_BUILD_CUDA=0` is available.
- SAM 3 / 3.1: gated, SAM License, Python ≥3.12, torch ≥2.7.
- MatAnyone 1 and 2 are under the non-commercial S-Lab licence, and they need a first-frame mask.
- RVM is GPL-3.0. Cutie, XMem and BiRefNet are MIT. EfficientTAM and SAMURAI are Apache-2.0.

**Measured**
- All weight and wheel byte sizes and the HF gating flags.
- Torch wheel availability per CUDA index.
- Driver and CUDA 13.5, and 10.9 GB VRAM free at idle.
- The metric self-test and the fixture runs.

**Inferred**
- Roto Brush strokes, propagation and freeze cannot be scripted.
- The SAM 2 memory model: 12.6 MB per frame, about 0.8 MB per object per frame.
- VRAM per checkpoint.
- No torch.compile on Windows.
- Alpha is immune to AE colour management.
- The lazy frame loader trick.
- The rights status of the Composition-1k weights.

**Needs test**
- Native Windows Python 3.13: SAM 2 imports and runs at bf16.
- Real VRAM and fps for each checkpoint on the 3060 with AE open.
- Anchor-frame seeding across chunks.
- The ViTMatte band crop at 1080p (VRAM and quality).
- Native Refine Soft Matte on a scripted matte in 17.5.
- `openInViewer` in 17.5.
- How AE 17.5 interprets VFR.
- Set Matte versus the matte layer's own effects.

## 8. Unresolved limitations

- SAM 2's 1024² working resolution caps edge accuracy on 4K. The alpha stage carries all the fine
  detail, and ViTMatte is per frame, so temporal stability depends on the band stabiliser.
- No v1 model gives a *licence-clean, temporally consistent, any-object* video matte:
  - MatAnyone 2 is the best temporal matter but is non-commercial and human-trained.
  - ViTMatte is any-object but per frame, and the rights of its weights are unclear.
- There is no foreground colour decontamination in v1. Semi-transparent subjects keep background spill
  over new backgrounds; the QC sheets make it visible.
- On 17.5 the native path cannot be automated beyond setup and post-processing.
- The fixtures are synthetic. Hair realism, camera noise, compression and real motion blur still need
  3 real clips scored with warp_err, QC sheets and corrections per minute.

## 9. One practical experiment (first thing after approval, about 2 hours)

1. Generate fixtures at 1920×1080 with 120 frames each:
   `python -I fixtures.py --out D:\matte-fixtures --w 1920 --h 1080 --frames 120`
   - [measured] All 5 scenarios × 24 frames at 960×540 with 12 sub-frames took 42 s.
   - Allow about 30 minutes at 1080p with 120 frames and 24 sub-frames, or run 48 frames first.
2. A thin harness (about 80 lines, to be written then) runs SAM 2.1 **tiny** and **base+** on each
   fixture with the `meta.json` prompts. It applies chunking with **N = 40 and K = 8** so that 120
   frames create 3 joins, in two variants: (a) mask seed only, (b) mask seed + anchor frames. While
   running it logs fps, peak VRAM and peak RAM, **with AE 17.5 open and idle**.
3. Write predictions to `pred/<variant>/alpha/obj<k>/`, then run `metrics.py eval`.
   - Decision rule: base+ is primary only if it passes the segmentation thresholds on all 5 fixtures and
     the performance thresholds. Otherwise use tiny. If both fail on crossing or re-entry, test Cutie
     seeded from SAM 2.
   - Anchors are kept only if they reduce failure_frames at the joins.
4. Run ViTMatte-small on the base+ masks (band crop, fp16). The alpha stage is enabled by default only
   if it passes `alpha_pass` on `soft_disc`, `motion_blur` and `semi_transparent`. Otherwise the
   default is feathered binary, with ViTMatte as opt-in.
5. In AE 17.5, run `probe_rotobrush.jsx` on a hand-made Roto Brush layer. Import one 16-bit RGBA
   matte sequence with the conform and track-matte steps from section 4. To check frame alignment,
   attach the **GT** alpha of `motion_blur` to `source.mp4`, render the comp's alpha from AE, and run
   `metrics.py eval` against the GT. A one-frame offset shows up at once as large SAD and dtSSD. Do this
   in a 16 bpc project with a working space set.

## 10. Sources (all accessed 2026-12-12)

| Source | Version / date | Licence |
|---|---|---|
| https://github.com/facebookresearch/sam2 (README, `setup.py`, `sam2/sam2_video_predictor.py`, `sam2/utils/misc.py`, `configs/sam2.1/sam2.1_hiera_t.yaml`) | main @ 2b90b9f5 (2024-12-16), SAM 2.1 (2024-09-30) | Apache-2.0 |
| https://dl.fbaipublicfiles.com/segment_anything_2/092824/ (HEAD sizes) | 092824 | Apache-2.0 |
| https://huggingface.co/facebook/sam2.1-hiera-large (API) | modified 2025-08-15 | apache-2.0 |
| https://github.com/facebookresearch/sam3 and `RELEASE_SAM3p1.md` (referenced) | SAM 3.1, 2026-03-27 | SAM License |
| https://huggingface.co/facebook/sam3/blob/main/LICENSE, https://huggingface.co/facebook/sam3, https://huggingface.co/facebook/sam3.1 (API) | 2025-11-20 / 2026-03-27 | SAM License, gated manual |
| https://github.com/pq-yang/MatAnyone, https://github.com/pq-yang/MatAnyone2 (README, LICENSE.txt, pyproject, inference script, releases) | v1.0.0 2025-02-16; MatAnyone2 v1.0.0 2026-03-06 | S-Lab 1.0 (non-commercial) |
| https://github.com/PeterL1n/RobustVideoMatting (API, releases) | v1.0.0 2021-09-17 | GPL-3.0 |
| https://github.com/hustvl/ViTMatte; https://huggingface.co/hustvl/vitmatte-small-composition-1k, https://huggingface.co/hustvl/vitmatte-base-composition-1k | HF 2024-03-29 / 2023-09-21 | MIT code; HF tag apache-2.0 |
| https://github.com/ZhengPeng7/BiRefNet; https://huggingface.co/ZhengPeng7/BiRefNet-matting, `BiRefNet_HR-matting`, `BiRefNet_lite-matting` | HF 2026-08-29 / 2026-02-04 | MIT |
| https://github.com/hkchengrex/Cutie (README, releases v1.0) | 2023-10-19 | MIT |
| https://github.com/hkchengrex/XMem (releases) | 2022-07-06 | MIT |
| https://github.com/yformer/EfficientTAM | 2025-01-05 | Apache-2.0 |
| https://github.com/yangchris11/samurai | 2025-03-18 | Apache-2.0 |
| https://download.pytorch.org/whl/cu126, `/cu128`, `/cu129`, `/cu130`, `/cu132` torch and torchvision index pages (HEAD sizes); https://pypi.org/pypi/torch/json | torch 2.14.1 / 2.15.0 | BSD-3 |
| https://ae-scripting.docsforadobe.dev/matchnames/effects/firstparty/, https://ae-scripting.docsforadobe.dev/layer/avlayer/, https://ae-scripting.docsforadobe.dev/sources/footagesource/ | current docs | MIT (docs) |
| https://helpx.adobe.com/after-effects/using/whats-new/2021.html (October 2020 release), https://www.cgchannel.com/2020/10/adobe-ships-after-effects-17-5/ | AE 17.5 | n/a |
| https://www.cgchannel.com/2023/10/adobe-ships-after-effects-24-0/, https://community.adobe.com/t5/after-effects-beta-discussions/next-gen-rotobrush-now-available-in-the-after-effects-beta/m-p/13984477 | AE 24.0 | n/a |
| https://community.adobe.com/announcements-532/new-in-beta-object-matte-in-after-effects-1550754, https://community.adobe.com/announcements-527/after-effects-26-2-is-here-1557377, https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/object-matte.html | AE 26.2 (helpx returned 403 to the fetcher; content from search snippets) | n/a |
| https://bugs.kde.org/show_bug.cgi?id=499563, https://discuss.huggingface.co/t/sam2-video-streaming-vram-usage-keeps-increasing-until-oom/168526 | secondary reports | n/a |
