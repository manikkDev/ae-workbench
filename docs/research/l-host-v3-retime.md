# L. Host v3: retiming and shelf timeline (verified in After Effects 2020 17.5x40)

Conventions as in [j-host-v2.md](j-host-v2.md): every command goes through `AEW.dispatch`; **M** = one undo group, **R** = read-only. Refusals are `code:"precondition"` and change nothing.

## Retiming (`panel/jsx/aew_retime.jsx`, panel `panel/js/retime-ui.js`)

### Duplicate-frame remover
Worker: `cadence.py INPUT --dedupe [--accuracy low|medium|high] [--small-motion] [--fast] --out f.json`
-> `{mode:"dedupe", fps, frames_decoded, unique, duplicates, duration, unique_duration, keep:[source frame indices], diffs:[per frame, vs the last kept frame; null for frame 0], dup_of:[index of the kept frame it repeats | null], threshold, accuracy, small_motion, fast, analysis_size, block, stream}`.

- Each frame is compared with the **last kept** frame (not the previous one), so a slow drift cannot slip through as a chain of small steps. Measure: max over 8x8 blocks of mean |gray diff| at 160 px width (the existing calibration).
- Duplicate if the measure is at or below: Low 5.0, Medium 3.0, High 1.5. Without "small movements" a global shift up to 1 analysis px (top phase-correlation peaks, per-pixel "unchanged or shifted") is forgiven as camera jitter. With "Detect small movements": thresholds Low 0.95, Medium 0.8, High 0.7 and no jitter forgiveness.
- Fast mode: half-resolution analysis (80 px, 4 px blocks). Full-res checksums are never needed here (identical decoded frames give 0 anyway).
- Fixtures (`worker/cadence/fixtures.py`, H.264 so AE imports them, in `fixtures/generated/media/dedupe/`): twos, threes, irregular holds (20 holds of 1..6 frames), all-motion, drawings on twos under a 1 px/frame drift. All 5 x 12 settings exact; run by `fixtures.py check` (so by `node harness/run-all.js`).

| id | | args | result |
|---|---|---|---|
| `frames.dedupe` | M | `{layerIndex?, keepFrames:[int ascending], sourceFps, mode:"remove"\|"even"}` | `{layer, index, mode, sourceFrames, uniqueFrames, duplicatesRemoved, before:{inPoint,outPoint,duration}, after:{...}, keys}` |
| `frames.dedupeUndo` | M | `{layerIndex?}` | `{layer, index, inPoint, outPoint, restored:true}` |

- Works on the layer itself: Time Remap on, one HOLD key per unique frame. remove: key k at inPoint + k frames, layer ends after the last unique frame. even: keys spread over the original span, snapped to comp frames when there are no more unique frames than comp frames.
- Only the visible span counts: every frame shown is mapped to the last kept frame at or before it, so a layer trimmed onto a held frame starts on that frame's drawing.
- Undo data is appended to the layer comment as `[AEW dedupe] {"v":1,startTime,inPoint,outPoint,...}`; the editor's own comment above it is kept and restored. `frames.dedupeUndo` ("Remove KF") switches remap off and restores start/in/out and the comment. Ctrl+Z also undoes either command in one step.
- Refuses: not exactly one video layer, locked, already retimed (remap or stretch), already deduped, fps of the analysis more than 1 % off AE's interpretation, a frame list that is not increasing whole numbers or does not fit the footage, nothing to remove.

### Engines and smooth slow motion
| id | | args | result |
|---|---|---|---|
| `retime.engines` | R | `{}` | `{engines:[{name, matchName, speedParam:{name, matchName}\|null}], twixtor:<first or null>, auto:"twixtor"\|"pixelMotion", presets:[ramp presets]}` |
| `retime.smooth` | M | `{speed:5..400 (%), engine:"auto"\|"twixtor"\|"pixelMotion"\|"frameMix"}` | `{engine, speed, layers:[{layer, index, method:"twixtor"\|"stretch", effect?, speedParam?, stretch?, inPoint, outPoint}], skipped:[{layer,index,why}], note}` |

- Installed here: **Twixtor Pro** `Twixtor 45` and **Twixtor** `Twixtor 45 Lite`; the speed parameter is "Speed %", matchName `<matchName>-0005` (Time Remap Mode is `-0004`, default 1 = speed). "Twixtor Pro, Vectors In" (`Twixtor 4 Vectors In`) is excluded: it needs external motion vectors. Unknown builds: the parameter is found by the name "Speed %" at run time (`speedParam()`).
- Twixtor: effect added (or re-used), Speed % set, AE frame blending off, Time Remap switched on only so the layer can outlast its source; out point = in + span x 100 / speed (re-applying starts from the 100 % span, not the already-slowed one).
- Pixel Motion / Frame Mix: stretch = 10000 / speed, start time moved so the in point and its source frame stay put, out point clamped to the source end, layer frame blending set and the comp's frame-blending switch turned on. Time-remapped layers are skipped for these.

