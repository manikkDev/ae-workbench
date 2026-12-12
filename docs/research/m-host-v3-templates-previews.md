# M — real look previews and "My outros" (v3)

Built and verified live on After Effects 2020 **17.5x40** (Windows 11). Owner files: `panel/jsx/aew_previews.jsx`,
`panel/jsx/aew_templates.jsx` (now the "My outros" host), `panel/js/templates-ui.js`, the looks part of
`panel/js/studio-presets.js`, `panel/previews/`, `harness/tools/previews_build.{js,jsx}`, `harness/tools/previews_probe.jsx`,
tests `harness/tests/v3_previews.jsx`, `harness/tests/v3_outros.jsx`, CSS block `/* templates-ui */` in `panel/css/v3.css`.

Change of direction during the work: generated outro templates were dropped at the owner's request ("I will save the outro
template there"). Nothing generated ships: `panel/data/templates.json`, the template builders, `panel/previews/templates/`
and their test were deleted. Part 2 is now a library of the editor's **own** outro comps.

## 1. Real rendered look previews

### Pipeline (re-runnable)
`node harness/tools/previews_build.js looks [--only id1,id2] [--batch 8] [--pack-only] [--original]`

1. Writes `harness/out/previews_job.json`, runs `harness/tools/previews_build.jsx` through `harness/run-jsx.ps1` (shared `AE.lock`),
   one batch of 8 looks per script (10–18 s each), 3 s gap between batches.
2. The JSX opens a fresh project, builds the **synthetic sample** (1920×1080, 24 fps, 2 s; everything moves on a 2 s period so the
   loop has no jump): drifting 4-Color Gradient, soft warm blob (Gaussian-blurred ellipse), three bright sparks (for glow
   thresholds), a 50×29 dot lattice drifting one cell per loop (fine detail), six saturated colour chips (tint / isolate /
   posterize), a sliding rotating cyan card, and the word MOTION (Arial Black 230) swaying. The background parts are a precomp
   "Sample footage"; card and title sit above it.
3. Per look, a duplicate of the scene gets the look **the way the panel applies it** (`AEW.previews.applyLook` → `recipe.run`'s own
   code, same validation): `requires.layerTypes` containing adjustment → new adjustment layer on top; else text → the title; else
   shape → the card; else footage/precomp → the "Sample footage" precomp layer; solid only → a new full-frame solid. Looks made
   for cuts (`fits.shotLength` max ≤ 1 s: hits, transitions, burnout…) are trimmed to 0.4–0.8 s at the start of the loop, so the
   preview shows the look and then the clean shot, as on a cut.
4. Render queue, "Best Settings", resolution **Half**, output module "TIFF Sequence with Alpha" resized by AE (High) to 384×216,
   48 frames. ffmpeg packs `panel/previews/looks/<id>.webp` (libwebp_anim, quality 45, loop) and `<id>.jpg` (first frame; for
   trimmed looks the first frame is where the look is on). `_original.webp/.jpg` is the untouched sample (before/after).
5. `panel/previews/manifest.json`: `{looks:{id:{webp,poster,frames,bytes,posterFrame}|{missing:"reason"}}, sample, builtWith:"AE 17.5x40", fps, size}`.

### Result (this machine)
- 73 rendered previews + `_original`, 48 frames each at 24 fps (2 s loop), 384×216. Whole `panel/previews` = **11.0 MB**
  (≈150 KB per look; quality 62 was 14.6 MB, 45 is visually the same at this size).
- Missing (manifest `missing`, the panel keeps the CSS approximation with the "approximate" badge for these):
  - `lk-vignette`: CC Vignette is not installed in this AE.
  - `tp-uni-chromatic-hit`, `tp-uni-camera-shake`: Red Giant Universe not installed.
  - `lk-sketch-edges`: **the recipe itself fails** — `ADBE Find Edges` "Blend With Original" is set to 20 but the scripting range is
    0–1 (it fails the same way when the user applies it). Data fix for `recipes.json` owner: use 0.2.
