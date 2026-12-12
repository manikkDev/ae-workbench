# AE Workbench v2: feature catalogue and design system

Owner of this file: the lead session. Host: After Effects 2020 (17.5), CEP 10 (Chromium 74, Node 12), ExtendScript ES3.
Everything here follows the existing rules in `docs/CONTRACTS.md` and `docs/DECISIONS.md`: one registry, every mutating command is one undo group (call `AEW.touch()` before the first change, validate before touching, `AEW.fail()` for refusals), locked layers are skipped or refused with a reason, results are plain JSON.

## 1. Sections of the new panel
| Section | What lives there |
|---|---|
| Layers | Create (null, adjustment, solid, text, shape, camera, light, background), precompose / un-precompose, parent tools, rename, select helpers, layer switches |
| Transform | Anchor 3×3, align 3×3 (frame / title-safe / action-safe / selection), distribute, fit to comp, flip, centre, reset |
| Motion | Animation presets with live preview (in / out / emphasis / loop), easing presets and a custom curve editor with live preview, expression library, keyframe tools (clean, reverse, stretch, stagger) |
| Time | Sequence / stagger layers, trim, split, move to playhead, loop, freeze, reverse; beat markers; cadence; retime compare |
| FX | Effect-look presets with live preview on your own frame, effects off/on, copy / remove effects, my presets and .ffx |
| Text | Text animation presets with live preview, font replacer, case, split text into lines/words/characters |
| Color | Palettes (save, apply to fill/stroke/solid/text), gradient presets with live preview |
| Shapes | Shape layer builder (rect, ellipse, polygon, star, line), stroke/fill, trim paths, repeater, rounded corners |
| Comps | Comp navigator (tree of nested comps, jump in/out), comp presets (size, fps, duration), trim comp to work area, crop comp to selection, save frame |
| Project | Organise items into folders, remove unused, audit, incremental save, reveal file, shelf (copy/paste across projects), duplicate independently |
| Matte | Unchanged workflow, restyled |
| Ideas | Unchanged logic, restyled |
| Folders | Unchanged logic, restyled |
| Stats | Working-time tracker per project (local only), system monitor detail |

## 2. New host commands (panel/jsx). Ids are final; the UI is written against them.
All take the selected layers of the active comp unless stated. `skipped: [{layer, why}]` is returned wherever some layers cannot be handled.

### aew_layers.jsx
- `layer.solid {color:[r,g,b] 0..1, name?, compSize:true}`: comp-sized solid placed like `layer.adjustment`.
- `layer.background {color}`: comp-sized solid at the bottom, locked=false, named "Background".
- `layer.text {text:"Text", size?, color?, justify:"center"|"left"|"right"}`: text layer centred in comp, placed above selection, spanning selection or comp.
- `layer.camera {preset:"35mm"|"50mm"|"twoNode"}`, `layer.light {type:"point"|"spot"|"ambient"|"parallel"}`.
- `layer.shape {kind:"rect"|"ellipse"|"polygon"|"star"|"line", size:[w,h], fill:[r,g,b]|null, stroke:[r,g,b]|null, strokeWidth, roundness, points}`: centred shape layer with anchor at its centre.
- `layer.unprecompose {}`: one selected precomp layer: copy its layers into the current comp at the same times and remove the precomp layer; refuse if the precomp layer has transforms/effects that cannot be carried (report which); the precomp item itself is kept.
- `layer.parentToNull` = existing `layer.null {parent:true}`. `layer.unparent {keepTransform:true}`.
- `layer.switch {prop:"motionBlur"|"threeD"|"shy"|"solo"|"guide"|"collapse"|"adjustment"|"lock"|"visible"|"audio", value:true|false|"toggle"}`.
- `layer.select {mode:"all"|"none"|"invert"|"sameLabel"|"sameType"|"children"|"above"|"below"}`.
- `layer.label {label:0..16}`.
- `layer.duplicateFlip` not needed.

