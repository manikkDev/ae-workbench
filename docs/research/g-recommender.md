# G. Offline recommender ("Suggest for this shot")

Backs the registry command `suggest` (`where: "panel"`). Offline, retrieval plus explicit rules, no embeddings, no
dependencies, ES5 syntax in UMD wrappers (loads as `AEWRecommend` / `AEWFeedback` in CEP, `require()` in Node 12/22).
Nothing here was run inside After Effects.

## Pre-registered pass thresholds (written before the first eval run)

Fixed before any tuning run and before the held-out half was ever run. Tuning used only the tuning half.

| Metric (held-out half unless stated) | Pass if |
|---|---|
| Compatibility violations (unavailable effect, wrong layer type, wrong selection count, or >3 suggestions presented as applicable), all 48 contexts + 2000 fuzz contexts | exactly 0 |
| Top-3 hit rate: at least one acceptable recipe among the suggestions, over contexts that expect suggestions | >= 0.75 |
| Precision of what is shown: acceptable / shown, averaged over contexts that showed something | >= 0.50 |
| False abstain: abstained where a suggestion was expected | <= 15% of those contexts |
| Correct abstain on contexts whose right answer is "nothing" | >= 90% |
| A missing third-party effect appears in `unavailable` (never in suggestions) | 100% |

**The relevance labels are provisional judgments by the model that wrote the recipes, not the editor's.** They are
editorial guesses about what is acceptable in each situation. Replace them with the editor's own accept/dismiss data
before trusting the relevance numbers. The compatibility numbers do not depend on the labels.

## Results (real runs, Node v22.22.2)

| Metric | Tuning half (24 contexts) | **Held-out half (24 contexts)** | Threshold | Held-out |
|---|---|---|---|---|
| Top-3 hit rate | 19/19 = 1.000 | **20/21 = 0.952** | >= 0.75 | pass |
| Precision of what is shown | 0.772 (mean 2.63 shown) | **0.825** (mean 2.75 shown) | >= 0.50 | pass |
| False abstain | 0/19 | **1/21 (4.8%)** | <= 15% | pass |
| Correct abstain | 5/5 | **3/3** | >= 90% | pass |
| Missing 3rd-party effect listed in `unavailable` | 1/1 | **2/2** | 100% | pass |
| Compatibility violations | 0 | **0** (+ 0 in 2000 fuzz contexts) | 0 | pass |

Process: the first tuning run scored 17/19 hit and 0.719 precision. Four rule changes were then made by looking only
at tuning-half failures (listed under "Ranking rules" as tuning changes), plus three recipe-data edits (`cleanup`
removed from `qd-film-grain` and `qd-gentle-contrast`, new tag `matte-edges` on `cl-key-edge-choke`). The rules and
data were frozen and the held-out half was run once. Labels and the split were not changed after the first run.

Reproduce: `node panel/js/recommend/test/eval.js` (tuning), `... eval.js heldout`, `... eval.js all`. Exit code 1 on
any compatibility violation. The script also runs a recipe-data check and a `feedback.js` self-check.

### Held-out miss (reported, not tuned away)
`caption-vo-2`: a full-frame **solid** selected, wide comp, captions on screen, no intent typed. The right answer is
`rd-caption-scrim`, which scores 18 (context +12, layer type +6), below the threshold of 30, so the recommender
abstained. The vertical version of the same case (`vertical-3`, tuning) passes only because the vertical signal adds
+12. Likely fix for a later round: let a recipe that is the *only* fit for a rare layer type (solid) get a bonus, or
lower the threshold for no-intent contexts. Not done, because it was found on the held-out half.

### Abstention behaviour (as observed)
| Situation | Reason returned |
|---|---|
| No comp | "Open a comp in the timeline first." |
| Nothing selected | "Select at least one layer: every recipe acts on the selected layers." |
| Only a camera / only an audio layer / text + camera mixed | "Nothing fits this selection: Does not work on camera layers (needs ...)." (the most common hard-filter reason) |
| Footage, no intent, no signal (`no-signal`) | "No clear fit for this shot. Type what you want (for example: impact, readable captions, smooth, title)." |
| Unrecognised text ("asdf qwerty") | Same as above (no tags matched and no context signal). |

