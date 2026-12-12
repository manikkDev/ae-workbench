# K. Preset libraries and the live-preview engine (AE Workbench v2)

Owner: data agent. Spec: `docs/SPEC-V2.md` sections 3, 4, 6, 7. Nothing here was run inside After Effects.
Tests: `node panel/js/test/anim.test.js` (35 tests, all pass; it also spawns `node panel/js/recommend/test/eval.js all`, which passes).

## Files and counts

| File | Content |
|---|---|
| `panel/js/anim-engine.js` | UMD, global `AEWAnim`. Pure functions, no DOM. ES5 syntax plus `Array.from` / `Math.imul` (Chromium 74 and Node 12 have both). |
| `panel/data/anim-presets.json` | 64 presets: 23 in, 16 out, 15 emphasis, 10 loop (loops carry an AE expression plus `previewTracks`). |
| `panel/data/text-presets.json` | 23 presets: 14 in, 6 out, 3 loop. |
| `panel/data/expressions.json` | 20 expressions, each with params and a `preview`. |
| `panel/data/gradients.json` | 26 gradients: 18 linear, 8 radial; 18 two-stop, 8 three-stop. |
| `panel/data/palettes.json` | 15 five-colour palettes (gaming, anime, explainer). |
| `panel/data/recipes.json` | `preview` added to all 45 recipes; new array `looks` with 31 effect looks in the same recipe format. |
| `panel/data/matchnames-to-verify-v2.json` | 8 entries: 6 new effects and 2 new parameters on known effects, used only by `looks`. |
| `panel/js/test/anim.test.js` | Node assert tests (below). |

All presets, looks, gradients and palettes are original, written for this project.

**Why the new looks are in `looks`, not `recipes`:** `eval.js` `dataCheck()` asserts `recipes.length` is 30..50, so appending 31 to `recipes` (76) fails it, and new recipes would also shift the eval's relevance numbers. Every look has every recipe field (intents, requires, fits, renderCost, avoidWhen, provenance) and passes the same checks in `anim.test.js`. To make them recommendable: raise the cap in `eval.js` and concatenate (`recipes.concat(looks)`). `features.js` `loadLib()` reads only `starters.recipes`, so the FX section must read `looks` too.

## API (`AEWAnim`)

```
bezier(x1, y1, x2, y2) -> f(t) = y            // or bezier([x1,y1,x2,y2]). Newton (8 steps) then bisection; error < 1e-9 in x.
                                              // f.bx(s), f.by(s), f.solve(x) are exposed for drawing.
sampleCurve(curve, n = 32) -> [{x, y}] (n+1)  // points along the curve for the editor; x is monotone for valid curves
subCurve(curve, a, b) -> curve                // the part between x = a and b, renormalised (still a cubic-bezier)
fitCurve(p1, p2) -> curve                     // [1/3, Y1, 2/3, Y2] through progress p1, p2 at 1/3 and 2/3
easeToAe(curve, dv, dt) -> {out: {influence, speed}, in: {influence, speed}}
aeToEase(out, inn, dv, dt) -> [x1, y1, x2, y2]
validatePreset(p) -> [problem strings]        // [] when valid
validateTextPreset(p) -> [problem strings]
valueAt(track, t) / stateAt(tracks, t, strength) -> value / {tx, ty, r, sx, sy, o, blur}
toCss(preset, opts) -> {name, keyframesCss, animationCss, durationMs, cycleMs, exact}
toHost(preset, opts) -> {preset, at, durationFrames, strength[, overwrite]}
textToCss(preset, text, opts) -> {html, css, units, durationMs, cycleMs}
exprPreviewCss(entry, paramValues, opts) -> same shape as toCss, plus kind
selectorAmount(selector, unitIndex, unitCount, start, end, offset) -> 0..1   // the Range Selector model
constants: {BLUR_REF_PX: 1000, TEXT_REF_FONT_PX: 100, LINEAR}
```