- Previews are truthful, so they also show recipe data problems: the **Glow** looks use "Glow Threshold" as if it were percent,
  but the scripting value is 0–255 (default 153 = 60 %). On the sample, `hit-glow-burst` (45) and `lk-burnout` blow the frame out to
  near white and `qd-soft-halation` / `lk-dream-halation` are much brighter than their descriptions. Suggested fix for
  `recipes.json`: multiply Glow Threshold values by 2.55. (`tr-flash-blur-cut` and `tp-deepglow-bloom` are also near white; for the
  flash that is the intent.)
- Fine 1-px effects (sharpen, 3 % grain) read only weakly at 384 px; that is the size limit, not the pipeline.

### Panel (FX › Looks)
- Tiles show the JPEG poster, loaded only when the tile scrolls into view (IntersectionObserver, 160 px margin); the WebP plays
  **only on hover** (src swap), so at most one tile animates. Hero shows the large animated WebP with a **Before/After** toggle
  (`_original`). "approximate" badge only on looks without a render (tooltip says why) and in "Use my frame" mode.
- "Use my frame" keeps the old CSS approximation on the user's frame. New hero button **"Render preview from my comp"** calls
  `previews.renderLook` and plays the frames as a flipbook (no ffmpeg needed).

### Host commands (`aew_previews.jsx`)
| id | args | result |
|---|---|---|
| `previews.renderLook` | `{id, steps, layerTypes, fits?, compId?, frames:24 (1-96), width:384 (64-960), outDir?}` | `{dir, frames, pattern:"f_%03d.png", width, height, fps, start, appliedTo, undo}`. Default dir `Documents/AEWorkbench/cache/previews/<id>/`. Frames start at the playhead. Target: the editor's selected layer of the right type, else the topmost one, else an adjustment layer; refused if the look needs a layer type the comp lacks. |
| `previews.renderComp` | `{compId?, frames:48 (1-120), width:384, outDir}` | same plus `step, fps, compId, name, duration, compWidth, compHeight, compFps`. Frames at the comp rate (max 15 fps) for short comps, evenly sampled over the whole comp for long ones. |

Both work on a **temporary duplicate** of the comp; the comp is never changed. The duplicate, the look and the removal run in
one undo group that is **undone again at the end** (`app.executeCommand(16)`), so the editor's last step stays on top of
Edit > Undo; a harmless Redo entry "AEW: Render preview" remains. Verified by `v3_previews`: user step, preview, one Ctrl+Z undoes
the user step; project snapshot identical; no temporary comp left. Frames come from `saveFrameToPng` at resolution factor
Quarter/Half/Full (standard factors only), one frame at a time, each waited for; the comp is never removed while a save is pending.

## 2. My outros (Comps section)
- **Save selected comp as outro**: `outro.resolve` (the comp selected in the Project panel, else the open comp; several refused;
  unsaved project refused) → `shelf.capture {mode:"comps", compIds:[id], dest: Documents/AEWorkbench/outros/<id>, portable (Include
  media), saveFirst (Save project first, default on), name}` → `previews.renderComp` (48 frames, 384 px) → ffmpeg packs
  `preview.webp` (12–15 fps; long outros play as a time-lapse) + `poster.jpg` in the outro folder, frames deleted. Without ffmpeg
  the PNG frames stay and play as a flipbook. `outro.json`: name, tags, fav, created, duration, width, height, fps, source,
  portable, fonts, bytes, preview.
- Grid: lazy posters, hover plays, ★ favourite on the card, chips All / Favourites / tags, filter. Hero: large preview, rename,
  tags (Save details), favourite, placement (after the last visible layer / at the playhead), **Extend comp to fit** (off by
  default: never silent), **Replace the earlier outro**, **Add to end of this comp**, **Remove this paste**, Delete (click twice).
  Empty state invites saving the first outro.
- **Add**: `shelf.check` (missing effects/media → "Add anyway"/Cancel) → `shelf.paste {pkg, asNewComp:false}` (the import is not
  undoable in 17.5: shelf rule) → `outro.place` (**one undo step**). The receipt is kept per project + comp in
  `settings.outroPastes` and drives Remove this paste (`shelf.removePaste`) and Replace.