### Rejected-suggestion reasons (held-out run, top counts)
207 "below threshold: does not match what you asked for"; 116 "below threshold: wrong shot length"; 60 "does not work on
footage layers (needs adjustment)"; 51 "below threshold: no clear signal"; 46 "ranked below the top 3"; 45 "select at
least one layer"; 42 "does not work on adjustment layers (needs footage, precomp)"; 33 "below threshold: wrong frame
shape"; plus near-duplicate rejections (same family or >= 50% shared effects). Every recipe that is not suggested is
listed in `rejected` or `unavailable` with a reason, so the panel can show "why not X".

## Files

| File | What |
|---|---|
| `panel/data/recipes.json` | 45 original recipes (40 built-in-only + 5 that need a third-party effect). |
| `panel/data/matchnames-to-verify.json` | Every matchName and parameter name used, its evidence, and what still needs a live check. |
| `panel/js/recommend/recommend.js` | `recommend(context, recipes, options)`, `intentTags`, `contextTags`, `requiredEffects`, `hardCheck`. |
| `panel/js/recommend/feedback.js` | Opt-in feedback store: `create`, `load`, `setEnabled`, `record`, `clear`, `history`. |
| `panel/js/recommend/test/eval.js` | 48 labelled contexts (24 tuning / 24 held-out), fuzz, data and feedback checks. |

## Recipes

All recipes are original, written for this project (`provenance: "original, written for this project"`); no third-party
preset was copied. Steps use only `effect.add` and `layer.setProps`, so the panel runs a suggestion as
`AEW.dispatch("recipe.run", {steps})`: one undo group, every `effect.add` is checked with `hasEffect` before the first
mutation, and a later failure rolls the whole recipe back (`aew_presets.jsx`). `preset.applyFfx` is accepted by the
recommender's command allowlist but no recipe uses it: no `.ffx` ships with the project.

Limits that follow from the step commands (no keyframe or expression command exists):
- Recipes are static looks. Impact and transition recipes are meant for a **short adjustment layer (or clip) trimmed to
  the hit or straddling the cut**; their `fits.shotLength` encodes that (0-0.6 s hits, 0.05-1 s cuts). "Title entrance"
  recipes enhance a title that is already animated (echo, motion blur, glow); they do not animate it.
- Only Wave Warp, Noise, Posterize Time, Echo and the Universe Camera Shake change over time without keyframes.
- `layer.setProps` is used only for `opacity`, `blendingMode` and `motionBlur`. `scale`/`position` are avoided because
  a 2-value array fails on 3D layers and the values depend on the source size.
- Drop Shadow `Opacity` is not set (its internal range may be 0-255 rather than 0-100; unverified).
- `requires.layerTypes` uses the types from `AEW.layerType` (`aew_core.jsx`). Camera, light, null and audio layers are
  never allowed, because `effect.add` acts on every selected layer and cannot add these effects to them.

Schema per recipe: `id, name, family, intents[], steps[], requires{effects[], layerTypes[], minSelection, maxSelection},
fits{aspect: wide|vertical|any, shotLength:[min,max] s, nearBeat: true|false|"any", captionArea: avoid|any, layerTypes[]
(preferred)}, visibleChanges[], renderCost{level: low|medium|high, reason}, avoidWhen[], thirdParty, provenance`.
`requires.effects` is checked against the steps by the eval (they must agree), and the recommender takes the union of
both anyway, so a data mistake cannot hide a required effect. Effect parameters are addressed by English display name
(`fx.property(name)`), so a non-English AE UI would need matchName-addressed props.