### aew_transform.jsx
- `anchor.move {x,y}` exists. Add `{mode:"bounds"|"comp"}` no: keep as is.
- `align.to {x?,y?,safe?:"title"|"action", to:"frame"|"selection"}`: add `to:"selection"` (align to the union bounds of the selected layers).
- `distribute {axis:"x"|"y", by:"centers"|"gaps"}`: 3 or more layers.
- `fit.toComp {mode:"width"|"height"|"fill"|"fit"|"stretch"}`.
- `flip {axis:"h"|"v"}` (negates scale on that axis, keeps position).
- `transform.reset {props:["position","scale","rotation","opacity","anchor"]}` (default all; removes keys only if `removeKeys:true`).
- `transform.center {axis:"both"|"x"|"y"}`.
- `transform.nudgeScale {percent:+10|-10}`.

### aew_time.jsx
- `time.sequence {offsetFrames:N, order:"stack"|"reverse"|"selection", overlapFrames:0, from:"playhead"|"first"}`: stagger start times.
- `time.trim {to:"workarea"|"playheadIn"|"playheadOut"|"comp"}`: set in/out without moving content.
- `time.moveTo {edge:"in"|"out", at:"playhead"}`: slide layers so the edge sits at the playhead.
- `time.split {}`: split selected layers at the playhead (duplicate + trim).
- `time.reverse {}`: time-reverse via negative stretch keeping the layer in place (AV layers); or reverse keyframes for others (`keys.reverse`).
- `time.freeze {}`: time remap hold at the playhead frame for footage/precomp layers.
- `time.loop {mode:"cycle"|"pingpong"|"offset"|"continue", on:"selectedProps"|"timeRemap"}`: adds loopOut expression; refuses properties with fewer than 2 keys.
- `time.stretchKeys {percent}`: scale selected keyframes in time around the first selected key.
- `keys.reverse {}`: reverse the selected keyframes in time (values swapped, eases mirrored).
- `keys.stagger {offsetFrames}`: offset selected keys per layer.

### aew_anim.jsx (keyframe animation engine; data format in section 3)
- `anim.apply {preset: <preset object>, at:"in"|"out"|"playhead", durationFrames?, strength?:0.1..3}`: writes keyframes for position (relative offsets), scale (multiplier), rotation (delta), opacity (multiplier), plus optional effect keyframes, on every selected layer; existing keys on those properties are kept (new keys are added; a key already at the same time is overwritten only if `overwrite:true`). Position offsets are applied relative to the layer's value at the target time. Separated-dimension positions handled. Eases are written with `ease.bezierSegment` maths below. One undo group. Returns per-layer what was keyed.
- `ease.bezier {x1,y1,x2,y2}`: apply a cubic-bezier ease to every selected keyframe pair (each selected key and the next key of that property): out ease of key A: influence = x1·100, speed = (y1/x1)·(Δv/Δt); in ease of key B: influence = (1−x2)·100, speed = ((1−y2)/(1−x2))·(Δv/Δt). Δv per dimension for non-spatial properties; path length for spatial ones. Clamp influence to 0.1..100. Overshoot curves (y outside 0..1) are allowed for non-spatial properties; spatial properties get y clamped and a note.
- `ease.read {}`: read the first selected key pair back as `{x1,y1,x2,y2}` (inverse of the above) so the editor can show the current curve.
- `expr.apply {id, params}`: apply an expression from the library (section 4) to the selected properties (or the natural property named by the library entry when nothing is selected); `expr.remove {}`; `expr.bake {}` (convert to keyframes over the layer span, via menu command when available).

### aew_text.jsx
- `text.animate {preset:<text preset object>, at, durationFrames}`: builds a Text Animator (range selector, based on characters/words/lines) from data: properties {opacity, position, scale, rotation, tracking, blur}, selector start/end/offset keyframes, shape, ease; one undo group.
- `text.fonts {}`: fonts used in the project with counts and layer lists. `text.replaceFont {from, to}`: sets `TextDocument.font` on every text layer using `from` (static source text only; layers with keyframed source text or expressions are reported, not changed). Returns changed/skipped and whether AE substituted the font (compare font name after setting).
- `text.case {mode:"upper"|"lower"|"title"|"sentence"}`, `text.split {by:"lines"|"words"|"chars"}` (one layer per unit, positioned to match as closely as script allows; report that kerning-exact positions are approximate).