- `outro.place {rootId, targetCompId?, at:"end"|"playhead", extend:false, replaceSourceIds:[ids], replaceNames:[names], requireReplace}`
  → `{layer, index, startTime, inPoint, duration, compDuration, extendedTo, cutOffSeconds, replaced, targetCompId}`. "End" = latest
  in/out point of enabled, video, non-guide layers. Replace removes the previous outro layer (matched by source id **and** name, so a
  receipt from another project cannot hit an unrelated layer), puts the new one at its start, then the panel removes the old
  paste's now-unused comps.
- `v3_outros` (19/19): fixture outro with a nested comp in a saved disposable project; resolve rules; capture with both comps;
  preview render leaves the project unchanged; in a fresh project: placed at 6 s (disabled layer ignored), 1 s cut-off reported
  without extending; Undo removes only the placement; extend → 11 s and Undo → 10 s; playhead; second paste renamed; replace swaps
  at the same start; Remove this paste removes the old and the new paste (layer + comps), editor's layers kept; refusals unchanged.

## 3. The After Effects crash during the preview job
- Windows event log: **AfterFX.exe crashed at 13:35:37** (access violation c0000005 in AfterFXLib.dll, offset 0x15f420b; WER
  finished 13:36:28). It happened about one second after batch 7 of my preview render had queued its 4 looks (`lk-zoom-energy`,
  `lk-spin-blur`, `lk-retro-twelve`, `lk-underwater-sway`), i.e. at the start of `renderQueue.render()`. I restarted AE at ~13:40
  with `harness/start-ae.ps1`; the MotionDuck panel's start-up preload then rejected two harness scripts ("a second script while
  another script was running"), dismissed by hand.
- Cause: not provable from the dump. The same four looks rendered without trouble twice afterwards (same settings, then Half).
  What differed from every other render that day: batches were sent back to back (project close/new about a second after the
  previous render finished) and the render used a **custom resolution factor 3**, an unusual path in AE's renderer.
- Changed so it does not recur: standard resolution factors only (Half in the batch tool; Full/Half/Quarter in the panel
  commands); a 3 s gap between batches and a short settle before closing the project; the panel commands never use the render
  queue (one waited `saveFrameToPng` at a time) and never remove a comp while a frame save is pending; `itemByID` on ids that may
  be gone is guarded (17.5 throws "internal verification failure {Item Not Found}" instead of returning null). No crash in the
  ten re-render batches and four test runs since.

## Not possible in 17.5 (and what is done instead)
- Output module **Format is read-only** in `setSettings` and there is no PNG template: the batch tool renders TIFF and ffmpeg packs;
  the panel uses `saveFrameToPng`.
- The render queue renders **every** queued item: the batch tool switches other queued items off for the call (in its own project);
  the panel never uses the queue.
- A preview from the user's comp cannot avoid AE's undo history entirely: the work is undone again, leaving one Redo entry.
- Chained `?:` without parentheses is mis-evaluated by ExtendScript (a nested ternary picked the last branch); the code uses maps.
- `comp.layer("name")` was unreliable while debugging; layers are found by looping.
- Parenting a layer to a parent whose scale expression is 0 at time 0 makes it jump (found while building, kept for the record).

## Required changes to shared files (not made: owned by others)
- `panel/js/registry.js`: register `previews.renderLook`, `previews.renderComp`, `outro.resolve`, `outro.place` (and the MCP/bridge
  allowlist if they should be reachable there). The panel calls them through `P.host`, so it works without this.
- `panel/data/recipes.json`: `lk-sketch-edges` Find Edges "Blend With Original" 20 → 0.2; Glow Threshold values ×2.55
  (`hit-glow-burst`, `ti-glow-title`, `qd-soft-halation`, `lk-neon-glow`, `lk-dream-halation`, `lk-burnout`). Re-run
  `node harness/tools/previews_build.js looks --only <ids>` afterwards.
- `docs/DECISIONS.md`: add the 17.5 quirks above (read-only output Format, removed-id `itemByID` throws, chained ternary).
- `harness/tests/_lib.jsx` loads `aew_templates`/`aew_previews` already; nothing else needed.