| id | intents | effects | layer types | cost |
|---|---|---|---|---|
| hit-exposure-flash | impact-hit, punchy-reveal, transition | Exposure | adjustment/footage/precomp | low |
| hit-invert-frame | impact-hit, stylize | Invert + Brightness & Contrast | adjustment/footage/precomp | low |
| hit-zoom-punch | impact-hit, punchy-reveal, transition | Radial Blur | adjustment/footage/precomp | medium |
| hit-distort-jolt | impact-hit, stylize | Turbulent Displace | adjustment/footage/precomp | medium |
| hit-stop-hold | impact-hit, emphasis | Posterize Time | adjustment/footage/precomp | low |
| hit-glow-burst | impact-hit, punchy-reveal | Glow | adjustment/footage/precomp | medium |
| tr-whip-blur-bridge | transition, smooth-move | Motion Tile + Directional Blur | adjustment | medium |
| tr-skew-smear | transition, impact-hit | Motion Tile + Transform + Directional Blur | adjustment | medium |
| tr-zoom-blur-bridge | transition, punchy-reveal | Motion Tile + Radial Blur | adjustment | high |
| tr-flash-blur-cut | transition, punchy-reveal | Exposure + Gaussian Blur | adjustment | low |
| tr-pixel-bridge | transition, stylize | Mosaic (wide only) | adjustment | low |
| tr-wave-smear | transition, stylize | Wave Warp | adjustment | low |
| sm-force-motion-blur | smooth-move, title-entrance, cleanup | CC Force Motion Blur | precomp/text/shape | high |
| sm-motion-blur-switch | smooth-move, title-entrance | layer.setProps motionBlur | footage/precomp/solid/shape/text | medium |
| sm-pixel-motion-blur | smooth-move, cleanup | Pixel Motion Blur | footage | high |
| sm-anime-twos | stylize, title-entrance | Posterize Time | any effect-capable | low |
| sm-timewarp-slowmo | smooth-move, emphasis | Timewarp | footage (one layer) | high |
| sm-echo-trail | title-entrance, smooth-move, stylize | Echo | precomp/text/shape/footage | medium |
| ti-glow-title | title-entrance, emphasis, punchy-reveal | Glow | text/shape/precomp | low |
| ti-drop-lift | readable-explainer, title-entrance, emphasis | Drop Shadow | text/shape/precomp | low |
| ti-sticker-shadow | title-entrance, emphasis, stylize | Drop Shadow | text/shape | low |
| ti-light-rays-glint | title-entrance, punchy-reveal, emphasis | CC Light Rays | text/shape/precomp | medium |
| rd-caption-scrim | readable-explainer, vertical-reframe | Gradient Ramp + setProps (Multiply, 55%) | solid (one layer) | low |
| rd-bg-soften | readable-explainer, emphasis | Gaussian Blur + Brightness & Contrast | footage/precomp | low |
| rd-bg-desat | readable-explainer, emphasis, quiet-dialogue | Hue/Saturation + Brightness & Contrast | adjustment/footage/precomp | low |
| rd-text-halo | readable-explainer | Drop Shadow | text | low |
| rd-game-ui-sharpen | readable-explainer, cleanup | Unsharp Mask | adjustment/footage/precomp | low |
| vr-mirror-blur-backdrop | vertical-reframe | Motion Tile + Gaussian Blur + Brightness & Contrast | footage/precomp (one) | medium |
| vr-fast-backdrop | vertical-reframe | Motion Tile + Fast Box Blur | footage/precomp (one) | low |
| vr-punchin-sharpen | vertical-reframe, cleanup | Unsharp Mask | footage/precomp | low |
| qd-warm-skin | quiet-dialogue | Photo Filter | adjustment/footage/precomp | low |
| qd-soft-halation | quiet-dialogue, stylize | Glow | adjustment/footage/precomp | medium |
| qd-film-grain | quiet-dialogue, long-hold | Noise | adjustment/footage/precomp | low |
| qd-gentle-contrast | quiet-dialogue | Brightness & Contrast + Vibrance | adjustment/footage/precomp | low |
| qd-muted-tritone | quiet-dialogue, stylize | Tritone | adjustment/footage/precomp | low |
| lh-heat-breath | long-hold, stylize | Wave Warp | adjustment/footage/precomp | low |
| lh-bulge-focus | emphasis, long-hold, stylize | Bulge | footage/precomp | low |
| cl-key-edge-choke | cleanup, matte-edges | Simple Choker | footage/precomp | low |
| cl-soft-capture-sharpen | cleanup | Sharpen | adjustment/footage/precomp | low |
| em-hero-pop | punchy-reveal, emphasis | Vibrance + Brightness & Contrast | adjustment/footage/precomp | low |
| tp-twixtor-slowmo (3rd) | smooth-move, emphasis | Twixtor Pro (`Twixtor 45`) | footage (one) | high |
| tp-deepglow-bloom (3rd) | punchy-reveal, title-entrance, impact-hit | Deep Glow 2 (`PEDG2`) | any effect-capable | high |
| tp-rsmb-smooth (3rd) | smooth-move, cleanup | RSMB (`Smart Motion Blur 3.x`) | footage/precomp | medium |
| tp-uni-chromatic-hit (3rd) | impact-hit, stylize | uni.Chromatic Aberration | adjustment/footage/precomp | medium |
| tp-uni-camera-shake (3rd) | impact-hit | uni.Camera Shake | adjustment/footage/precomp | medium |