### Speed ramps
| id | | args | result |
|---|---|---|---|
| `retime.ramp` | M | `{preset, lengthFrames? (preset default), minSpeed:25 (%), maxSpeed:300 (%), at:"playhead", blend:"pixelMotion"\|"frameMix"\|"none"}` | `{preset, label, layer, index, window:[t0,tN], keys:[{time, value, speed}], minSpeed, maxSpeed, tailSpeed, inPoint, outPoint, blend}` |

Presets (u = position in the ramp, speeds 1 = 100 %, m = min, f = max; the anchor lands on the playhead; after the last key the clip keeps the last speed):

| id | keys | anchor | default length |
|---|---|---|---|
| slowHit | 1, m@.3, m@.7, 1 | .5 | 24 |
| rampIn | 1, f@.3, m@1 (stays slow) | .5 | 24 |
| rampOut | 1, m@.2, m@.55, f@.85, 1 | .5 | 24 |
| flash | 1, f@.3, m@.5, f@.7, 1 | .5 | 10 |
| velocity | 1, f@.35 (the beat), m@.42, m@.85, 1 | .35 | 30 |
| smoothStop | 1, 0@1 (freezes, layer keeps its old end) | 1 | 18 |
| reverseBounce | 1, 0@.3, 0@.7 with average speed -1 between, 1 | .5 | 24 |

- Math: key times snapped to comp frames; source value of the next key = previous + duration x average speed, where the average is (a+b)/2 (reverse segment: -1). Every key gets BEZIER with in = out speed and 33.33 % influence, which makes AE's temporal bezier a cubic Hermite: speed then changes **linearly** between key speeds (reverse segment: parabola 0 -> -1.5 -> 0). `AEW.retimeHermiteSpeed(a,b,c,u)` gives the expected speed; the test samples the remap at 9 points per segment and every key and stays within 1 %.
- Source time stays monotonic (except inside the reverse bounce) and inside 0..source duration; the command refuses rather than clamps (with a hint) when the ramp would start before the layer, run past its end, or need source time outside the clip. A trimmed tail is kept (new out point = where the old last visible source frame now lands). A final key at the source end continues the tail speed.
- Ramps can be stacked: keys before the new ramp stay, the previous mapping is continued from the remap value and speed at the ramp start.

## Shelf: whole timeline and many comps (`panel/jsx/aew_shelf.jsx`, shelf block of `features.js`/`index.html`)
- `shelf.capture {mode:"timeline", dest, name, portable, saveFirst}`: every layer of the open comp, selected or not. Manifest `mode:"timeline"`, `layers:[{index, name, inPoint, parent}]` (parent index or 0; also recorded for `layers`). Empty comp refused.
- `shelf.paste {pkg, at:"original"(default for timeline)|"playhead", asNewComp:false}`: into the open comp (all layers on top, stack order, original times or shifted to the playhead), or with `asNewComp:true` the source comp itself arrives with its size, rate, length and layers. Result adds `asNewComp`, `parentsNotCopied:[names]`. `shelf.check` takes `asNewComp` too (`needsComp` false then).
- 17.5 quirks handled: `copyToComp` of a parented layer fails inside an undo group, so the copies are made from unparented layers of the throw-away donor comp (`setParentWithJump(null)`, local values kept) and re-linked with `setParentWithJump` in the target; `copyToComp` inserts above a selected layer, so the target's selection is cleared first (this also fixes layers-mode pastes into a comp with a selected layer).
- Three or more comps at once already worked through the Project panel selection (`AEW.rootComps`); verified with nested comps followed.
- Panel: "Copy whole timeline" button, list filter and sort (newest, oldest, name, size), each row shows name, what it holds (comps + nested / layers / whole timeline of X), mode tag, media count, size and date; timeline rows offer "Paste into this comp", "At playhead", "Paste as new comp".

## Verified live
| suite | checks | covers |
|---|---|---|
| `v3_retime` | 127/127 | remove (frame k shows source 2k), even on irregular holds, trimmed start on a held frame, comment kept, Remove KF, Ctrl+Z, 7 refusals; engines; Pixel Motion, Frame Mix on a trimmed layer, Twixtor auto + re-apply, refusals; all 7 ramps sampled (inside source, monotonic, speed curve, 100 % before, tail speed, key speeds), stacked ramps, 6 refusals |
| `v3_shelf` | 23/23 | three comps + nested, timeline capture (selection ignored, parents recorded), empty comp refused, paste into a comp with a selected layer (order, times, parent, keys, expression, track matte), at playhead, as new comp, removePaste for each |

## Not possible in 17.5 / limits
- Twixtor's own time-remap mode (driving "Frame Num" from keys) is not used by the ramps: ramps use AE Time Remap + Pixel Motion/Frame Mix. Twixtor is used for constant-speed slow motion only.
- "Detect small movements" thresholds sit just above H.264 crf 16 repeat noise (0.56); grainy or heavily compressed footage needs Accuracy Low there, or leave the option off.
- The dedupe hold keys are checked by sampling the remap value, not by rendering frames.