### aew_color.jsx
- `color.apply {color:[r,g,b], target:"auto"|"fill"|"stroke"|"solid"|"text"|"effect"}`: solids (via a Fill effect, source untouched), shape fills/strokes, text fill; reports what was coloured.
- `color.read {}`: colours found on the selection (to build a palette).
- `gradient.apply {type:"linear"|"radial", colors:[[r,g,b],[r,g,b]], angle}`: Gradient Ramp effect with start/end points from the layer bounds.

### aew_shapes.jsx
- `shape.add {op:"trimPaths"|"repeater"|"roundCorners"|"wiggle"|"offset"|"stroke"|"fill", params}` on selected shape layers.
- `shape.fromText {}` / `shape.fromMask`: via menu commands where they exist; report if unavailable.

### aew_comps.jsx
- `comp.tree {}`: for the active comp: its parents (comps that use it) and children (nested comps), recursively to depth 4, with ids; `comp.open {id}`.
- `comp.list {filter?}`: all comps with size, fps, duration, layer count, used-in count.
- `comp.new {preset:"1080p30"|"1080p60"|"4k30"|"vertical1080"|"square1080"|"custom", width,height,fps,duration,name}`.
- `comp.settings {width?,height?,fps?,duration?}` on the active comp (duration/fps only by default; size change recentres layers only if `recenter:true`).
- `comp.trimToWorkArea {}`, `comp.cropToSelection {margin}`, `comp.saveFrame {path?}` (PNG next to the project or in the data folder), `comp.duplicate {}`.

### aew_project.jsx
- `project.organize {}`: move root-level items into folders by type (Comps, Footage, Audio, Images, Solids, Precomps = comps used inside other comps); never touches items already in folders; returns counts.
- `project.removeUnused {dryRun:true}`: lists unused footage; with `dryRun:false` removes them (one undo).
- `project.saveIncrement {}`: Save As with an incremented suffix (`name_v002.aep`); refuses on an unsaved project.
- `project.reveal {}`: Explorer at the selected footage file or the project file (panel side).
- `fx.removeAll {}`, `fx.copyTo {}` (copy the effects of the first selected layer to the other selected layers), `fx.toggle` exists.
- `context.frame {maxWidth:480}`: `saveFrameToPng` of the active comp at the playhead into the data cache, returns the path (the panel uses it as the live-preview image).