Sapphire is not installed on this machine and no Sapphire matchName could be verified, so no Sapphire recipe was written.

## MatchName verification

Two independent sources were used for every built-in effect, and a binary source for every third-party one:
1. **docsforadobe first-party table**: `docs/matchnames/effects/firstparty.md` of
   `github.com/docsforadobe/after-effects-scripting-guide` (last commit to the file 2024-10-03), fetched raw.
2. **The installed AE 2020 binaries** in `C:\Program Files\Adobe\Adobe After Effects 2020\Support Files`: a read-only
   byte scan for the exact matchName string (ASCII or UTF-16) in `.aex`/`.dll` files. Every built-in matchName below is
   in `aelib.dll` and, except where only core DLLs hold it, in the effect's own plug-in.
3. **Third-party**: the PiPL `ANMe` (AE_Effect_Match_Name) property read from the installed `.aex` files (the same
   method as `d-keyframes-cadence-retime.md`). Nothing was executed.

| matchName | display name | evidence |
|---|---|---|
| ADBE Gaussian Blur 2 | Gaussian Blur | docs + aelib.dll, FLT.dll, Gaussian_Blur_MC.aex |
| ADBE Motion Blur | Directional Blur | docs + aelib.dll, DirectionalBlur.aex |
| ADBE Glo2 | Glow | docs + aelib.dll, Glow.aex |
| ADBE Drop Shadow | Drop Shadow | docs + aelib.dll, Drop_Shadow.aex |
| ADBE Tile | Motion Tile | docs + aelib.dll, Tile.aex |
| ADBE Geometry2 | Transform | docs + aelib.dll, FLT.dll |
| **ADBE Box Blur2** | Fast Box Blur | docs + aelib.dll, Box_Blur.aex. **The brief's "ADBE Fast Box Blur" is wrong**: that string is in no AE 2020 binary and not in the docs. |
| ADBE Exposure2 | Exposure | docs + aelib.dll, Exposure.aex |
| ADBE Sharpen | Sharpen | docs + aelib.dll, Sharpen.aex |
| ADBE Turbulent Displace | Turbulent Displace | docs + aelib.dll, TurbulentDisplace.aex |
| ADBE Posterize Time | Posterize Time | docs + aelib.dll, Posterize_Time.aex |
| **CC Force Motion Blur** | CC Force Motion Blur | docs (Time section) + aelib.dll, `CycoreFXHD\ForceMB.aex` |
| ADBE Radial Blur | Radial Blur | docs + aelib.dll, Radial_Blur.aex |
| ADBE Brightness & Contrast 2 | Brightness & Contrast | docs + aelib.dll, FLT.dll |
| ADBE HUE SATURATION | Hue/Saturation | docs + aelib.dll, Hue_Sat.aex |
| ADBE Noise | Noise | docs + aelib.dll, Noise.aex |
| ADBE Echo | Echo | docs + aelib.dll, Echo.aex |
| ADBE Wave Warp | Wave Warp | docs + aelib.dll, Wave_Warp.aex |
| ADBE Mosaic | Mosaic | docs + aelib.dll, Mosaic.aex |
| ADBE Unsharp Mask2 | Unsharp Mask | docs + aelib.dll, Unsharp_Mask.aex |
| ADBE Vibrance | Vibrance | docs + aelib.dll, PSL_Adjustments.aex |
| ADBE Invert | Invert | docs + aelib.dll, Invert.aex |
| CC Light Rays | CC Light Rays | docs + aelib.dll, CycoreFXHD\LightRays.aex |
| ADBE PhotoFilterPS | Photo Filter | docs + aelib.dll, PSL_Adjustments.aex |
| ADBE Tritone | Tritone | docs + aelib.dll, Tritone.aex |
| ADBE Ramp | Gradient Ramp | docs + aelib.dll, Ramp.aex |
| ADBE Bulge | Bulge | docs + aelib.dll, Bulge.aex |
| ADBE Simple Choker | Simple Choker | docs + aelib.dll, Simple_Choker.aex |
| ADBE OFMotionBlur | Pixel Motion Blur | docs + aelib.dll, FLT.dll |
| ADBE Timewarp | Timewarp | docs + aelib.dll, FLT.dll |
| Twixtor 45 | Twixtor Pro | PiPL of `Common\Plug-ins\7.0\MediaCore\Twixtor7AE\TwixtorPro_64.aex` |
| PEDG2 | Deep Glow 2 | PiPL of `AE 2020\Support Files\Plug-ins\Deep Glow 2\DeepGlow2.aex` |
| Smart Motion Blur 3.x | RSMB | PiPL of `Common\...\RSMB6AE\RSMB_64.aex` |
| Universe_Distort_Chromatic_Aberration | uni.Chromatic Aberration | PiPL of `Common\...\Red Giant Universe\Universe_Distort_Chromatic_Aberration_AE_Fx.aex` |
| Universe_Distort_Camera_Shake_Pro | uni.Camera Shake | PiPL of `Common\...\Red Giant Universe\Universe_Distort_Camera_Shake_Pro_AE_Fx.aex` |