- `easeToAe` implements the spec exactly: out influence = x1·100, speed = (y1/x1)·(dv/dt); in influence = (1−x2)·100, speed = ((1−y2)/(1−x2))·(dv/dt). `dv` may be an array (per-dimension speeds for non-spatial multi-dimensional properties); for spatial properties pass the path length. Influence is clamped to 0.1..100 and the speed uses the clamped influence, so the control point's value offset (y1·dv) is kept. `aeToEase` is the exact inverse (round trip < 1e-9 on 2000 random curves with x in 0.01..0.99); with `dv = 0` it returns `[x1, 0, x2, 1]` because y cannot be recovered.
- `toCss` options: `fps` (30), `durationFrames` (override), `strength` (1, clamped 0.1..3), `sizePx` (120, width of the preview element; scales blur), `loop` (false), `preMs` / `holdMs` (loop of in/out/emphasis: rest before the move, default 150 ms for in and 350 ms otherwise, and rest after it, default 700 ms), `name` (CSS identifier prefix, default `aew-<id>`). Loop presets with `loop: true` repeat continuously; in/out/emphasis presets play, hold and repeat. It throws on an invalid preset.
- `toHost` options: `at` (default `"out"` for out presets, else `"in"`), `durationFrames`, `strength`, `overwrite` (passed only if boolean). It validates the preset (throws), deep-copies it, removes `previewTracks`, and fills `{{frames}}` and `{{strength}}` in a loop's `expression` string, so the host applies that code as is (`aew_anim.jsx` sets it verbatim). Always send loop presets through `toHost`: a raw preset still contains the placeholders.
- `textToCss` options: `fps`, `fontPx` (28, preview type size; preset px are for 100 px type), `durationFrames`, `loop` (in/out: play, hold, repeat), `preMs` (250), `holdMs` (800), `name` (default `aewt-<id>`). Spaces count as units for `chars`, like AE's "Characters". Line breaks become `<br>`.
- `exprPreviewCss` options: `sizePx` (24, the preview box), `pxScale` (0.12 preview px per AE px: the box stands for a ~200 px layer), `name`. Parameters missing from `paramValues` take their defaults.

### Injecting and removing the CSS (panel side)

```js
var r = AEWAnim.toCss(preset, { loop: true, sizePx: stage.clientWidth });
var style = document.createElement("style"); style.textContent = r.keyframesCss; document.head.appendChild(style);
el.style.animation = r.animationCss;                         // el: the image or sample box inside the 16:9 stage
// stop: el.style.animation = ""; style.remove();
```
- Give the animated element `transform-origin: 50% 50%` (AE anchor at the layer centre) and `will-change: transform, opacity`. Translate percentages are relative to the element's own box, so the element must represent the layer, not the whole stage.
- Text: put `r.css` in a `<style>` and `r.html` into the stage (it is escaped). Remove both on stop.
- To restart a one-shot preview, set `animation = "none"`, read `el.offsetWidth`, then set it back.
- Effect looks: `filter` on the stage image, `blend` as a `background` on an overlay div above it, `transform` (extra, optional) on the image, `animated: true` → wrap `css` as `@keyframes <name>{<css>}` and run it about 600 ms infinite. Extra optional fields: `fps` (step the preview with `steps()` at that rate), `pixelate` (horizontal block count: draw to a small canvas with `image-rendering: pixelated`), `grain` (overlay a noise texture at that opacity), `note` (what the preview cannot show; show it as the tooltip next to "approximate").

### Performance (100+ tiles)

- Generate CSS lazily: call `toCss`/`textToCss` the first time a tile is hovered or focused, cache the result per preset id and option set (strings are 1-6 KB; text previews with per-unit rules more).
- Animate only hovered/focused tiles plus at most a handful that are visible (`IntersectionObserver` exists in Chromium 74). Remove the `<style>` and the animation when a tile leaves the viewport or loses hover; idle tiles show their end state (in) or start state (out), which is the first or last keyframe and needs no animation.
- Transform, opacity and filter blur only; no layout properties, except text `tracking` (letter-spacing), which relayouts. Keep text samples short (about 24 characters).
- `prefers-reduced-motion`: play only on explicit hover/click, never auto-play.

## Data formats as implemented (additions to SPEC-V2 are marked NEW)