## 3. Animation preset data (panel/data/anim-presets.json), one source for AE keyframes and the CSS preview
```json
{ "id": "pop-in", "name": "Pop in", "group": "in", "tags": ["scale","bouncy"], "durationFrames": 12,
  "tracks": [
    { "prop": "scale",    "keys": [ {"t":0,"v":0}, {"t":0.7,"v":1.12}, {"t":1,"v":1} ], "ease": [[0.2,0.8,0.3,1],[0.4,0,0.6,1]] },
    { "prop": "opacity",  "keys": [ {"t":0,"v":0}, {"t":0.35,"v":1} ], "ease": [[0.2,0.6,0.4,1]] }
  ] }
```
- `t` is 0..1 of the duration. `prop`: `position` (v = [dx,dy] as fractions of the layer's own width/height, relative), `scale` (multiplier of current scale), `rotation` (degrees, relative), `opacity` (multiplier), `blur` (px, adds Gaussian Blur effect), `x`/`y` shorthands allowed.
- `ease[i]` is the cubic-bezier for the segment between key i and i+1. `group`: `in`, `out`, `emphasis`, `loop`. `out` presets are authored as "from current to gone" and anchored to the layer's out point. `loop` presets may carry `"expression"` instead of tracks.
- The same JSON drives `AEWAnim.toCss(preset)` (CSS @keyframes for the preview tile) and `AEWAnim.toHost(preset, opts)` (the argument for `anim.apply`).

## 4. Expression library (panel/data/expressions.json)
`{id, name, appliesTo:["position"|"scale"|"rotation"|"opacity"|"any"], params:[{id,label,default,min,max}], code:"…{{param}}…", preview:{kind:"wiggle"|"bounce"|"overshoot"|"loop"|"spin"}}`. At least: wiggle, wiggle (smooth), loop cycle, loop ping-pong, bounce (decay), overshoot/inertia, constant spin, time-offset follow, random hold, oscillate (sine), look-at (rotation toward a layer), squash and stretch on scale, counter/number tick on source text.

## 5. Design system
Subject: a working tool docked beside a timeline. It should read as a piece of the editing desk: instrument-like, dense, colour-coded, with motion that demonstrates motion.

**Palette** (cool graphite so the hue-coded sections can carry the colour):
| Token | Hex | Use |
|---|---|---|
| `--ink` | `#17181c` | panel background |
| `--well` | `#1f2126` | cards, wells |
| `--lift` | `#2a2d34` | raised controls, hover |
| `--line` | `#363a43` | hairlines, borders |
| `--text` | `#e9ebf0` | primary text |
| `--mute` | `#8f95a3` | secondary text |
| Section hues | Layers `#6aa9ff`, Transform `#53d6c5`, Motion `#b48cff`, Time `#ffb155`, FX `#ff6fae`, Text `#ffd75e`, Color `#8fe36b`, Shapes `#ff8a5b`, Comps `#7cc4ff`, Project `#c2c7d2`, Matte `#5ee0a0`, Ideas `#f2a3ff`, Folders `#9db4ff`, Stats `#9aa3b5` | icon tint, active rail marker, focus ring and primary button of that section |

**Type:** `"Segoe UI Variable Text", "Segoe UI", system-ui`; sizes 11 / 12 / 13 / 15; weights 400, 600. Section titles 13/600 in sentence case; no all-caps labels.
**Shape:** radius 8 for cards, 6 for controls, 999 for chips. Borders 1 px `--line`; raised controls get a 1 px top highlight `rgba(255,255,255,.06)` and a soft drop `0 1px 0 rgba(0,0,0,.35)`. Hover: lift colour plus a 1 px ring in the section hue at 55 % alpha and a faint outer glow; active: pressed inset. Focus-visible: 2 px ring in the section hue.
**Layout:**
```
wide (>= 340 px)                    narrow (< 340 px)
+----+---------------------------+  +---------------------------+
|rail| header: search      [gear]|  | header: search      [gear]|
| L  +---------------------------+  +---------------------------+
| T  | pinned strip              |  | rail as a scrolling strip |
| M  +---------------------------+  +---------------------------+
| …  | section body: groups of   |  | pinned strip              |
|    | tool tiles / preview cards|  | section body              |
+----+---------------------------+  +---------------------------+
| job bar | status | system strip |  | job / status / system     |
+--------------------------------+  +---------------------------+
```
- Rail: 44 px, icon + 2-letter caption on hover tooltip; active item shows a 3 px hue bar and tinted icon well.
- Tool tiles: CSS grid `repeat(auto-fill, minmax(72px, 1fr))`, 56 px tall, icon above label (label 11 px, one line, ellipsis); disabled tiles dim and explain why in the status line on hover.
- Preview cards: grid `repeat(auto-fill, minmax(132px, 1fr))`; a 16:9 stage on top that plays its animation on hover (and always for the focused card), name and chips below, primary action on click, secondary actions revealed on hover.
- Group headers: 13/600 with a count chip; collapsible; state remembered.
- Nothing may overlap or overflow at 220 px wide; everything wraps or scrolls inside its own region.
**Motion:** preview stages are the showpiece. Elsewhere: 90 ms colour/shadow transitions on controls; section change is an 120 ms fade/slide of 6 px; toasts slide up. `prefers-reduced-motion` stops everything except user-triggered previews.
**Live preview:** "Use my frame" captures the current comp frame (`context.frame`) and every preview stage uses it instead of the sample tile; animation presets move that image exactly as the keyframes will; effect looks are approximated with CSS filters and labelled "approximate".

## 6. Text preset data (panel/data/text-presets.json)
```json
{ "id": "rise-by-char", "name": "Rise in by character", "group": "in", "durationFrames": 20, "basedOn": "chars",
  "from": { "opacity": 0, "position": [0, 40], "scale": [100, 100], "rotation": 0, "tracking": 0, "blur": [0, 0] },
  "selector": { "animate": "start", "shape": "rampUp", "easeHigh": 0, "easeLow": 0, "randomize": false, "smoothness": 100 },
  "ease": [0.2, 0.7, 0.2, 1] }
```
`from` holds the animator property values (the state characters start in; only the listed properties are added to the animator). `selector.animate` says which Range Selector value is keyframed across the duration (`start` 0→100 for an in, `end` 100→0 or `offset` −100→100 as the preset states with `"values":[a,b]`). `basedOn`: chars, words or lines. `group`: in, out, loop. The same JSON drives `AEWAnim.textToCss(preset, sampleText)` (per-character spans with staggered CSS animation) and `text.animate`.

## 7. Effect looks (panel/data/recipes.json, extended)
Each recipe may carry `"preview": {"filter": "<CSS filter list>", "blend": "<css background overlay or empty>", "animated": false}` used by the preview stage, always labelled approximate. Looks that move (shake, flicker) may set `"animated": true` and a `"css"` keyframe body.

## 8. Who owns what in this build
- Host commands (section 2) and their live tests: host agent. Files `panel/jsx/aew_layers.jsx`, `aew_transform.jsx`, `aew_time.jsx`, `aew_anim.jsx`, `aew_text.jsx`, `aew_color.jsx`, `aew_shapes.jsx`, `aew_comps.jsx`, `aew_project.jsx`, tests `harness/tests/v2_*.jsx`. May edit the load list in `harness/tests/_lib.jsx` only.
- Data and preview engine: data agent. Files `panel/data/anim-presets.json`, `text-presets.json`, `expressions.json`, `gradients.json`, `palettes.json`, additions to `recipes.json`, `panel/js/anim-engine.js` (UMD, global `AEWAnim`), `panel/js/test/anim.test.js`.
- Panel shell, design system, registry, wiring: lead. Files `panel/index.html`, `panel/css/*`, `panel/js/*.js` except `anim-engine.js`.

## 9. Additions from the reference-video study (docs/research/i-reference-videos.md)
Host commands (same rules as section 2; put them in the file whose topic fits, tests in `harness/tests/v2_more.jsx`):
- `inspect.transform {}`: read-only. For the first selected layer: `{layer, index, count (selected layers), position, scale, rotation, opacity, anchor, is3D, hasKeys:{position,scale,rotation,opacity,anchor}, size:[w,h]}`; `{layer:null, count:0}` when nothing is selected.
- `transform.set {position?:[x,y(,z)], scale?:[x,y], rotation?:deg, opacity?:0..100, anchor?:[x,y], relative?:false}`: sets the given values on every selected layer at the playhead (adds a key only if that property already has keys); `relative:true` adds instead of replacing. Skips locked layers and expression-driven properties.
- `fx.manager.list {scope:"comp"|"project"}`: one row per effect type: `{matchName, name, total, enabled, layers}` plus `totalEffects`. `fx.manager.set {matchName|"*", action:"enable"|"disable"|"delete", scope}`: acts on every instance; one undo.
- `layer.precomposeEach {}`: precompose every selected layer into its own comp (move all attributes, named after the layer), keeping stack order; locked layers skipped.
- `subs.import {entries:[{start,end,text}], size?, color?, position:"bottom"|"center"|"top", maxEntries:400}`: one text layer per subtitle entry, in/out from the entry times (seconds, comp time), placed in the caption-safe area, all in one undo; refuses more than `maxEntries`.
- `shape.inspect {}` / `shape.set {stroke?:bool, strokeWidth?, strokeColor?, fill?:bool, fillColor?, opacity?, trimStart?, trimEnd?, trimOffset?, cap?:"butt"|"round"|"projecting", join?:"miter"|"round"|"bevel", dashes?:[dash,gap]|null}` on the selected shape layers (creates the stroke/fill/trim operator when missing).
- `project.importFile {path, addToComp:true}`: import one image/video/audio file (not .aep) and optionally add it to the active comp at the playhead. Used by "paste image from clipboard" (the panel saves the PNG first).
- `system.purge {}`: `app.purge(PurgeTarget.ALL_CACHES)` (not undoable; says so in the result).
- `gradient.apply` gains `lock:true`: start/end points are driven by expressions from the layer's bounds (`sourceRectAtTime`) so the ramp follows the layer.
- `text.split` gains `{controllerNull:true, order:"forward"|"reverse", keepAnimators:false}`: optional null parenting all pieces.
- `text.counter {from, to, durationFrames, decimals:0, prefix:"", suffix:"", grouping:"none"|"comma"|"dot"|"indian", at:"playhead"}`: a text layer whose source text is an expression driven by a keyframed Slider Control on the same layer.
Panel-only additions (lead): live Transform inspector with link-scale and reset; three property clipboard slots; SRT file picker and parser; paste image from clipboard; reference viewer; shared large preview stage with description; Recent and Favourite pills with counts on every preset library; double-click to apply; per-preset "by characters / words / lines" for text; counts on every header; tooltips on every control.

## 10. Second batch from the video study (lower priority than section 9; tests in `harness/tests/v2_batch2.jsx`)
- `mask.split {}`: one selected layer with 2+ masks → one duplicate per mask, each keeping only its mask; original disabled (kept).
- `path.track {progressKeys:true}`: two selected layers, one with a mask or shape path → the other layer's Position gets an expression following that path (`pointOnPath`) driven by a "Progress" slider (keyed 0→100 over the layer span when `progressKeys`), with optional auto-orient note. Refuse clearly if `pointOnPath` is unavailable.
- `rig.orbit {radius:600, tilt:0, spin:true}`: 3+ selected layers → make them 3D, arrange on a ring around a new control null (rotation expression on the null driven by a "Spin (deg/sec)" slider), each layer facing outward; `rig.orbit.remove` not needed (one undo).
- `fake.extrude {depth:20, color:[r,g,b]|null}`: text or shape layer → N stacked offset duplicates behind it under one precomp-free group (parented to the original), darker colour via Fill effect; cap depth at 60 copies.
- `look.glass {blur:40, tint:[1,1,1], tintAmount:12, stroke:true, toSelected:false}`: adds a frosted-glass card: an adjustment layer with blur + slight brightness, a rounded-rect matte from a shape layer centred in comp (or matching each selected layer's bounds when `toSelected`), optional 2 px light stroke; layers named with the prefix "Glass" so `look.glass.remove {}` can delete exactly those layers in the active comp.
- `comp.resize {width,height, scaleLayers:true}`: change the active comp's size; when `scaleLayers`, parent all unparented layers to a temporary null, scale/move the null to fit (cover), then remove the null keeping transforms.
- `layer.lumaMatte {invert:false}`: two selected layers → the upper becomes the luma track matte of the lower (17.5: must be adjacent; move it directly above).
- `color.randomize {palette:[[r,g,b],…]}`: apply random palette colours to the selected layers (same targets as `color.apply`), seeded so one Undo restores.
- `keys.easeSide {side:"in"|"out"|"both", x1,y1,x2,y2}`: like `ease.bezier` but only writes the in or out side of each selected key.
- `expr.scan {}`: every expression on the selected layers as `{layer, property, expression}` (so the panel can save one to the library).