**Still needs live verification in AE 17.5** (all listed in `panel/data/matchnames-to-verify.json`):
- Every matchName: confirm with `effects.available` (string presence in a binary is strong but not proof that
  `addProperty` succeeds in 17.5). The five third-party ones are the priority: licence state, watermark and a possible
  first-use modal (Twixtor, Universe) are untested.
- Parameter display names: every one was found as a string in a related binary, but these are weak (generic word, or
  only found in a shared DLL): Exposure `Exposure`; Transform `Skew`; Drop Shadow `Direction`, `Distance`, `Softness`;
  Brightness & Contrast `Brightness`, `Contrast`; Radial Blur `Type`; Turbulent Displace `Size`; Timewarp `Speed`;
  Unsharp Mask `Threshold`; Directional Blur `Direction`. Twixtor `Speed %` is from its UI string table.
- Popup indices assumed: Radial Blur `Type` 2 = Zoom; Echo `Echo Operator` 2 = Maximum.
- A wrong parameter name fails safely: `effect.add` throws "Effect has no parameter", and `recipe.run` rolls back.

Live probe (paste into the ExtendScript console with a comp open and one solid selected; prints names, adds nothing permanent):
```
var L = app.project.activeItem.selectedLayers[0], P = L.property("ADBE Effect Parade"), out = [], m, i, fx;
var names = ["ADBE Exposure2","ADBE Geometry2","ADBE Drop Shadow","ADBE Brightness & Contrast 2","ADBE Radial Blur","ADBE Echo"];
app.beginUndoGroup("probe");
for (m = 0; m < names.length; m++) { fx = P.addProperty(names[m]); var p = [];
  for (i = 1; i <= fx.numProperties; i++) p.push(fx.property(i).name); out.push(names[m] + ": " + p.join(" | ")); }
app.endUndoGroup(); app.executeCommand(16); $.writeln(out.join("\n"));
```

## Ranking rules (recommend.js)

