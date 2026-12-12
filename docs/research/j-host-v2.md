# J. Host commands for AE Workbench v2 (verified in After Effects 2020 17.5)

Owner: host agent. Spec: `docs/SPEC-V2.md` sections 2, 3, 6, 9 and 10. Everything below was run in the live AE 17.5x40 on this machine.

## How to read this
- Every command goes through `AEW.dispatch(id, argsJson)` and returns the usual envelope (`docs/CONTRACTS.md`). Shapes below are the `result` object.
- **M** = mutating: one undo group, `AEW.touch()` before the first change, one Ctrl+Z restores. **R** = read-only / not an undo step.
- Refusals are `code:"precondition"` and change nothing. A failure after the first change is rolled back (`rolledBack:true`).
- `skipped` is always `[{layer, index, why}]` (keyframe commands: `[{layer, property, why}]`). A command fails only when nothing at all can be done.
- Colours are `[r,g,b]` 0..1. Times are comp seconds. "Selection" = selected layers of the active comp (falls back to the last active comp while the panel has focus).
- Layer indices in results are read after all layers of the command exist.
- Load order (panel `core.js` must add these after `aew_extras`): `aew_layers, aew_transform, aew_time, aew_anim, aew_text, aew_color, aew_shapes, aew_comps, aew_project, aew_rigs`. `aew_transform` **redefines `align.to`** (v1 behaviour kept, `to:"selection"` added), so it must load after `aew_extras`.