**Animation presets** (section 3): `{id, name, group, tags, durationFrames, hint, tracks}`. Track props: `position` ([dx,dy] fractions of the layer's own size), `x`, `y` (fractions), `scale` (multiplier, or NEW `[sx, sy]` per axis, used by flip, stretch, jello and grow presets), `rotation` (degrees, relative), `opacity` (multiplier), `blur` (px). Rules enforced by `validatePreset`: `t` in 0..1 and strictly increasing, at least 2 keys, `ease.length === keys.length − 1`, curve x in 0..1, **x1 ≥ 0.001 and x2 ≤ 0.999** (AE influence ≥ 0.1 %), **x1 ≤ x2** (otherwise out+in influence > 100 % and AE rescales the curve), **position/x/y curves keep y in 0..1** (AE speed along a path cannot go negative, so spatial overshoot is written as an extra key past the mark, e.g. `slide-overshoot`, `pop-up`), no duplicate props, no `position` together with `x`/`y`.
NEW loop format, matching what `aew_anim.jsx` reads: `"prop": "position"|"scale"|"rotation"|"opacity"`, `"expression": "…{{frames}}…{{strength}}…"` (a string) plus `"previewTracks"` (same shape as tracks) and no `tracks`. Period = `{{frames}}` comp frames, phase from the layer in point.

**Text presets** (section 6) as specified, plus NEW optional static `selector.start`, `selector.end`, `selector.offset` (percent) for the values that are not animated. Cascade presets use Ramp Up (Ramp Down for outs) with a band (`start 0`, `end` 25-60) and animate `offset` from −band to 100, so every unit starts fully selected and ends free; `easeLow: 100` gives each unit its own eased move. Typewriter, fade-by-word, random fade, tracking-in and backspace animate `start` with Square. Loop presets animate `offset` with a linear ease and need `loopOut("cycle")` on that selector property (host). The host's `text.animate` must read `start`/`end`/`offset`/`values` or cascades will not match.

**Expressions** (section 4): `{id, name, appliesTo, params:[{id,label,default,min,max,step}], code, preview, hint}`. Every `{{param}}` in code has a param and vice versa. Code uses `var` only, `add/sub/mul` for vector maths, `value.slice(0)` for per-axis edits, and ends in an expression line (needed by the JavaScript engine). Preview kinds: `wiggle`, `steps`, `sine`, `spin`, `bounce`, `overshoot`, `loop` (explicit tracks). String fields in `preview` name a param; numbers are fixed.

**Gradients:** `{id, name, type, angle, stops:[{pos, hex, rgb}], tags}`; rgb 0..1. **Palettes:** `{id, name, tags, colors:[{hex, rgb}] × 5}`.

## Host contract (checked against `panel/jsx/aew_anim.jsx` and `aew_text.jsx` as written on 2026-12-12)

1. Position fractions are of the layer's displayed size (source rect × scale at the start time): `aew_anim.jsx` does this; the preview treats the element box as the displayed layer.
2. Strength: the engine copies `aew_anim.jsx`. Position, x, y, rotation and blur are multiplied; scale and opacity multipliers become `1 + (v − 1)·strength` (scale can go negative, i.e. flipped, at strength > 1 on presets that start at 0, in AE and in the preview alike; opacity is clamped to 0..100 %). Loop expressions get the strength baked in by `toHost`.
3. Blur v is raw px on an "AEW Blur" Gaussian Blur. The preview scales by `sizePx / 1000`, so it matches a 1000 px wide layer.
4. Scale `[sx, sy]` and separated-dimension positions are handled by the host.
5. Out presets end on the layer's last visible frame; emphasis presets start and end at identity.
6. **Gap for the lead:** `aew_text.jsx` does not add `loopOut("cycle")` to the animated selector value, so the 3 loop text presets play once in AE while the preview loops. Add it for `group: "loop"` (or hide loop text presets).

## Every approximation between preview and AE

1. **One `@keyframes` rule per CSS property** (transform, opacity, filter), joined in `animationCss`. Chromium 74 has no separate `translate`/`rotate`/`scale` properties, and one keyframe's `animation-timing-function` applies to every property in that keyframe, so one merged rule cannot carry different curves per track.
2. **Exact vs sampled.** A property fed by one track (or by tracks with identical key times and curves) is emitted at the key times with the preset's own cubic-bezier per segment: exact. A transform fed by tracks with different key times (3 of 64 presets: `nod`, `drift`, `orbit`) is sampled at every frame (plus every key time) with linear segments: exact at each frame AE renders, linear in between.
3. **Frame snapping**: the host rounds key times to whole frames (unless two keys would merge); the preview uses exact fractions, a difference of at most half a frame per key.
4. **Overshoot-free spatial curves** are enforced by validation, so the preview's per-axis translate matches AE's speed-along-path for the straight paths every preset uses (`aew_anim.jsx` zeroes the spatial tangents, so paths are straight).
5. **Anchor**: the preview transforms around the element centre; AE uses the layer anchor (centre for text/shape layers created by the panel, top-left area for some footage setups).
6. **Opacity** is a multiplier on 100 % in the preview; on a layer already at 50 % AE ends at 50 %.
7. **Blur**: CSS `blur()` is a Gaussian with radius ≈ sigma; AE Gaussian Blur "Blurriness" is not identical in falloff, and the px scale assumes a 1000 px layer.
8. **Loop expressions** (all 10): float, sway, pulse, fade-breathe and drift are cosines; the preview uses `cubic-bezier(0.37,0,0.63,1)` half-cycles (error under 1 % of amplitude). Bob and orbit use quarter-sine curves (`0.61,1,0.88,1` / `0.12,0,0.39,0`). Spin is exact (linear). Flicker and jitter use a fixed pattern written into the expression, held for equal steps: exact except the 0.001-of-a-cycle ramp between steps.
9. **Text Range Selector model** (to verify live): Square coverage is fractional per unit and Smoothness w maps coverage c to `clamp((c − 0.5)/w + 0.5)` (w = 0: a hard switch at half coverage). Ramp Up = 0 before start, ramp to 1 at end, 1 after end; Ramp Down mirrors; Triangle/Round/Smooth are 0 outside the range; shapes are sampled at the unit centre. Ease High/Low are modelled as a curve on the amount (`cubic-bezier(lo/200, 0, 1 − hi/200, 1)` for positive values) and are not applied to Square. Randomize uses a seeded shuffle, not AE's Random Seed order. Transform origin per unit is `50% 80%` (AE: grouping alignment at the baseline). Blur is the average of X and Y blur. Tracking maps to `letter-spacing` in em/1000. Preset px are for 100 px type (scaled by `fontPx / 100`).
10. **Text timing**: each unit gets its own start and length found from the model (600 samples per duration). When the amount is linear in the animated selector value (Square at Smoothness 100, Ramps without ease), its timing curve is the exact piece of the preset ease (`subCurve`); otherwise a cubic fitted through four points (`fitCurve`). Loop text presets use one sampled per-frame profile with per-unit delays, exact for a linear offset sweep that clears the text at both ends (validated).
11. **Expression previews**: `wiggle` moves between seeded random targets `freq` times per second with sine-like curves (AE's wiggle is fractal noise that rarely reaches ±amp); `steps` holds seeded random values; `bounce` and `overshoot` run the same maths as their expressions after a demo move (300 px fall, 0.3 s, constant speed); `sine` and `spin` are exact; `look-at` shows a sway; `counter` shows a small tick pulse (CSS cannot count); loop/follow/stagger/auto-fade/squash/pulse previews are hand-written tracks of the behaviour.
12. **Effect looks** are CSS filter approximations: radial/directional blurs become uniform blur, warps become skew/jitter animations, glows become a radial overlay plus brightness, Exposure stops are converted to a display-space gain (2^stops^(1/2.2)), sharpening becomes a contrast lift, mosaic/grain/posterize are not CSS filters (`pixelate`/`grain` hints or a `note`). Blur px assume a ~240 px stage (1/8 of 1080p). Every preview stays labelled "approximate".
13. **Gradient Ramp is two-colour**: `gradient.apply` accepts two or more colours, but the 8 three-stop gradients only match the preview if the host builds the middle stop some other way; check what it does with `colors[1]`.

## Needs live verification in AE 17.5

From `panel/data/matchnames-to-verify-v2.json` (strings found in the installed AE 2020 plug-ins, AE not launched):
- New effects: `ADBE Tint` (Map Black To, Map White To, Amount to Tint), `ADBE Threshold2` (Level), `ADBE Posterize` (Level), `ADBE Find Edges` (Invert, Blend With Original), `ADBE Leave Color` (Amount to Decolor, Color To Leave, Tolerance), `CC Vignette` (Amount).
- New parameters on known effects: `ADBE PhotoFilterPS` "Filter" = 3 assumed Cooling Filter (80) (the popup string lists Warming 85, Warming 81, Cooling 80, …), `ADBE HUE SATURATION` "Master Hue".
- Still assumed from v1 and reused by looks: Radial Blur `Type` 1 = Spin / 2 = Zoom; Echo `Echo Operator` 2 = Maximum.
- Colour parameters are written as `[r,g,b,a]` like `rd-caption-scrim`.
- Quickest check: extend `harness/tests/t_recipes.jsx` to iterate `data.looks` as well as `data.recipes`.

Behaviour to confirm against a real render: the Range Selector model (item 8, especially Ramp Up beyond End and Ease High/Low), that loop expressions behave the same in the legacy and JavaScript engines (`mul(value, 0)`, `value.slice(0)`, `sourceRectAtTime(inPoint, false)`), and the bounce/overshoot expressions on 1D properties (`add`/`mul` with numbers).