**Hard filters first** (any failure removes the recipe from consideration; it is listed with a reason):
1. Every step uses an allowed command (`effect.add`, `layer.setProps`, `preset.applyFfx`).
2. A comp is open; at least `max(1, minSelection)` layers are selected and no more than `maxSelection`.
3. Every selected layer's type is in `requires.layerTypes` and no selected layer is locked.
4. Every required effect (union of `requires.effects` and the matchNames in the steps) has
   `availableEffects[matchName] === true`. **Unknown counts as unavailable**: the panel must fill `availableEffects`
   from `effects.available`. A recipe failing this rule goes to `unavailable` ("Needs Deep Glow 2 (PEDG2), which is not
   installed or not detected") and can never be a suggestion.

**Scores** (each rule that fires adds a plain-words line to `why`, and its points to `score.parts`):
| Rule | Points |
|---|---|
| R1 typed intent | +40 first matching tag, +10 per extra match (max +20), **+10 if the recipe's primary (first) intent was asked for** (tuning change); -20 if no tag matches |
| R1b effect named | **+15 when the typed text names an effect the recipe uses**, e.g. "glow" (tuning change) |
| R2 context signals | captions -> readable-explainer, playhead within 80 ms of a beat -> impact-hit, vertical comp -> vertical-reframe, shot >= 6 s and not on a beat -> long-hold, an audio-carrying layer with shot >= 3 s not on a beat -> quiet-dialogue. +12 per matching tag (max +24) with no typed intent; **+4 (max +8) when an intent was typed** (tuning change) |
| R3 aspect | **+12** (tuning change, was +8) when made for this frame shape; -30 when made for the other |
| R4 shot length | +8 inside `fits.shotLength`; -25 outside (skipped when shotLength is null) |
| R5 beat | `nearBeat: true`: +15 on a beat, -15 off it. `nearBeat: false`: +5 off a beat, -10 on it |
| R6 captions | -30 when captions are on screen and the recipe has `captionArea: "avoid"` |
| R7 preferred layer type | +6 when every selected layer is a preferred type |
| R8 low power | -30 for high render cost, -8 for medium |
| R9 history (opt-in) | `round(10 * (accept + 0.5*tune - dismiss) / (accept + tune + dismiss + 2))`, within +/-10 |

Threshold: a recipe needs **30** points to be shown. Sort: score, then lower render cost, then id.
**Diversity**: picking greedily, a candidate is skipped as a near-duplicate if it has the same `family` as one already
picked, or its effect set overlaps one already picked by Jaccard >= 0.5. At most three are returned.
**Abstain**: when nothing passes, `suggestions` is empty and `abstain` gives the reason (see the table above).
**Free text to tags**: a keyword table (`KEYWORDS` in recommend.js) matched on word boundaries; an exact tag name also
works. 13 tags: the 10 from the brief plus `stylize`, `long-hold`, `matte-edges`.

Context fields the panel must supply: `shotLength` = duration in seconds of the selected layer (or the shot under the
playhead), `nearBeatMs` = distance from the playhead to the nearest beat marker (null if none), `captionArea` = whether
captions/subtitles are on screen at the playhead, `layers` from `selection.inspect`.

## Feedback store (feedback.js)

Opt-in: `create(false)` starts disabled, and `record()` does nothing until `setEnabled(store, true)`. The panel
persists the plain object (for example inside `settings.json` in `%USERPROFILE%\Documents\AEWorkbench\`).

**Exactly what is stored**: `{ version: 1, enabled: <bool>, recipes: { "<recipe id>": { accept, tune, dismiss } } }`,
integers only (capped at 9999, at most 500 recipe ids). accept = applied as is; tune = applied then changed; dismiss =
closed without applying. No timestamps, comp or layer names, file paths, typed intents, footage details or values.
`clear(store)` deletes all counts (keeps the enabled choice). `load(raw)` rebuilds a store from disk and drops anything
malformed. `history(store)` feeds `context.history` and returns `{}` while disabled. History only re-ranks: it cannot
override a hard filter (checked in the eval).

## Evaluation set

48 contexts in `test/eval.js`, split by a `split` field fixed before the first run: 24 tuning, 24 held-out, each half
covering every category. Categories: caption-heavy voice-over explainer (6), gameplay impact on a music hit (6), quiet
dialogue (4), low-powered machine missing a third-party effect (4), vertical short (4), anime hold shot (4), long static
shot (2), nothing selected / no comp / nothing applicable (8, right answer is abstain), transitions (3), smooth motion
(2), titles (2), cleanup and emphasis (3). Labels are lists of acceptable recipe ids (provisional, see above).
The compatibility oracle in the eval is written separately from the recommender's own filter, and a 2000-context fuzz
with random layers, availability and intents also had 0 violations.

## Open items for the lead
- Run the live probe and `effects.available` for every matchName in `matchnames-to-verify.json`.
- The panel must pass `effects.available` results as `availableEffects` (unknown = unavailable by design).
- Replace the provisional labels with the editor's accept/dismiss data once feedback is enabled.
- `caption-vo-2` (solid + captions, no intent) abstains; see "Held-out miss".