## aew_layers.jsx
| id | | args | result |
|---|---|---|---|
| `layer.solid` | M | `{color:[r,g,b] (default grey), name?}` | `{layer, index, inPoint, outPoint, width, height, color}`. Comp-sized, spans the selection (or comp), above the topmost selected layer, selected. |
| `layer.background` | M | `{color? (default black)}` | `{layer:"Background", index, color}`. Comp-sized, bottom of stack, 0..duration, unlocked. |
| `layer.text` | M | `{text:"Text", size? 1..1296, color?, justify:"center"\|"left"\|"right"}` | `{layer, index, inPoint, outPoint, font, size}`. Anchor at the text bounds centre, bounds centred in comp. |
| `layer.camera` | M | `{preset:"35mm"\|"50mm"\|"twoNode"}` | `{layer, index, zoom, focalLength, twoNode}`. zoom = compWidth·f/36; 35/50mm are one-node, twoNode is 50 mm with POI at comp centre. |
| `layer.light` | M | `{type:"point"\|"spot"\|"ambient"\|"parallel"}` | `{layer, index, type}` |
| `layer.shape` | M | `{kind:"rect"\|"ellipse"\|"polygon"\|"star"\|"line", size:[w,h]=[200,200], fill:[rgb]\|null (default white; none for line), stroke:[rgb]\|null, strokeWidth=4, roundness=0, points (star 5, polygon 6)}` | `{layer, index, kind, size, fill, stroke}`. Anchor [0,0] = shape centre, layer at comp centre. Refuses when both fill and stroke are null (a line falls back to a stroke). |
| `layer.unprecompose` | M | `{}` (exactly one precomp layer selected) | `{moved, layers:[names], removedLayer, precompKept, notes:[]}`. Copies keep comp times (clipped to the precomp layer's span; never-visible layers are not copied and listed in `notes`), parent links inside the set are restored, the precomp item stays. Refuses (listing them) when the precomp layer has position offset, scale, rotation, opacity, animated transform, effects, masks, 3D, time remap, stretch, blend mode, track matte or a parent. |
| `layer.parentToNull` | M | `{name?, threeD?}` | same as `layer.null {parent:true}`: `{layer, index, inPoint, outPoint, is3D, parented:[names], skipped}` |
| `layer.unparent` | M | `{keepTransform:true}` | `{unparented:[names], keepTransform, skipped}`. false = `setParentWithJump(null)` (local values kept, layer jumps). |
| `layer.switch` | M | `{prop:"motionBlur"\|"threeD"\|"shy"\|"solo"\|"guide"\|"collapse"\|"adjustment"\|"lock"\|"visible"\|"audio", value:true\|false\|"toggle" (default toggle)}` | `{prop, changed:[{layer, value}], skipped}`. Locked layers are skipped except for `lock`. collapse: precomp/shape/text only. |
| `layer.select` | R | `{mode:"all"\|"none"\|"invert"\|"sameLabel"\|"sameType"\|"children"\|"above"\|"below"}` | `{mode, selected, layers:[names], lockedSkipped}`. Selection is not in AE's undo history, so this is not an undo step. Locked layers are never selected. |
| `layer.label` | M | `{label:0..16}` | `{label, changed:[names], skipped}` |
| `layer.precomposeEach` (§9) | M | `{}` | `{precomposed:[{layer, comp, compId, index}], skipped}`. One comp per layer ("<name> Comp"), move all attributes, same stack index. |

## aew_transform.jsx
Movable = unlocked, has a picture, unparented, 2D, position not animated/separated/expression, not rotated (same rules as v1 `align.to`). Bounds = source rect at the playhead × scale.

| id | | args | result |
|---|---|---|---|
| `align.to` | M | `{x?:"left"\|"center"\|"right", y?:"top"\|"center"\|"bottom", safe?:"title"\|"action", to:"frame"\|"selection"}` | `{aligned:[names], skipped, area:"frame"\|"title"\|"action"\|"selection"}`. selection = union bounds of the movable selected layers (needs 2+); `safe` is ignored with selection. |
| `transform.center` | M | `{axis:"both"\|"x"\|"y"}` | `{centered:[names], axis, skipped}` |
| `distribute` | M | `{axis:"x"\|"y", by:"centers"\|"gaps"}` | `{distributed:[names], axis, by, skipped}`. 3+ movable layers; the two extremes stay. |
| `fit.toComp` | M | `{mode:"width"\|"height"\|"fill"\|"fit"\|"stretch"}` | `{fitted:[{layer, scale:[x,y]}], mode, skipped}`. Bounds centred in comp, flips kept; animated scale skipped. |
| `flip` | M | `{axis:"h"\|"v"}` | `{flipped:[{layer, scale:[x,y]}], axis, skipped}`. Position untouched (flips around the anchor); animated scale skipped. |
| `transform.reset` | M | `{props:["position","scale","rotation","opacity","anchor"] (default all), removeKeys:false}` | `{reset:[{layer, props:[...]}], removeKeys, skipped:[{layer, index, why:"<prop>: ..."}]}`. Defaults: position comp centre, anchor = source centre (text/shape [0,0]), scale 100, rotation 0 (3D: X/Y/Z/Orientation), opacity 100. Keyed props are skipped unless `removeKeys`. Cameras/lights skipped. |
| `transform.nudgeScale` | M | `{percent}` (≠0, >−100, ≤1000) | `{scaled:[{layer, scale:[x,y], keyed}], factor, skipped}`. Multiplicative; keyed scale gets a key at the playhead. |
| `inspect.transform` (§9) | R | `{}` | `{layer:null, count:0}` or `{layer, index, count, position, scale, rotation, opacity, anchor, is3D, hasKeys:{position,scale,rotation,opacity,anchor}, size:[w,h]\|null}`. Values at the playhead; position/anchor/scale are 2 values for 2D layers, 3 for 3D. |
| `transform.set` (§9) | M | `{position?:[x,y(,z)], scale?:[x,y], rotation?, opacity? 0..100, anchor?:[x,y], relative:false}` | `{set:[{layer, props:[...]}], relative, skipped}`. A key is added at the playhead only where the property already has keys; separated position handled; expression-driven props skipped per prop. |
| `anchor.move` | M | unchanged (v1, `aew_extras.jsx`) | |

## aew_time.jsx
| id | | args | result |
|---|---|---|---|
| `time.sequence` | M | `{offsetFrames:0, order:"stack"\|"reverse"\|"selection", overlapFrames:0, from:"first"\|"playhead"}` | `{sequenced:[{layer, inPoint, outPoint}], offsetFrames, overlapFrames, skipped}`. offsetFrames>0: in-points step by N frames; 0: end to end, each starting `overlapFrames` before the previous ends. Layers slide (keys move with them). `selection` = click order. |
| `time.trim` | M | `{to:"workarea"\|"playheadIn"\|"playheadOut"\|"comp"}` | `{trimmed:[{layer, inPoint, outPoint, clampedToSource}], to, skipped}`. Content does not move; footage is clamped to its source; reversed layers skipped. |
| `time.moveTo` | M | `{edge:"in"\|"out", at:"playhead"}` | `{moved:[{layer, inPoint, outPoint}], edge, skipped}` |
| `time.split` | M | `{}` | `{split:[{layer, first:[in,out], second:[in,out], secondIndex}], at, skipped}`. Duplicate + trim; second part is the upper layer and ends selected. Playhead must be inside the layer. |
| `time.reverse` | M | `{}` | `{reversed:[{layer, method:"stretch", stretch, inPoint, outPoint} \| {layer, method:"keyframes", properties}], skipped}`. Footage/precomps: negative stretch, same comp span. Others (text, shape, solid, null...): every keyframed property mirrored around the visible span (first visible frame ↔ last visible frame), eases mirrored. Time-remapped layers skipped. |
| `time.freeze` | M | `{}` | `{frozen:[{layer, sourceTime, at}], skipped}`. Time remap with one hold key at the playhead; span unchanged. |
| `time.loop` | M | `{mode:"cycle"\|"pingpong"\|"offset"\|"continue", on:"selectedProps"\|"timeRemap"}` | `{looped:[{layer, property, expression[, outPoint]}], mode, skipped}`. `loopOut("<mode>")`; refuses properties with <2 keys or an existing expression. timeRemap enables remapping when needed and extends the out point to the comp end. |
| `time.stretchKeys` | M | `{percent}` 1..10000, ≠100 | `{moved:[{layer, property, keys}], skipped, percent, anchor}`. Around the earliest selected key; speeds divided by the factor so curve shapes are kept; keys stay selected. |
| `keys.reverse` | M | `{}` | `{moved, skipped}`. Per property, 2+ selected keys mirrored in their own span; in/out eases swapped (1D/multi-D speeds negated, spatial tangents swapped). |
| `keys.stagger` | M | `{offsetFrames}` ≠0 | `{moved, skipped, offsetFrames, layers}`. Layer i (by stack order, unlocked layers only) shifts its selected keys by i·offset. |
Key moves refuse a property when a moved key would land on an unselected key.

## aew_anim.jsx
### `anim.apply` (M)
Args `{preset, at?:"in"\|"out"\|"playhead" (default "out" for group out, else "in"), durationFrames? (default preset.durationFrames, else 12), strength? 0.1..3 (default 1), overwrite?:false}`. Preset format: SPEC-V2 §3 / `panel/data/anim-presets.json` (also `scale:[mx,my]` and loop presets `expression:{prop, code}`).
Result `{layers:[{layer, index, start, keyed:[{prop, property, keys, times:[...], values:[...]}]}] , at, durationFrames, strength, notes:[], skipped}`; expression presets give `{layer, index, expression:<prop>, code}` per layer.
- Key times: start + t·duration, snapped to frames (kept exact only if two keys would merge). `in`: layer in point; `out`: the end key on the **last visible frame** (out point − 1 frame); `playhead`: comp time.
- Values: position/x/y = value of the existing curve at that key time + v·(source rect × current scale)·strength; scale = current × max(0, 1+(v−1)·strength) per axis (z only on 3D layers for a single multiplier); rotation = current + v·strength; opacity = current × v (not scaled by strength, as in the preview engine); blur = v·strength px on a Gaussian Blur named "AEW Blur" (added if missing, re-used if present).
- Separated position: X and Y keyed separately (1D eases). Position keys get linear spatial tangents (zero tangents) so the path is straight and the ease formula holds.
- Eases: spec formula per segment (`AEW.writeBezier`), per dimension for non-spatial, path length for spatial; a segment without an ease is linear.
- Existing keys are kept. A track whose property already has a key within half a frame of one of its key times is skipped (`why: "<prop> track: ...: a key already exists at t (pass overwrite:true)"`) unless `overwrite:true` (then those keys are replaced). Expression-driven properties, locked layers, cameras/lights and audio-only layers are skipped.
- Loop presets: `{{frames}}`/`{{strength}}` still present in `expression.code` are filled with durationFrames/strength; code already filled by `AEWAnim.toHost` is applied as is.

### Easing
| id | | args | result |
|---|---|---|---|
| `ease.bezier` | M | `{x1,y1,x2,y2}` x in 0..1, y in −5..6 | `{pairs, curve:{x1,y1,x2,y2}, notes:[], skipped}`. Each selected key with a next key. Influence clamped to 0.1..100; spatial y clamped to 0..1 with a note. |
| `ease.read` | R | `{}` | `{x1,y1,x2,y2, layer, property, key}`; `{hold:true}` for a hold; `{x1:0,y1:0,x2:1,y2:1, linear:true}` for a linear segment; `flat:true` when the segment does not change value. Multi-D: the dimension that changes most. |
| `keys.easeSide` (§10) | M | `{side:"in"\|"out"\|"both", x1,y1 (out side), x2,y2 (in side)}` | `{sides, side, notes, skipped}`. out side of key k uses segment k→k+1, in side uses k−1→k; the other side is untouched. |

### Expressions
| id | | args | result |
|---|---|---|---|
| `expr.apply` | M | `{id, params?}` or `{entry:<library entry>, params?}` | `{applied:[{layer, property, error\|null}], id, code, skipped}`. Library read from `panel/data/expressions.json` when only `id` is given. `{{param}}` filled from params or defaults; numbers checked against min/max; strings escaped. Targets: selected properties, else `appliesTo[0]` (position/scale/rotation/opacity/sourceText) on the selected layers. |
| `expr.remove` | M | `{}` | `{removed:[{layer, property}], skipped}`. Selected properties, else every expression on the selected layers. |
| `expr.bake` | M | `{}` (properties with expressions selected) | `{baked:[{layer, property, keys}]}`. AE's "Convert Expression to Keyframes" (menu id checked, no dialog): a key every frame of the layer span. Refuses above ~3000 keys and when the comp is not the active timeline item (the menu acts on the active timeline). |
| `expr.scan` (§10) | R | `{}` | `{expressions:[{layer, index, property, matchName, expression, enabled, error\|null}], count}` |

## aew_text.jsx
| id | | args | result |
|---|---|---|---|
| `text.animate` | M | `{preset, at?, durationFrames?}` (preset: §6 / `text-presets.json`) | `{layers:[{layer, index, animator, props:[...], selector:{animate, values, times:[t0,t1], basedOn, shape, loop}, pxScale}], at, durationFrames, skipped}`. One Text Animator (named preset.name) with the `from` properties, one Range Selector: Based On (chars 1, charsExcludingSpaces 2, words 3, lines 4), Shape, Ease High/Low (non-Square only), Smoothness (Square only), Randomize, static `start/end/offset`; the `animate` value keyed `values` (defaults start 0→100, end 100→0, offset −100→100) with the preset ease. Position and blur px are scaled by fontSize/100 (presets are authored for 100 px type). Group `loop` adds `loopOut("cycle")` to the keyed selector value. |
| `text.fonts` | R | `{}` | `{fonts:[{font, count, layers:[{comp, compId, layer, index, keyed}]}], note}` (PostScript names, whole project) |
| `text.replaceFont` | M | `{from, to}` (PostScript names) | `{changed:[{comp, layer, index}], from, to, substituted:false, skipped:[{comp, layer, index, why}]}`. Static source text only; locked/keyframed/expression layers reported. |
| `text.case` | M | `{mode:"upper"\|"lower"\|"title"\|"sentence"}` | `{changed:[{layer, from, to}], mode, note, skipped}` |
| `text.split` | M | `{by:"lines"\|"words"\|"chars", controllerNull:false, order:"forward"\|"reverse", keepAnimators:false}` | `{split:[{layer, by, layers:[names], originalHidden:true, controller\|null}], note, skipped}`. One point-text layer per unit (left-justified, named "<layer> - <unit>"), positioned by measuring the text (approximate: kerning across the cut is ignored); original kept with its video switch off. Max 200 units per call. Skips keyframed text, animated/separated position, paragraph text, 3D. |
| `subs.import` (§9) | M | `{entries:[{start,end,text}], size? (4.5% of comp height), color?, position:"bottom"\|"center"\|"top", maxEntries:400}` | `{created, layers:[{layer, inPoint, outPoint, index}], skipped:[{entry, why}]}`. Centre-justified, inside the 10% title-safe band; `\n` becomes a line break; entries starting after the comp end are reported. |
| `text.counter` (§9) | M | `{from:0, to:100, durationFrames:60, decimals:0, prefix:"", suffix:"", grouping:"none"\|"comma"\|"dot"\|"indian", at:"playhead"\|"in"}` | `{layer, index, keys:[t0,t1], from, to, expression}`. New text layer with a Slider Control "Count" keyed from→to (linear) and a source-text expression. |from|,|to| ≤ 1,000,000 (Slider Control range). |

## aew_color.jsx
| id | | args | result |
|---|---|---|---|
| `color.apply` | M | `{color, target:"auto"\|"fill"\|"stroke"\|"solid"\|"text"\|"effect"}` | `{colored:[{layer, colored:"text fill"\|"N shape fills"\|"Fill effect (added)"\|"Fill effect (existing)"...}], color, target, skipped}`. auto: text→fill, shape→fills (strokes if no fill), solid→Fill effect (source untouched); footage needs `effect`. An existing Fill effect is re-used. Keyed colours get a key at the playhead. |
| `color.read` | R | `{}` | `{colors:[{color, hex, sources:[...]}]}` (text fill/stroke, shape fills/strokes, solid colour, every colour parameter of every effect) |
| `gradient.apply` | M | `{type:"linear"\|"radial", colors:[[rgb],...] (2+), angle:180, lock:false}` | `{applied:[{layer, start, end, reused, locked}], type, angle, note, skipped}`. Gradient Ramp named "AEW Gradient" (re-used). CSS angle convention (0° up, 90° right), line spans the bounds like CSS `linear-gradient`; radial = centre to far corner. Only first and last colour (Ramp is two-colour; `note` says so). `lock:true` (§9): start/end are expressions on `sourceRectAtTime` so the ramp follows the layer. |
| `color.randomize` (§10) | M | `{palette:[[rgb],...], seed?}` | `{colored:[{layer, color, colored}], seed, skipped}`. Same targets as `color.apply` auto; neighbours never get the same colour; same seed → same colours. |

## aew_shapes.jsx
| id | | args | result |
|---|---|---|---|
| `shape.add` | M | `{op:"trimPaths"\|"repeater"\|"roundCorners"\|"wiggle"\|"offset"\|"stroke"\|"fill", params}` params: trimPaths `{start,end,offset}`, repeater `{copies=3, offset, position:[x,y], rotation, scale}`, roundCorners `{radius=10}`, wiggle (Wiggle Paths) `{size, detail, wigglesPerSecond}`, offset `{amount=10}`, stroke `{color, width=4}`, fill `{color}` | `{added:[{layer, op, name}], skipped, note}`. Added at the end of the root contents (acts on every group above). |
| `shape.fromText` | M | `{}` | `{created:[names], from, skipped, note}`. AE's "Create Shapes from Text" (menu, no dialog); AE hides the originals. Needs the comp to be the active timeline item. |
| `shape.fromMask` | M | `{}` | `{created:[{layer, shapeLayer, paths, animatedPathsCopiedAtPlayhead}], skipped, note}`. No menu exists in 17.5: masks are copied as paths (filled with the mask colour) into a new shape layer with the same static transform, above the source. Feather/expansion/mode/inversion are not carried. |
| `shape.inspect` (§9) | R | `{}` | `{layers:[{layer, index, strokes, fills, trims, stroke:{enabled,color,width,opacity,cap,join,dashes:[dash,gap]\|null}\|null, fill:{enabled,color,opacity}\|null, trim:{start,end,offset}\|null}], count}` (first of each kind) |
| `shape.set` (§9) | M | `{stroke?:bool, strokeWidth?, strokeColor?, fill?:bool, fillColor?, opacity?, trimStart?, trimEnd?, trimOffset?, cap?:"butt"\|"round"\|"projecting", join?:"miter"\|"round"\|"bevel", dashes?:[dash,gap]\|null}` | `{changed:[{layer, strokes, fills, trims, created:[...]}], skipped}`. Applies to every stroke/fill/trim on the layer; creates a root stroke/fill/trim when one is needed and missing; `stroke:false`/`fill:false` disable; `opacity` sets both stroke and fill opacity. |

## aew_comps.jsx
| id | | args | result |
|---|---|---|---|
| `comp.tree` | R | `{}` | `{comp:{id,name}, parents:[{id,name,parents:[...]}], children:[{id,name,children:[...]}]}` (depth 4; deeper levels give `more:<count>`) |
| `comp.open` | R | `{id}` | `{id, name}` |
| `comp.list` | R | `{filter?}` | `{comps:[{id, name, width, height, fps, duration, layers, usedIn, folder}]}` |
| `comp.new` | M | `{preset:"1080p30"\|"1080p60"\|"4k30"\|"vertical1080"\|"square1080"\|"custom", width,height,fps (custom), duration:10, name?}` | `{id, name, width, height, fps, duration}` (opened) |
| `comp.settings` | M | `{width?, height?, fps?, duration?, recenter:false}` | `{width, height, fps, duration, recentered, notes}`. recenter shifts every unparented layer (keys included, locked ones too) by half the size change. |
| `comp.trimToWorkArea` | M | `{}` | `{duration, shiftedBy, layers, compMarkersKept, compMarkersDropped}`. Native: layers slide (locked ones too), comp markers outside the work area are dropped. |
| `comp.cropToSelection` | M | `{margin:0}` | `{width, height, offset:[dx,dy], boundsOf:[names], layersMoved, notes, skipped}`. Union of rotated bounds of the selected 2D layers, whole pixels; every unparented layer shifted (camera/light POI too). |
| `comp.saveFrame` | R | `{path?}` (.png, folder must exist) | `{path, frame, time, width, height}`. Default: next to the saved project as `<project>_<comp>_f<frame>.png`, else `Documents\AEWorkbench\cache\frames\`. |
| `comp.duplicate` | M | `{}` | `{id, name, from}` |
| `context.frame` | R | `{maxWidth:480, path?}` | `{path, time, width, height, compWidth, compHeight, displayWidth}`. Default `Documents\AEWorkbench\cache\preview\frame.png` (overwritten; add a cache-buster). Full comp resolution (see deviations). |
| `comp.resize` (§10) | M | `{width, height, scaleLayers:true}` | `{width, height, scaled, scale, layers}`. Temporary null, cover scale, null removed; keyed positions are carried. |

## aew_project.jsx
| id | | args | result |
|---|---|---|---|
| `project.organize` | M | `{}` | `{moved, counts:{Comps,Precomps,Footage,Audio,Images,Solids}, foldersCreated:[...]}`. Root items only; existing root folders with those names are re-used. |
| `project.removeUnused` | M | `{dryRun:true}` | `{dryRun, unused:[{id,name,kind}], removed, note?}` |
| `project.saveIncrement` | R | `{}` | `{path, from}`. `name_v001.aep` → `name_v002.aep` (next free number, padding kept; unversioned → `_v002`). Not an undo step. |
| `project.reveal` | R | `{}` | `{path, kind:"footage"\|"project", exists}`; the panel opens Explorer. |
| `fx.removeAll` | M | `{}` | `{removed:[{layer, effects}], skipped}` |
| `fx.copyTo` | M | `{}` | `{source, copied:[{layer, effects}], notes:[...], skipped}`. Topmost selected layer → the others: names, enabled state, values, keys (eases, tangents) and expressions. Custom-data params (Curves, Levels histograms) are listed in `notes`. |
| `fx.toggle` | M | unchanged (v1) | |
| `fx.manager.list` (§9) | R | `{scope:"comp"\|"project"}` | `{effects:[{matchName, name, total, enabled, layers}], totalEffects, scope}` |
| `fx.manager.set` (§9) | M | `{matchName\|"*", action:"enable"\|"disable"\|"delete", scope}` | `{affected, layers, action, matchName, scope, skippedLocked}` |
| `project.importFile` (§9) | M | `{path, addToComp:true}` | `{item, id, layer\|null, index\|null}`. Footage only (projects refused); the layer starts at the playhead. Undoable. |
| `system.purge` (§9) | R | `{}` | `{purged:true, undoable:false, note}`. Verified: it also clears the undo history (Ctrl+Z after it no longer undoes the previous step); the panel should confirm first. |

## aew_rigs.jsx (§10)
| id | | args | result |
|---|---|---|---|
| `mask.split` | M | `{}` (one layer, 2+ masks) | `{pieces:[{layer, index, mask}], original, originalHidden:true}` |
| `path.track` | M | `{progressKeys:true}` (two layers) | `{follower, path, progressKeyed, note}`. The layer with a mask (first mask) or a Bezier shape path is the path; the other gets a "Progress" slider (0→100 over its span) and `L.toComp(path.pointOnPath(progress))` on Position. Refuses parented/separated/expression followers and parametric-only shapes. |
| `rig.orbit` | M | `{radius:600, tilt:0, spin:true}` (3+ layers) | `{control, layers:[{layer, angle}], radius, tilt, skipped}`. 3D null "Orbit control" at comp centre, X rotation = tilt, Y rotation = value + "Spin (deg/sec)" slider (30, or 0 when spin:false) × time; layers 3D, parented, on the ring at 360·i/n with Y rotation = angle. |
| `fake.extrude` | M | `{depth:20, color:[rgb]\|null}` | `{extruded:[{layer, copies, step}], skipped, note}`. min(60, depth) duplicates below the original, parented to it, offset step·k·(0.707, 0.707) in its space, Fill effect colour (default dark grey), marked shy. Static, 2D text/shape layers only. |
| `look.glass` | M | `{blur:40, tint:[1,1,1], tintAmount:12, stroke:true, toSelected:false}` | `{cards:[{blur, matte, stroke\|null, size:[w,h], center:[x,y]}], skipped}`. "Glass blur N" adjustment layer (Gaussian Blur, Fill tint at tintAmount %), "Glass matte N" rounded rect as its alpha matte directly above, optional "Glass stroke N" (2 px white 45 %). Without toSelected: one 60 %×40 % card at comp centre above the topmost selected layer; toSelected: one card per selected layer, its bounds + 48 px, directly behind it. |
| `look.glass.remove` | M | `{}` | `{removed:[names], skipped}` (layers named `Glass blur/matte/stroke N` in the active comp) |
| `layer.lumaMatte` | M | `{invert:false}` (two layers) | `{matte, layer, inverted, matteIndex, layerIndex}`. Upper layer moved directly above the lower one (17.5 mattes are positional). |
| `color.randomize`, `keys.easeSide`, `expr.scan`, `comp.resize` | | see the colour, easing, expression and comp tables | |

## Verified live (AE 17.5x40, this machine)
| suite | checks | covers |
|---|---|---|
| `v2_layers` | 100/100 | every aew_layers §2 command: values, single undo, refusal leaves project identical, locked in selection |
| `v2_transform` | 48/48 | align (frame, safe, selection), center, distribute, fit, flip, reset, nudge |
| `v2_time` | 61/61 | all time/keys commands incl. eases mirrored by keys.reverse |
| `v2_anim` | 89/89 | pop-in (times, values, every ease checked against the formula), strength 0.5/2/3, durationFrames, position slide (path-length ease, curve = cubic-bezier at mid-time within 0.5 px), rotation+opacity at out, blur at playhead, existing keys kept, same-time key skip/overwrite, separated dimensions, locked skipped, loop expression preset, ease.bezier→ease.read round trips within 0.01 on 1D, 3D non-spatial (scale), 2D non-spatial (rect size) and spatial (position) for 3 curves, 1D curve = cubic-bezier, overshoot 1D/spatial, expr.apply/remove/bake |
| `v2_text` | 40/40 | text.animate (animator, props, selector keys/ease, cascade offset at out, loop at playhead), fonts, replaceFont (ArialMT → SegoeUI-Bold, missing font), case, split words/lines |
| `v2_color_shapes` | 41/41 | color.apply/read, gradient linear/radial, all shape.add ops, shape.fromText, shape.fromMask |
| `v2_comps_project` | 57/57 | all comp and project §2 commands incl. saveIncrement on a project saved in fixtures/generated |
| `v2_more` | 71/71 | all §9 commands |
| `v2_batch2` | 58/58 | all §10 commands |
Existing set after the changes: t_actions 44/44, t_markers_presets 34/34, t_dup 24/24, t_shelf_a 38/38, t_keys_extras 40/40, t_recipes 4/4, r_undo 31/31, r_precomp 27/27, r_markers 24/24, r_dup 13/13, r_shelf 23/23.

## Not possible in 17.5 and what the command does instead
- **Installed fonts cannot be listed** (no `app.fonts` before AE 24). `text.replaceFont` sets the font and reads it back: a missing font is silently replaced by AE (seen: `NoSuchFont-Xyz` → `TimesNewRomanPSMT`), so the command raises "Font 'X' is not available to After Effects (it substituted 'Y')" and rolls everything back. `substituted` is therefore always false on success.
- **Shapes from masks**: no menu command; `shape.fromMask` copies the paths by script (feather, expansion, mode, inversion not carried; animated mask paths copied at the playhead).
- **expr.bake / shape.fromText** use AE menu commands that act on the active timeline; when the panel holds focus and AE reports no active comp they refuse with "Click the comp's timeline once".
- **Text split positions** are measured by script and approximate (kerning across a cut, per-character styles).
- **Gradient Ramp** has two colours: extra stops are dropped (noted in the result).
- **Rendering a smaller preview frame** would need a resolution-factor change, which AE records as undo steps; `context.frame` renders at full comp size instead.

## Behaviour that differs from the spec (with the reason)
1. `context.frame` ignores `maxWidth` for rendering (returns `displayWidth` for the panel to scale). Changing `resolutionFactor` and restoring it put two invisible steps on the undo stack (verified: the next Ctrl+Z no longer undid the editor's step).
2. `anim.apply` `at:"out"` puts the end key on the last visible frame (out point − 1 frame), so the "gone" state is actually rendered.
3. `anim.apply` strength: opacity is not scaled and scale is floored at 0, to match the data agent's preview engine (`k-presets-engine.md`, host contract note 2). The spec does not define strength per property.
4. `text.animate` scales position and blur by fontSize/100 because the shipped presets are authored for 100 px type (data agent note); tracking (1/1000 em) is not scaled. Ease High/Low are only written for non-Square shapes and Smoothness only for Square: AE hides the other fields and refuses to set them.
5. `time.sequence`: `offsetFrames:0` means end to end with `overlapFrames`; any positive offset staggers in-points (the spec lists both arguments without saying how they combine).
6. `layer.select`, `comp.open`, `comp.saveFrame`, `context.frame`, `project.saveIncrement`, `project.reveal`, `system.purge` are not undo steps (selection, viewer, files and purge are outside AE's undo history).
7. `context.frame` lives in `aew_comps.jsx` (it shares the PNG writer with `comp.saveFrame`), not in `aew_project.jsx`.
8. `expr.apply` also accepts the library entry itself (`entry`), so the panel can apply an entry it already holds.
9. `system.purge` clears the undo history in 17.5 (verified), stated in its result.
10. `look.glass` tints with a Fill effect at `tintAmount` % and does not add a Brightness effect.

## 17.5 quirks found while building this (add to DECISIONS)
- `copyToComp` of a **parented layer fails inside an undo group** ("Can't copy a layer with a parent or with a linked expression, while an Undo Group is open"); it also inserts the copy **directly above the selected layer** of the target comp. `layer.unprecompose` unlinks inside the precomp with `setParentWithJump(null)`, copies, and links back.
- Setting `inPoint` on a duplicated layer can **slide its out point** (duration kept): always set `outPoint` after `inPoint`.
- Removing every Time Remap key **switches remapping off and hides the property**; add the new key first, then remove the others.
- Reversed layers (negative stretch) report `inPoint > outPoint` and a ~1/3000 s offset.
- `saveFrameToPng` returns before the file is written: wait until the file size is stable.
- Selecting a property selects all its keys; select keys with `setSelectedAtKey` only.
- Undoing a precompose or an item removal re-creates the objects: earlier layer/item references become invalid.
- Adding a property to a shape group invalidates references to its other children.
- `JSON.stringify` in ExtendScript rounds to ~15 significant digits: compare returned floats with a tolerance.
- Text animator property groups list every animator property (≈95), not just the ones added.
