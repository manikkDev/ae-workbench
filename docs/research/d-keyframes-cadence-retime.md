# D. Keyframes, cadence and retiming: research and prototypes

Date: 2026-12-12. Target: After Effects 2020 (17.5), Windows 11. After Effects and aerender were **not** launched; nothing here was run inside AE.

This covers three separate diagnoses:
1. Redundant AE property keyframes (`host/lib/keyReduce.js`).
2. Repeated decoded source frames and cadence (`worker/cadence/cadence.py`).
3. Retiming artifacts in generated frames (`worker/cadence/retime_*.py`).

## Versions and environment

| Item | Version / state |
|---|---|
| After Effects | 2020 (17.5), installed at `C:\Program Files\Adobe\Adobe After Effects 2020`; not launched |
| Twixtor | 7.0.3. Source: `C:\Program Files\REVisionEffects\Twixtor7AE\.updater\update.ini` (`version_id = 70003`). Plug-ins are in `C:\Program Files\Adobe\Common\Plug-ins\7.0\MediaCore\Twixtor7AE\` (`Twixtor_64.aex`, `TwixtorPro_64.aex`, `TwixtorProVectorsIn_64.aex`, `CreateMotionVectors_64.aex`). **Licence state unknown.** Not checked, because that would need AE. |
| ffmpeg / ffprobe | 9.0.2-full_build (gyan.dev) |
| Node | 22.22.2 |
| Python | 3.13, uv venv `worker/.venv-cadence` with numpy 2.5.5 and opencv-python-headless 5.1.0 |

## Sources (all accessed 2026-12-12)

- AE scripting, Property object (`keyValue`, `keyTime`, `keyIn/OutInterpolationType`, `keyIn/OutTemporalEase`, `keyIn/OutSpatialTangent`, `keyRoving`, `keyTemporalContinuous/AutoBezier`, `keySpatialContinuous/AutoBezier`, `numKeys`, `isSpatial`, `dimensionsSeparated`, `isSeparationLeader/Follower`, `expression`, `expressionEnabled`, `removeKey`, `nearestKeyIndex`, `setInterpolationTypeAtKey`): https://ae-scripting.docsforadobe.dev/property/property/ (anchors such as `#propertykeyroving`, `#propertyremovekey`).
- KeyframeEase (`new KeyframeEase(speed, influence)`, influence 0.1..100): https://ae-scripting.docsforadobe.dev/other/keyframeease/
- AVLayer (`frameBlendingType` = `FrameBlendingType.FRAME_MIX | NO_FRAME_BLEND | PIXEL_MOTION`, `frameBlending` read-only, `timeRemapEnabled`, `canSetTimeRemapEnabled`): https://ae-scripting.docsforadobe.dev/layer/avlayer/
- CompItem (`frameBlending` r/w is the comp's Frame Blending switch; `frameDuration`): https://ae-scripting.docsforadobe.dev/item/compitem/
- Layer match names (`ADBE Time Remapping`, `ADBE Position`, `ADBE Position_0/1/2`, `ADBE Scale`, `ADBE Opacity`, `ADBE Anchor Point`, `ADBE Rotate X/Y/Z`): https://ae-scripting.docsforadobe.dev/matchnames/layer/avlayer/
- First-party effect match names (`ADBE Timewarp`, `ADBE OFMotionBlur` (Pixel Motion Blur), `ADBE Echo`, `ADBE Posterize Time`, `ADBE Time Displacement`): https://ae-scripting.docsforadobe.dev/matchnames/effects/firstparty/
- Expressions, Property members (`numKeys`, `key(index)`, `key(markerName)`, `nearestKey(t)`, `loopIn/loopOut/loopInDuration/loopOutDuration`; `nextKey`/`previousKey` were added in AE 26.0 and do not exist in 17.5): https://ae-expressions.docsforadobe.dev/objects/property/
- Adobe HelpX "Time-stretching and time-remapping" (https://helpx.adobe.com/after-effects/using/time-stretching-time-remapping.html) and "Time effects" (https://helpx.adobe.com/after-effects/using/time-effects.html). **Both returned HTTP 403 to automated fetches, so they were not read.** I took the Timewarp parameter wording from an archived copy of the AE CS3 manual (https://manualsdir.com/manuals/753848/adobe-after-effects-cs3.html?page=540) and from search snippets. Re-check it against the 17.5 UI.
- Adobe community thread on Pixel Motion artifacts: https://community.adobe.com/t5/after-effects-discussions/frame-blending-artifacts-with-pixel-motion-on-uncompressed-source/td-p/13482840
- RE:Vision Twixtor user manual (installed copy, the primary source used here): `C:\Program Files\REVisionEffects\Twixtor7AE\Twixtor7AEManual\TwixtorUsersManual.htm` (also `TwixtorProUsersManual.htm`). Product page: https://revisionfx.com/products/twixtor/
- Twixtor match names and parameter names: read from the installed `.aex` PiPL resources and UI string tables with a byte search (Python `re` over the files). Nothing was executed.

---

## A. Keyframes: redundant-key reduction

### API facts that shape the design (AE 17.5 ExtendScript)

| API | Relevance |
|---|---|
| `keyInInterpolationType(i)` / `keyOutInterpolationType(i)` | Return `KeyframeInterpolationType.LINEAR / BEZIER / HOLD`. The segment from key a to key b is a straight line only when **a's out side and b's in side** are both LINEAR. |
| `keyIn/OutTemporalEase(i)` | An array of `KeyframeEase` (1 element, or 2 for TwoD / 3 for ThreeD non-spatial). Only meaningful on Bezier sides. The module ignores it because it never touches Bezier keys. |
| `keyIn/OutSpatialTangent(i)` | Spatial properties only (throws otherwise). A non-zero tangent bends the motion path, so a key with one is protected. |
| `keySpatialAutoBezier/Continuous(i)` | An auto-Bezier key recomputes its tangents from its neighbours. Removing a neighbour could change the path, so these keys are protected and also block their neighbours. |
| `keyRoving(i)` | Spatial only; the first and last keys cannot rove. A roving key's time is derived from its neighbours, so removing **any** key can retime it. The module protects the whole property if any key roves. |
| `dimensionsSeparated` / `isSeparationLeader` / `isSeparationFollower` | With Position separated, the leader's keys are not the animation. Reduce each `ADBE Position_0/1/2` follower as a 1-D property instead. |
| `removeKey(i)` | Later indices shift down. Remove from the highest index to the lowest (the module returns indices sorted that way). |
| Expressions `numKeys`, `key(i)`, `nearestKey(t)`, `loopIn/loopOut(type, numKeyframes)` | Removing a key changes what these return (`loopOut("cycle", 2)` counts keys). If any expression mentions keys, nothing is removed. |

### Module: `host/lib/keyReduce.js` (pure ES3, no AE objects)

- **Call:** `KeyReduce.analyze(keys, prop)`. It returns `{ removable: [AE 1-based indices, descending], keys: [{index, removable, reason}] }`, with one reason per key.
- **Rule:** an interior key K is removable only when all of these hold. Let A be the last **kept** key and B the next key.
  - A.out is LINEAR, every key between A and B is LINEAR on both sides, and B.in is LINEAR.
  - **Every** key between A and B, including keys already marked removable, lies on the line A→B in value-versus-time, per dimension, within tolerance.
  - Checking against the kept anchor rather than the immediate neighbours stops tolerance from drifting along a chain of keys. There is a test for this.
- **Spatial properties:** all involved tangents must be zero, with no auto or continuous Bezier.
- **Always protected:**
  - endpoints;
  - HOLD and Bezier/eased keys;
  - a linear key whose neighbour side is Bezier;
  - any key equal in value to a neighbour (it bounds a hold);
  - every key, when any key roves, when an expression references keys, on a separated leader, or when the value type is unsupported (shape, text, marker, etc.).
- **Tolerance per unit:** pixels 1e-3, degrees 1e-4, percent 1e-4, colour 1e-6, generic 1e-6, overridable with `prop.tolerance`. These values absorb float noise only. They are not a visual threshold.
- **Reference evaluator:** `KeyReduce.evaluate(keys, t)` evaluates LINEAR and HOLD segments (it returns null on Bezier) so the host can self-check before calling `removeKey`.

Host adapter sketch (ExtendScript; not run here):

```js
function T(t){ return t===KeyframeInterpolationType.LINEAR?"LINEAR":t===KeyframeInterpolationType.HOLD?"HOLD":"BEZIER"; }
var keys=[], i; for(i=1;i<=p.numKeys;i++){ var k={time:p.keyTime(i),value:p.keyValue(i),inType:T(p.keyInInterpolationType(i)),outType:T(p.keyOutInterpolationType(i))};
  if(p.isSpatial){k.roving=p.keyRoving(i);k.inSpatialTangent=p.keyInSpatialTangent(i);k.outSpatialTangent=p.keyOutSpatialTangent(i);k.spatialAutoBezier=p.keySpatialAutoBezier(i);k.spatialContinuous=p.keySpatialContinuous(i);}
  keys.push(k);}
var r=KeyReduce.analyze(keys,{isSpatial:p.isSpatial,unit:"pixels",expressions:[p.expressionEnabled?p.expression:""].concat(projectExprsMentioning(p))});
app.beginUndoGroup("Reduce keys"); for(i=0;i<r.removable.length;i++) p.removeKey(r.removable[i]); app.endUndoGroup();
```

### Tests

Command: `node worker/cadence/tests/keyReduce.test.js`

Result: **26/26 cases pass, 17,201 between-frame samples verified, ES3 lint clean.**

- **Removal counts on known redundant keys:**
  - 6-key 1-D ramp: 4 removed.
  - 2-D uneven-time scale: 2 removed.
  - 3-D spatial with zero tangents: 1 removed.
  - Float noise inside tolerance: 1 removed.
  - Separated X Position follower: 1 removed.
- **Protected cases (zero changes):** 16 cases. These cover endpoints only, a single key, holds, eased keys, linear-between-Bezier, roving, equal-value plateaus, `numKeys`/`loopOut`/`nearestKey` expressions, non-zero tangents, spatial auto-Bezier, value collinear but not time-collinear, separated leader, shape values, and a key just outside tolerance.
- **Mixed cases (exact index lists):** linear/Bezier/linear, ramp/plateau/ramp, slope change, a drift chain, and a hold inside linear runs.
- **Curve-equivalence check:** the original and reduced curves are sampled every 1/240 s across each fixture, which includes sub-frame positions at 24, 30 and 60 fps. They match within 2× tolerance, and Bezier segments are confirmed unchanged.
- **ES3 lint:** the test rejects `=>`, `let`, `const`, template strings, `forEach/map/filter/reduce/indexOf`, `JSON.`, `Object.keys`, `.trim(`, trailing commas, `class` and spread in the module source.

### Limitations (A)

- Bezier keys that happen to be redundant are never removed; that would need ease or speed math.
- Shape paths, text and marker values are unsupported, so they are protected.
- The host must collect **other** layers' expressions that reference the property (for example `thisComp.layer("x").position.key(2)`) and pass them in `prop.expressions`. If it does not, those references are missed.
- The ES3 check is a lint, not a real ES3 parse. Load the file once in ExtendScript Toolkit or AE to confirm.

---

## B. Cadence: repeated decoded frames

### Design (`worker/cadence/cadence.py`, CLI → JSON, read-only)

**Decoding.** One ffmpeg process runs two outputs:
- a full-resolution `framemd5`, which gives true exact repeats;
- a 160-px-wide gray `rawvideo` pipe, area-scaled, with `-fps_mode passthrough` so frames are neither dropped nor duplicated.

Only the previous frame is held in memory. Each frame keeps a few scalars plus a 32-bin histogram. Presentation timestamps come from ffprobe packet `pts_time`, sorted. If the packet count and the decoded count disagree, the report carries a warning. The tool never writes media; temporary files go in a TemporaryDirectory.

**Links.** Each frame i gets one link to frame i-1:

| Link | Meaning | Test |
|---|---|---|
| E | Exact repeat | Full-res md5 equal |
| N | Compression near-duplicate | Every 8×8 block's mean \|diff\| ≤ 4 and, in a moving shot, ≤ 0.35 × the shot's 75th-percentile block_max |
| H | Held drawing under a camera move | ≥ 50% of blocks changed, and every block is explained per pixel by either "did not move" (held cel or overlay) or "moved by one of the top-4 phase-correlation shifts" (max block residual ≤ 6) |
| C | Hard cut | Luma-histogram distance ≥ 0.30 and mean \|diff\| ≥ 12 |
| F | Flash | 1–2 frames ≥ 20 luma brighter than both sides, with the frames either side matching each other (histogram distance < 0.25). Flash frames are never counted as cuts. |
| M | Change | Anything else |

**Groups.**
- Frame-level groups join E and N links (repeated decoded frames).
- Drawing-level groups also join H links (held artwork).
- Per shot (cuts split shots), group lengths are classified as `still`, `motion`, `on_twos`, `on_threes`, `pulldown_3_2` (alternating 3/2, ≥ 80% regular) or `irregular`.
- A long hold inside a moving shot (≥ 8 frames and ≥ 4× the median group length) is an `editorial_freeze`.
- VFR is flagged when any pts delta is more than 10% off the median.

**Actions and mapping.** Only frame-level repeats ever get an action:

| Case | Action | Protected | Confidence |
|---|---|---|---|
| Pulldown | `drop` (decimate to source cadence) | No | The pattern regularity |
| Isolated repeat in a moving shot (stutter) | `replace_with_interpolated` | No | 0.6 (never automatic) |
| `still_hold`, `on_twos`, `on_threes`, `editorial_freeze`, `irregular_hold`, held drawing under a camera move | None | **Yes, by default** | — |

Only unprotected proposals with confidence ≥ 0.9 count as automatic. `proposed_mapping` lists output frame → source frame (with pts) after the automatic proposals only.

### Thresholds and how they changed (stated plainly)

The thresholds in the `T` dict were written before the first fixture run. That first run failed 2 of 10:
- **anime_twos_pan:** H was never detected.
- **cuts:** dark, low-contrast slow motion was called near-duplicate or held.

Changes made in response:

1. **Revision 2 (new rules, no existing threshold changed):**
   - `near_dup_rel = 0.35`, a relative check against the shot's own motion level;
   - `cam_move_min_frac = 0.5`, because a camera move changes most of the frame.
2. **Algorithm fixes found in the same debugging:**
   - `cv2.phaseCorrelate`'s 5×5 centroid blends a static held cel and a panning background into a meaningless shift. It was replaced with the top-4 FFT phase-correlation peaks, each refined with a parabola.
   - Block-level min(raw, compensated) fails on blocks that straddle a cel edge. It was replaced with a per-pixel min.
3. **Fixture generator fixes:**
   - The VFR fixture was being quantized to 1/30 s by the encoder time base; fixed with `-enc_time_base 1:1000`.
   - MKV files carried random UIDs; fixed with `-fflags +bitexact`.
4. **Revision 3 (rejected):** analysis width 320. It fixed the low-contrast case but broke twos-pan and compressed-dup detection on fresh seeds, so the default stays at 160.

### Fixtures (`worker/cadence/fixtures.py`, deterministic)

Frames are drawn with numpy and OpenCV from fixed seeds and piped to ffmpeg:
- FFV1 lossless (single-threaded, bitexact);
- the compressed-duplicates fixture uses x264 at crf 38, GOP 12.

Regenerating gave byte-identical files: md5 of all 11 files matched.

| Fixture | Truth | Result |
|---|---|---|
| static.mkv (48 f) | 47 exact repeats, `still`, all protected | ok |
| anime_twos_pan.mkv (24 fps) | BG pans 8 px/frame, drawing on twos → 0 frame repeats, H on all 30 odd frames, `on_twos_under_camera_move`, protected | ok |
| anime_threes.mkv | 40 exact repeats, `on_threes`, protected | ok |
| pulldown_24_60.mkv | 24 drawings at 3:2 → 36 repeats, `pulldown_3_2`, 36 automatic drops, mapping back to 24 frames | ok |
| vfr.mkv | 30/20/30 fps sections → irregular pts at exactly frames 21–40, no repeats | ok |
| cuts.mkv | cuts at exactly [20, 45] | ok |
| flash.mkv | flash at exactly [30], no cut | ok |
| caption.mkv | static burned-in caption over non-rigid motion → no repeats, no holds | ok |
| compressed_dups.mp4 | near-duplicates at exactly [9, 10, 23, 37, 38, 51] → stutter proposals at confidence 0.6, 0 automatic | ok |
| freeze.mkv | editorial freeze [19, 35], 16 exact repeats, protected | ok |

**Development set:** 10/10 exact. Zero automatic changes on any protected frame.

**Held-out validation:** 10 fresh seed sets (seeds 1000–10000) generated with no further tuning.

- **Result: 91/100 fixture runs exact.** Zero automatic changes on protected frames in all 100 runs.
- **Failure mode 1, 7 runs:** the `cuts` fixture's darkened scenes (luma ÷3 and inverted ÷2) contain slow, low-contrast motion. At 160 px this reads as near-duplicate, so those shots were called `still`, `irregular` or stutter.
- **Failure mode 2, 2 runs:** in `compressed_dups`, one near-duplicate was missed (no proposal) and one motion frame was called a near-duplicate. The false one got a 0.6 stutter proposal, which is not automatic.

Every miss fails safe: protected, or a non-automatic proposal. Exactness on real dark footage is not proven.

Commands:

```
uv venv worker/.venv-cadence --python 3.13; uv pip install --python worker/.venv-cadence/Scripts/python.exe numpy opencv-python-headless
worker/.venv-cadence/Scripts/python.exe worker/cadence/fixtures.py gen
worker/.venv-cadence/Scripts/python.exe worker/cadence/fixtures.py check            # 10/10
worker/.venv-cadence/Scripts/python.exe worker/cadence/fixtures.py gen --seed 1000 --dir fixtures_val_1000 ; ... check --dir ...
worker/.venv-cadence/Scripts/python.exe worker/cadence/cadence.py some_clip.mp4 --out report.json
```

### Limitations (B)

- **Absolute gray-level thresholds at 160 px miss low-contrast slow motion.** The next step is to scale the thresholds by a per-shot noise or contrast estimate, then re-validate on new seeds.
- **A rigid camera pan over a static scene is indistinguishable from "held artwork under a camera move."** The tool labels it H and protects it. That is safe, but the label is wrong for live action.
- **Cuts are detected from gray histograms only.** Cuts between shots with matching histograms are missed, and dissolves are not modelled.
- **A static overlay that covers most of the frame weakens H detection.** Small captions are handled by the per-pixel static test.
- **24→30 (2:3:3:2-style) and other pulldowns fall into `irregular`.** That outcome is protected, so nothing is changed.
- **The per-frame JSON grows linearly with clip length.** For long clips, memory is bounded by scalars and histograms (about 140 B per frame).

---

## C. Retiming

### Native AE 17.5 options

| Option | How to set it (scripting) | Notes |
|---|---|---|
| Frame blending, Frame Mix | `layer.frameBlendingType = FrameBlendingType.FRAME_MIX` **and** `comp.frameBlending = true` | Cross-dissolves neighbouring frames. Cheap. Ghosting on motion, but never warps. |
| Frame blending, Pixel Motion | `FrameBlendingType.PIXEL_MOTION` + `comp.frameBlending = true` | Optical flow. Tears and warps at occlusions, thin lines and cuts. Community advice is to switch to Timewarp, which has more controls, when it artifacts. |
| Time remapping | `layer.timeRemapEnabled = true` (check `canSetTimeRemapEnabled`). Keys go on `ADBE Time Remapping`. | Chooses which source time shows; it does not create frames by itself. Combine with frame blending, Timewarp or Twixtor. |
| Timewarp (`ADBE Timewarp`) | Effect. Method: Whole Frames / Frame Mix / Pixel Motion. Adjust Time By: Speed / Source Frame. Tuning: Vector Detail (100 = one vector per pixel; lower can help fast motion), Smoothing (Build From One Image, Correct Luminance Changes, Filtering Normal/Extreme), Error Threshold (raise it for more blending to fix edge tearing; lower it for grain), Block Size, Weighting, plus Motion Blur, Matte Layer, Warp Layer, Safe Margins. | Works independently of the layer Frame Blending switch. Parameter match names were not found in the docs; enumerate them live (experiment below). |

### Twixtor 7.0.3 (from the installed binaries and manual)

**Match names and display names** (category "RE:Vision Plug-ins"):

| Plug-in | Match name (PiPL `ANMe`) | Display name |
|---|---|---|
| Twixtor | `Twixtor 45 Lite` | "Twixtor" |
| Twixtor Pro | `Twixtor 45` | "Twixtor Pro" |
| Vectors In | `Twixtor 4 Vectors In` | "Twixtor Pro, Vectors In" |
| Create Motion Vectors | `Create Motion Vectors 3.x` | "Motion Vectors: Create" |

Apply with `layer.property("ADBE Effect Parade").addProperty("Twixtor 45 Lite")`. This was **not tested**, and the licence state is unknown: an unlicensed install may render a watermark, which would wreck PSNR.

**Parameter names and menu values** (from the UI string tables):

| Group | Parameters |
|---|---|
| Display | `Display` (Twixtored Output / Source; Pro adds FG/BG views) |
| Source Control | `Input: Fields`, `Input: Frame Rate` (only when "Input FPS is Out FPS" is unchecked), `Src: Mark Segments` (Cut A / Cut B / Cut C / No MV, Use Nearest / No MV, Frame Blend) |
| Track Control | `Motion Vectors` (No Motion Vectors / Sloppy / Medium / High / Best), `Image Prep`, `Motion Sensitivity` |
| Output Control | `Time Remap Mode` (Speed / Frame Number), `Speed %`, `Frame Interp` (Nearest / Blend / Motion Weighted Blend), `Smart Blend`; Pro: `Warping` (Inverse / Inverse w/ Smart Blend / Forward / Forward, no Smart Blend), `Output: Fields`, `Output: Frame Rate` |

Parameter **match names** are not in the strings; read them live with `p.matchName` (experiment below).

**RE:Vision's artifact guidance** (installed manual, "Problematic footage" section, paraphrased):
- **Duplicated frames:** remove them before applying Twixtor, including 3:2 pulldown and animation on twos. Twixtor has no duplicate detection. This is exactly what `cadence.py` feeds.
- **Short-interval defects:** flashes, strobing and dust cause bad vectors. Mark segments, or repair the frames separately.
- **Hard cuts:** Twixtor morphs across them unless they are marked with `Src: Mark Segments` Cut A/B/C. Animate that parameter while Display is set to Source.
- **Occlusions:** they produce one-frame localized ghosts; paint them out or use mattes (Pro).
- **Other problem content:** picket fence / fine regular patterns, transparency, specular highlights, ultra-fast motion, and compression-block artifacts.
- **Limited reach:** keep displacement at or below about 5% of image width per frame.
- **Remedies:** lower Motion Sensitivity, animate Motion Vectors down to None over bad sections, use Smart Blend for pans and zooms where pixels enter or exit the frame, and pre-stabilize shake.

### Withheld-frame evaluation (implemented)

- **Source (`retime_source.py`):** deterministic. It writes 180 truth frames at 60 fps, 640×360 PNG, and a 30 fps input made of the even frames only. A manifest tags each frame:

  | Tag | Content | Frames |
  |---|---|---|
  | `thin_line` | 1-px spinning line | all |
  | `fast_crossing` | two discs crossing at ±26 px/frame | 25–55 |
  | `pop_on_off` | content appears or disappears between inputs | 55, 57 |
  | `disocclusion` | slab revealing textured BG | 58–90 |
  | `flash` / `adjacent_flash` | +120 luma flash | flash at 70 (an input frame); 69 and 71 adjacent |
  | `shot_boundary` | cut | 91 (odd, so the first frame of shot B is withheld) |
  | `fast_pan` | 12 px/frame pan | shot B |

- **Scoring (`retime_score.py`):** compares a candidate render (video or PNG pattern) with the truth.
  - It searches a frame offset of -2..+2 on pass-through frames.
  - Metrics are PSNR (RGB) and SSIM (luma, 11×11 Gaussian, σ 1.5).
  - It reports withheld and pass-through means, per-tag means, and a failure list (PSNR < 30 dB or SSIM < 0.90, fixed before scoring) with tags.
  - `--baseline nearest|blend` builds AE-equivalent No Frame Blending and Frame Mix candidates without AE.

Results so far (no AE renders yet):

| Candidate | Withheld PSNR / SSIM | Failures / 90 | Worst tags (PSNR) |
|---|---|---|---|
| Truth vs itself (sanity check) | 99 / 1.000 | 0 | — |
| nearest (≈ AE no blending) | 22.49 / 0.909 | 90 | adjacent_flash 15.4, shot_boundary 17.0, fast_pan 20.7 |
| blend (≈ AE Frame Mix) | 24.75 / 0.930 | 74 | adjacent_flash 12.9, shot_boundary 20.4, fast_pan 22.0 |
| ffmpeg `minterpolate` mci/aobmc (optical-flow comparator) | 31.74 / 0.970 (88 frames) | 30 | adjacent_flash 18.2, shot_boundary 21.0, fast_crossing 11/16 fail, fast_pan 16/43 fail |

The minterpolate failure frames are:
- fast crossing at 25–45;
- the pop at 57;
- the flash neighbours at 69 and 71;
- the cut at 91;
- the fast pan at 93–121.

This matches RE:Vision's list. Results are in `worker/cadence/retime_runs/*.json`.

Commands:

```
python worker/cadence/retime_source.py
python worker/cadence/retime_score.py --baseline blend --out worker/cadence/retime_runs/blend.json
ffmpeg -framerate 30 -i worker/cadence/retime_src/input_30/%04d.png -vf "minterpolate=fps=60:mi_mode=mci:mc_mode=aobmc:me_mode=bidir" -c:v ffv1 minterp.mkv
python worker/cadence/retime_score.py --candidate minterp.mkv --out worker/cadence/retime_runs/minterp.json
```

### How the lead runs the AE renders

1. Import `retime_src/input_30/0000.png` as a PNG sequence and interpret it as 30 fps.
2. Put it in a 640×360, 60 fps, 3 s comp.
3. Make one comp per variant:
   - No Blend;
   - Frame Mix;
   - Pixel Motion (also turn on the comp Frame Blending switch);
   - Timewarp Pixel Motion at Speed 100;
   - Twixtor with `Input: Frame Rate` 30, Speed% 100, Motion Vectors Best, with and without `Src: Mark Segments` Cut A→B at source frame 46 (= 91/2 rounded up).
4. Render each to a PNG sequence or lossless MOV.
5. Score each with `retime_score.py --candidate "render_%04d.png"`. The offset search absorbs a one-frame start shift; the report prints it.

### Limitations (C)

- No AE render has been scored yet; the AE and Twixtor numbers are the open item.
- The `thin_line` tag is on every shot-A frame, so per-tag means for it are not discriminative. Use the per-frame list instead.
- PSNR and SSIM over the whole frame dilute local artifacts. The worst-10 list helps; a masked metric per region would help more.
- The source is synthetic and noise-free, which favours optical flow compared with real footage.
- Whole-render loading is a stated shortcut: about 125 MB for 180 frames.

---

## One practical live-AE experiment (about 20 minutes)

1. Open AE 17.5 and run an ExtendScript that does all of the following in one undo group:
   1. Imports `retime_src/input_30` (30 fps) into a 60 fps comp.
   2. Adds a solid with Position keys from the KeyReduce fixtures: "1D ramp" and "3D spatial", with tangents forced to zero.
   3. Applies `ADBE Timewarp` and `Twixtor 45 Lite` on duplicates of the footage layer and dumps every property's `matchName`, `name` and `propertyValueType` to a JSON file. This captures the Timewarp and Twixtor parameter match names and shows whether Twixtor adds at all (licence or watermark).
   4. Runs `KeyReduce.analyze` on the Position keys, removes the returned keys, and compares `valueAtTime` before and after at 240 samples per second.
2. Render the five retime variants with the render queue and score them.
3. Success criteria:
   - zero value differences beyond tolerance;
   - Twixtor parameter match names captured;
   - the PSNR table filled in, with Twixtor Cut A/B scoring better than unmarked Twixtor on frame 91.

## Recommendation

- **Keyframes.** Ship `keyReduce.js` behind an "Analyze → show removable keys → Apply" UI.
  - Have the host also scan all project expressions for references to the property.
  - Run the `evaluate`-based sampled self-check and wrap removals in one undo group.
  - It is deliberately conservative: it only touches linear collinear runs.
- **Cadence.** Use `cadence.py` as a report-only diagnostic.
  - Allow automatic action only for regular 3:2 pulldown (confidence ≥ 0.9). Everything else stays a proposal, and anime holds stay protected.
  - Before trusting it on dark or low-contrast footage, add contrast-normalized thresholds and re-validate on new seeds plus a few real clips.
- **Retime.** Default to Frame Mix for small speed changes, where it fails gracefully (ghosting, no tearing).
  - Offer Timewarp or Twixtor only after running `cadence.py`, so duplicates are removed first and cuts and flashes are known.
  - Pass the cut list into Twixtor `Src: Mark Segments` (or split layers at cuts for Timewarp).
  - Use the withheld-frame scorer to choose per shot. Expect every optical-flow method to fail at cuts, flashes, pops and fast crossings, so do not interpolate across those frames.

## Files

- `host/lib/keyReduce.js`: ES3 key reducer.
- `worker/cadence/tests/keyReduce.test.js`: Node tests and ES3 lint.
- `worker/cadence/cadence.py`: cadence classifier (CLI → JSON).
- `worker/cadence/fixtures.py`: deterministic fixture generator and exact checker (`gen` / `check`, `--seed`).
- `worker/cadence/retime_source.py`: synthetic 60 fps truth and 30 fps input.
- `worker/cadence/retime_score.py`: PSNR/SSIM withheld-frame scorer with baselines.
- `worker/cadence/retime_runs/{self,nearest,blend,minterp}.json`: score outputs.
- `worker/cadence/.gitignore`: ignores generated media (`fixtures/`, `retime_src/`).
