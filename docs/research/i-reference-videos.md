# I. Reference videos: Flex GUI Pro and Easy Workflow Pro, feature and UI inventory

Date: 2026-12-12. This report describes behaviour and appearance only. No code, icons or assets were copied.

**Sources**
- **V1**: "The Only After Effects Plugin You Need in 2026 | Flex GUI Pro" (7:12), Media Master Works, https://www.youtube.com/watch?v=CIWe-FzGkno
- **V2**: "I Edited 10X Faster With This ONE Plugin" (Easy Workflow Pro, 10:07), same channel, https://www.youtube.com/watch?v=A3wzet1kKZU
- **EW page**: https://easyworkflow.store/ (linked in V2's description), read 2026-12-12.
- **Flex GUI Pro page**: none found. Two web searches turned up no developer or store page. The only hit was a download-mirror listing ("CaptureFlex - Flex GUI Pro 2.1"), which I did not open or use. Every Flex GUI Pro fact below comes from V1.

**How the videos were read**
- Both videos were sampled every 3 to 5 s from start to end, at 2160p. Wherever the plugin panel was on screen, frames were magnified 2 to 4x (the video element was scaled up, then screenshotted).
- The spoken transcript comes from YouTube's transcript panel. The original audio is Hindi; I translated it. Captions were switched off on the frames so they did not cover the panel.

**Fact labels**
- `[f m:ss]` seen in a frame
- `[c m:ss]` said in the narration
- `[page]` from the product page
- `[inf]` my inference

**Caution: both videos mix real screen recordings with stylized mock-ups of the panel.**
- V1's mock-ups are red frosted glass: 0:15–0:36 and 6:32.
- V2's mock-up is purple glass with fake macOS window controls: 9:40–9:50.
- Facts below come from the real AE screen recordings unless marked "mock-up".

**Versions differ between shots.** Flex GUI Pro appears in at least two builds (see A1.2). The header shows "V5.0.5 AVAILABLE" at 1:24 and "V5.0.6 AVAILABLE" at 5:56. Easy Workflow Pro's title bar reads "Easy Workflow pro by INTRO HD" [f 0:29]. The EW page calls the current version v3.0.0.

---

## Plugin 1: Flex GUI Pro

### A1. Tabs and controls, in screen order

The panel is a CEP panel docked in AE, titled "Flex GUI Pro ≡" [f 5:56]. It has five vertical zones:

```
① a header strip (RAM pill + update banner)
② a "quick create" block: 3x3 grid on the left, three long buttons on the right
③ a 9-icon tab bar
④ the tab body
⑤ a persistent footer toolbar (align/distribute icons)
```

The General tab also has a ⑥ live property inspector below the tab body.

#### A1.1 Header strip and quick-create block (visible on every tab)

| Control | What it does | Source |
|---|---|---|
| RAM pill: "20.4GB" (later "21.4GB", "28.20B") in red, with a red battery-shaped icon | Live readout of AE / system memory in use | [f 1:24, 2:10, 5:56] [inf: polls memory] |
| Update banner: bright red bar reading "V5.0.5 AVAILABLE" / "V5.0.6 AVAILABLE", with a green glow underneath | Shows that a newer version exists; probably opens the download | [f 1:24, 5:56] [inf] |
| Faint text at the far right of the header, e.g. "FLEX-…  \| V5.0…" | Licence/user id and current version | [f 1:28, 2:08] (too small to read in full) |
| 3x3 grid of small square buttons: corner arrows (◤ ▲ ◥ / ◀ ● ▶ / ◣ ▼ ◢) | Most likely moves the anchor point to 9 positions; possibly aligns the layer. It is never clicked in the video. | [f 0:35, 1:24] [inf] |
| **NULL OBJECT** (long button) | Adds a null layer | [f 0:35] [inf] |
| **ADJUSTMENT** | Adds an adjustment layer | [f 0:35] |
| **SOLID LAYER**, with a white rounded colour swatch to its right | Adds a solid; the swatch chooses its colour | [f 0:35, 2:13] [inf] |

#### A1.2 Tab bar: 9 icon-only tabs

The icon tabs have hover tooltips. The tabs, in order:

| # | Icon | Name (tooltip or narration) |
|---|---|---|
| 1 | rounded rectangle | General |
| 2 | magic wand | FX & ADVANCED RIGS [f 3:07 tooltip] |
| 3 | ⊕ circle-plus | VECTOR SHAPES [f 4:45 tooltip] |
| 4 | Tt | TEXT & FONTS [f 5:03 tooltip] |
| 5 | ≔ list | FX MANAGER [f 6:41 tooltip] |
| 6 | palette | COLORS [f 5:38 tooltip] |
| 7 | cube | COMP SAVER [f 5:53 tooltip] |
| 8 | pen/brush stroke | FLOW & EASING [f 6:08 tooltip] |
| 9 | stacked layers | REFERENCE VIEWER [f 6:22 tooltip] |

Two builds appear:
- One has a full-width red-outlined **UN-PRECOMP** row [f 0:57, 1:28].
- The other has no UN-PRECOMP row and instead shows an **OFFSET / STEPS / APPLY** row and a 3D transform block (X/Y/Z values, X Rotation, Y Rotation) [f 1:21, 2:04, 2:55].

#### A1.3 Tab 1: General (narration calls it "Section 1, General tab" [c 0:23])

Two-column grid of equal buttons, uppercase labels. Every button shows a tooltip on hover.

| Button | Tooltip (exact) | Behaviour | Source |
|---|---|---|---|
| PRECOMP SEP | "PRECOMPOSE EACH LAYER INDIVIDUALLY" | Select 5 layers, one click, and each becomes its own precomp | [f 0:37] [c 0:32–0:59] |
| FILL | "ADD FILL EFFECT" | Adds the Fill effect and opens AE's colour picker straight away; you pick a colour and you're done | [f 1:00, 1:09] [c 0:59] |
| ELASTIC | "APPLY ELASTIC EXPRESSION" | Adds a spring/overshoot expression to the keyed property. The expression text appears on screen: velocity at the last key, sine wave with exponential decay, amp/freq/decay variables | [f 1:14, 1:19] [c 1:07] |
| PURGE | "PURGE MEMORY" | Purges all memory and disk cache when AE gets slow ("basically a mini restart of AE") | [f 1:26] [c 1:26] |
| GRADIENT LOCK | "LOCK GRADIENT TO COMP BOUNDS" | The gradient stays put when the layer is resized | [f 1:44] [c 1:37] |
| TEXT EXPLODER | "DECOMPOSE TEXT BY CHARACTERS, WORDS OR LINES" | Opens a red-bordered popover titled "TEXT EXPLODER" with a red ⓧ close and a 2x2 grid: **CHARACTERS · WORDS · LINES · PARAGRAPHS**. The result is one layer per letter, all parented to a null named "<text> - Controller" | [f 1:50, 2:00, 2:04] [c 1:48] |
| TRUE DUP | "TRUE DUPLICATE PRE-COMP (UNLINKED)" | Makes an independent copy of a precomp; editing it doesn't affect the original | [f 2:07] [c 2:05] |
| BOUNCE | "APPLY INERTIAL BOUNCE EXPRESSION" | Adds an inertial bounce to the keyed motion | [f 2:26] [c 2:21] |
| UN-PRECOMP (full width, red outline, red text) | "EXTRACT LAYERS FROM PRE-COMPS" | Moves a precomp's layers back into the parent comp in one click | [f 2:30] [c 2:28–2:53] |
| PASTE IMAGE (full width, red outline, red text) | "PASTE IMAGE FROM WEB" | Copy an image in a browser, click, and it is imported into AE with no download or drag-drop | [f 2:55] [c 2:53] |
| Sequencer row (other build): red stacked-bars icon, **OFFSET** field (value 5), **STEPS** field (value 0), **APPLY** button | Staggers selected layers by N frames in steps | [f 1:21, 2:04] [inf] |

**⑥ Live property inspector** (below the buttons, General tab):
- Header "**Transform**" with a red "**Reset**" link on the right [f 1:21].
- Rows, each with a grey stopwatch icon and editable underlined number fields:
  - Anchor Point: X Y (Z in the 3D build)
  - Position: X Y (Z)
  - Scale: with a red chain-link icon for linked scale, X% Y% (Z%)
  - Rotation (in 3D: X Rotation, Y Rotation, Z…)
  - Opacity %
- The values track the selected layer live [f 0:57, 1:21, 2:26].
- With nothing selected, the block dims and a centred "**NO SELECTION**" overlay appears [f 1:24, 2:59].
- Selecting a shape layer adds a second block, "**Shape Properties**" [f 2:27]:
  - Size (link icon)
  - Roundness
  - Fill Color (swatch + eye visibility toggle)
  - Stroke Color (swatch + eye)
  - Stroke Width (120)
  - Each row has a keyframe-diamond icon.

**⑤ Footer toolbar** (persistent at the bottom of the panel, icon-only) [f 1:24, 3:15, 6:29]:

```
[puzzle/cog] | [align left] [align h-centre] [align right] | [align top] [align v-centre] [align bottom] | [⊕ centre/anchor] | [rotate/loop square] [square]
```

None of these are clicked in V1 [inf: align to comp, center, fit/reset].

#### A1.4 Tab 2: FX & Advanced Rigs (narration: "Section 2, FX Presets, a ready-made effect library" [c 3:02])

- Sub-tab bar with a red underline on the active tab: **FX PRESETS | SHAKES** [f 3:15].
- Small toolbar: a list/grid view toggle (left) and a search icon (right) [f 3:15].

**FX PRESETS** is a vertical list. Each row has an icon, an uppercase label, and optional square action buttons on the right [f 3:15]:

| Row | Right-side buttons | Behaviour | Source |
|---|---|---|---|
| ORB GENERATOR | ↻ (regenerate), ⚙ (settings) | Builds a ring/carousel of image cards in 3D ("glowing sphere… cinematic intro… carousel editing") | [f 3:15, 3:33] [c 3:19–3:33] |
| 3D EXTRUSION | ⚙ | Tooltip "CREATE 3D EXTRUSION". Gives flat text real 3D depth (logos, titles, openers) | [f 3:23, 3:46] [c 3:33] |
| NUMBER COUNTER | ⚙ | Tooltip "CREATE NUMBER COUNTER". Counts from 0 to any number (demo: rolling digits "3,178,0…") | [f 4:08, 3:50] [c 3:42] |
| GLASS MORPH | red 🗑 | Tooltip "**GLASS MORPH \| SHIFT+CLICK: FOR SELECTED LAYERS**". Frosted-glass UI cards; the trash button presumably removes it | [f 3:54] [c 3:50] |
| FONT REPLACER(BETA) | – | Opens the Font Replacer modal (below). Replaces fonts across the whole project | [f 4:06] [c 3:58] |
| SRT IMPORTER | ✎ (edit) | Tooltip "IMPORT SRT FILE INTO ACTIVE COMPOSITION". Subtitles appear with no manual typing | [f 4:10] [c 4:06] |
| ORGANIZE PROJECT | – | Tooltip "SORT PROJECT ITEMS INTO VIDEOS, IMAGES, AUDIO, COMP, SOLID AND OTHER FOLDERS" | [f 4:14] [c 4:12] |
| MASK LAYER SPLITTER | – | Splits a layer with many masks into one layer per mask | [f 3:15] [c 4:19] |

**Font Replacer modal** [f 4:06]:
- Dark card with a red 1 px border.
- Title: red Tt icon + "**FONT REPLACER**", with a red circular ✕.
- "FONTS IN COMP": dropdown "— Select source font —" + red-outline pill **SCAN**.
- "REPLACE WITH": dropdown "Select Target Font...".
- Checkbox rows: ☑ **INCLUDE PRECOMPS** (red check), ☐ **SELECTED LAYERS ONLY**.
- Buttons: **CANCEL** (grey), **REPLACE** (red tint).
- "SAVED FONTS" + red pill "**+ SAVE CURRENT**". Empty state: "No saved fonts yet."

**SHAKES** sub-tab [f 4:30, 4:42]:
- A preview video at the top that loops the selected shake on sample car footage.
- 2-column grid of 14 buttons; the selected one gets a red outline:

| | |
|---|---|
| BASIC | QUICK |
| WAVE | WAVE V2 |
| BOUNCE IN | BOUNCE OUT |
| SQUEEZE Y | SQUEEZE X |
| WARP | LENS |
| INVERT | INVERT PIXLE (sic) |
| DARK FLICKER | WHITE FLICKER |

- "SETTINGS" block below: **ADD FLASH** (toggle switch), **CREATE AT COMP TIME** (toggle), **SPEED: 100%** (slider, partly cut off).
- Narration: "camera shakes, impact shake, dynamic movement, all ready-made" [c 4:32].
- In a narrow dock the grid collapses to 1 column [f 4:44].

#### A1.5 Tab 3: Vector Shapes ("a mini shape studio inside the plugin" [c 4:45])

- "**CREATE (FITS TO COMP)**": 4 icon buttons: ● circle, ■ square, ＋ cross, — line [f 5:03].
- "**MODIFY**": **DASHES · WAVE WARP · ROUGHEN EDGES · EXCLUSION · TRIM START · TRIM END** [f 5:03].
- Demo [f 4:48–4:57]: a comp-sized circle, then a square, then plus/minus guides.
- Narration: "make, modify and animate a shape in one click" [c 4:50].

#### A1.6 Tab 4: Text & Fonts ("my favourite section… you can preview before applying… 14+ text animation presets" [c 5:05])

**Collapsible preview card** [f 5:09]:
- Header: "**Text Preview** ● • *Bounce Vertical*" (name of the preset being previewed).
- Dark gradient stage showing animated, white glowing "**FLEX GUI**".
- One-line description, e.g. "Letter spacing bounces in" / "Characters bounce up/down with elastic e…".
- A small segmented toggle **Aa | ▪** (sample text vs a block) [inf].
- A red drag-handle bar.
- Collapsed state: just "● Text Preview" [f 5:06].
- Counters preview as live numbers, e.g. "$7,754" for *Currency Counter* [f 5:12].

**Category pills with count badges** [f 5:06]:

```
Recent | Text Animator 23 | Text 21 | Motion 22 | ★ (favourites)
```

**Preset cards** (one per row) [f 2:12, 5:06]:
- ▶ play button, bold name, ☆ favourite star, ⌄ expand chevron.
- Under the name: segmented "**Apply to: Chars | Words | Lines**". Chars is active by default, shown in red.
- Hover tooltip: "**DOUBLE CLICK TO APPLY**".
- Names seen:
  - Text Animator: Bounce Vertical, Bounce Horizontal, Bounce Rotation, Bounce Scale, Bounce Tracking
  - Motion: Snapping Wiggle, Separate XY Wiggle, Jumpy Wiggle, Noise Wiggle, Shake
  - Counter: Currency Counter [f 5:12]

#### A1.7 Tab 5: FX Manager ("10–15 effects on a layer… control everything from one place… turn effects off when the project is heavy" [c 5:13–5:32])

- Red-bordered summary bar [f 5:21, 5:24]: "**TOTAL EFFECTS: 29**" + red 🗑 (delete all) + a red master toggle switch (all effects on/off).
- Sub-header "**TIMELINE EFFECTS MANAGER**".
- One row per effect *type* in the comp:
  - Red checkbox (enable/disable every instance)
  - Uppercase name
  - Instance count chip, e.g. "(12)"
  - Dim red 🗑 (remove those effects)
- Rows seen: TITLE COLOR (12), GRAPHIC BAR (2), FILL (1), FAST BOX BLUR (3), CAMERA LENS BLUR (1), TINT 2 (1), GRADIENT RAMP (3), GAUSSIAN BLUR, TRANSFORM, DISPLACEMENT MAP, SCATTER [f 5:24, 5:31].
- CAMERA LENS BLUR's row is tinted red. My guess is it flags an expensive effect, or it may simply be hovered [inf].
- Unticking a box shows the row unchecked with the trash brighter [f 5:28].

#### A1.8 Tab 6: Colors

**Top area:**
- Full-width **RANDOMIZE** button with a dice/person icon [f 5:47].
- "**AI COLOR MODE**" card (red heading, ✕ close) [f 5:47, 5:52]:
  - Instruction: "Type a mood or vibe (e.g. "Cyberpunk", "Vintage") to generate a palette."
  - Red-bordered input "Enter vibe..." + red **GENERATE** button.
  - Placeholder strip "WAITING FOR VIBE...".
  - After typing "starbucks" it shows a 5-swatch strip: green, mint, pale yellow, orange, red.
  - Narration: "my favourite, AI suggestion: search any brand's colour scheme" [c 5:42].

**"CUSTOM COLORS":**
- Mode tabs on the right: **AI MODE | SOLID | GRA(DIENT)**, active shown solid red.
- Hex input "e.g. #FF5500", a live swatch preview, and a red pill **ADD** [f 5:41, 5:52].

**Swatch grids:**
- "**MARKETING SOLIDS**": about 14 columns × 6 rows of rounded squares. Hover tooltip "APPLY #FF0055" [f 5:41].
- "**TRENDING GRADIENTS**": same grid of gradient squares. Hover tooltip "APPLY GRADIENT" [f 5:44].
- Clicking applies the colour or gradient to the selected layer; a solid turned into a gradient in the demo [f 5:44, 5:47].

#### A1.9 Tab 7: Comp Saver ("save a complex composition and reuse it in another project in one click" [c 5:51])

- Library path in red monospace: "C:/Users/ADMIN/AppData/Roaming/FlexSaveCompLib" [f 5:53].
- Four small icon buttons: ✎ edit path, open folder, ↻ sync, ⟳ reload.
- Category dropdown "My Comps" + red-outline **SAVE** pill. Hover tooltip on SAVE reads "SAVE SELECTED COMP TO LIBRARY" (partly legible) [f 5:59].
- Input "New category name..." + "**+ CAT**".
- Filter chips: "**ALL (0)**" (active, red) and "**MY COMPS (0)**". Counts update to (1) after saving [f 6:02].
- Saved items are cards with a rendered thumbnail of the comp, the name below (e.g. "Pre-comp 3") and a ✕ in the corner. Hover shows a tooltip [f 6:02].
- "**FX PRESETS (.FFX)**" section: "Drop .ffx file here to save" and "No .ffx presets saved yet." [f 5:53].

#### A1.10 Tab 8: Flow & Easing ("good easing gives professional animation… pre-built curves, visual and more control" [c 6:06])

- "**CUSTOM EASING EDITOR**" [f 6:08, 6:20]:
  - Square bezier graph on a dark grid.
  - Red curve with two draggable red/white handles.
  - ＋ (save curve) at top-left, ↻ (reset) at top-right.
- Numeric fields under the graph: **X1 Y1 X2 Y2** (e.g. 0.33 0.00 0.67 1.00).
- Full-width red-outline **APPLY EASING** button.
- Segmented **BASE PRESETS | MY PRESETS** [f 6:17].
- "**PRO PRESETS**" (red heading), 4-column tiles each with a curve thumbnail: **FAST IN + · SLOW IN + · FAST IN · FAST OUT**.
- "**STANDARD CLASSICS**": **LINEAR · EASE I/O · EASE IN · EASE OUT · SINE IN · SINE OUT · QUAD IN · QUAD OUT · CUBIC IN · CUBIC OUT · EXPO IN · EXPO OUT · …** (more below the fold).
- Hover tooltip shows the cubic-bezier values: "QUAD IN (0.55,0.085,0.68,0.53)" [f 6:17].

#### A1.11 Tab 9: Reference Viewer ("keep a reference video inside the plugin so you don't switch tabs" [c 6:22])

- Empty state: a dashed drop-zone filling the tab, labelled "**DRAG MEDIA**" [f 6:23].
- When loaded: the video plays inside the panel with a red ✕ (close) top-right [f 6:29].
- Transport card [f 6:29]:
  - Scrub bar with a blue knob.
  - Buttons: ✕, ◀◀, ‹ (frame back), **❚❚ play/pause** (white, highlighted; tooltip "PLAY/PAUSE"), › (frame forward), ▶▶, 🔊.
  - Readout "**In: -- Out: --**", plus **[** and **]** buttons to set in/out, and ⬇ (export/import to AE) [inf].

### B1. Interaction details

- **Tooltips**:
  - On every button and every tab icon.
  - Appear immediately below or right of the cursor.
  - Style: near-black box, 1 px red border, ~6 px radius, bold uppercase white text, a terse imperative sentence, e.g. "PRECOMPOSE EACH LAYER INDIVIDUALLY" [f 0:37–2:55].
  - Tooltips double as documentation.
- **Hover state**: button fill turns dark red (≈#3a0c0e) and the border turns red (≈#c62828). Text stays white [f 1:26, 1:44].
- **Active tab**: dark-red filled tile with a soft red outer glow and a red icon. Inactive icons are grey. A hovered tab gets a lighter grey tile (≈#2a2a2a) [f 5:03].
- **Modifier click**: Glass Morph, Shift+Click applies to the selected layers (stated in its tooltip) [f 3:54]. No other modifier variants are shown.
- **Double-click to apply**: text presets [f 5:06]. A single click selects and previews.
- **Live previews**:
  - **Text**: one shared preview stage at the top of the tab. It plays the focused preset on sample text "FLEX GUI" and shows a one-line description. Counters render as numbers.
  - **Shakes**: one looping footage preview at the top of the sub-tab, updated by the selected preset.
  - **Easing**: tile thumbnails are static curves; the editor redraws live.
  - **Colours**: tooltip shows the hex value.
  - No per-tile animated GIFs are seen.
- **Search**: magnifier icon in FX Presets [f 3:15]. Not used in the video.
- **Favourites**: ☆ on every text preset, plus a ★ category pill. "Recent" category [f 5:06].
- **Counts**: category pills and filter chips show live item counts (23, 21, 22; ALL (1)).
- **Modals/popovers**: Text Exploder popover and Font Replacer modal are cards with a red border, a red ✕ and a red title, layered over the panel.
- **State-aware inspector**:
  - Transform values follow the AE selection live.
  - A shape-specific block appears for shape layers.
  - A "NO SELECTION" dim state otherwise.
- **System awareness**: RAM pill always visible; update banner.
- **Responsive**: the shakes grid drops to 1 column in a narrow dock [f 4:44].
- **Settings**: per-feature ⚙ buttons beside ORB GENERATOR, 3D EXTRUSION and NUMBER COUNTER (contents not shown). Shake settings toggles. No global settings screen is shown.

### C1. Visual design

**Layout**
- Single column, top to bottom:
  1. Header strip
  2. Quick-create block
  3. Tab bar: 9 equal icon tiles in one rounded container
  4. Scrollable body made of rounded "cards"
  5. Footer icon toolbar
- Buttons are mostly text-only, uppercase, centred, in 2-column grids. List rows have icons on the left.
- The panel uses its full dock width (about 380–500 px in the demos).

**Colours (approximate)**
| Role | Hex |
|---|---|
| Panel background | #141414 – #161616 |
| Card / section background | #1a1a1a |
| Button fill | #1d1d1d |
| Button border | #2b2b2b, 1 px |
| Primary text (labels) | #e6e6e6 (bold) |
| Secondary text / headers | #8c8c8c |
| Accent red | #e3141b – #ff1f1f |
| Red text on outline buttons | #e53935 |
| Red outline | #b3191f |
| Hover fill | #3a0c0e |
| Active-tab tile | #4a0d10 with a red glow (box-shadow 0 0 12px rgba(255,0,0,.35)) |
| Update banner | #ff1a1a, with a #18ff6a glow below |
| Transform field underline | #3a3a3a; values in #ffffff |

**Shape and type**
- Corner radii: buttons ≈6 px; cards/sections ≈10–12 px; tab container ≈10 px; colour swatches ≈6 px; modal ≈12 px; pills fully rounded.
- Borders: 1 px hairlines everywhere. Red borders mark "important" or full-width actions (UN-PRECOMP, PASTE IMAGE), modals and tooltips.
- Shadows/glow: soft red glow on the active tab and update banner; otherwise flat.
- Icons: simple monochrome glyphs (Font Awesome / Material style), filled, ~14 px, grey (#9a9a9a) or red when active.
- Typography:
  - Buttons: heavy geometric sans, all caps, ~10–11 px, slight letter-spacing.
  - Inspector, preset cards and the Text tab: a neutral UI sans (SF/Inter-like) in sentence case, 12–13 px.
  - The weight contrast is strong.
- Spacing: dense but even. ~6–8 px gaps between buttons, ~12 px card padding, ~28–32 px button height.

**Animation**
- The real UI shows tooltips appearing (fade) and button hover transitions.
- The preview stage animates the text preset.
- (The 3D swoops in the video are editing, not the UI.)

**Representative frame 1: General tab, 1:28 (real UI, 2-column build with UN-PRECOMP)**
```
┌ Flex GUI Pro ≡ ───────────────────────────────┐
│        [20.4GB ▭] [■■ V5.0.5 AVAILABLE ■■]  …  │  header: RAM pill + red update banner
│ ┌─────┐ ┌──────────── NULL OBJECT ──────────┐ │
│ │◤▲◥ │ ├──────────── ADJUSTMENT ───────────┤ │  3x3 anchor grid + quick create
│ │◀●▶ │ ├──────────── SOLID LAYER ──────────┤▢│  ▢ = colour swatch
│ │◣▼◢ │ └────────────────────────────────────┘ │
│ └─────┘                                         │
│ [▭*][wand][⊕][Tt][≔][palette][cube][pen][layers]│  9 icon tabs, active = red glow tile
│ ┌──────────────────────────────────────────────┐│
│ │ [ PRECOMP SEP ]      [ FILL ]               ││
│ │ [ ELASTIC     ]      [ PURGE ]  ←hover:red  ││
│ │ [ GRADIENT LOCK ]    [ TEXT EXPLODER ]      ││
│ │ [ TRUE DUP ]         [ BOUNCE ]             ││
│ │ [========== UN-PRECOMP (red outline) =====] ││
│ │ [========== PASTE IMAGE (red outline) ====] ││
│ └──────────────────────────────────────────────┘│
│ Transform                               Reset   │  red "Reset"
│ ◷ Anchor Point   1920   1080                    │
│ ◷ Position       1920   1080                    │
│ ◷ Scale     🔗   100%   100%                    │
│ ◷ Rotation       0°                             │
│ ◷ Opacity        100%                           │
│ ┌ ✱ │ ⊢ ⊥ ⊣ │ ⊤ ≡ ⊥ │ ⊕ │ ⟲ ▢ ┐                 │  footer align toolbar
└────────────────────────────────────────────────┘
```

**Representative frame 2: Text & Fonts, 5:09**
```
│ [▭][wand][⊕][Tt*][≔][palette][cube][pen][layers]│
│ ┌ Text Preview ● • Bounce Tracking ───────────┐ │
│ │            F L E X   G U I  (glowing)       │ │  animated sample
│ │        Letter spacing bounces in            │ │
│ │                 [Aa|▪]                      │ │
│ └──────────────── ▬ (drag handle) ────────────┘ │
│ [Recent][Text Animator 23*][Text 21][Motion 22][★]
│ ┌ ▶ Bounce Rotation                     ☆  ⌄ ┐ │
│ │ Apply to [Chars*|Words|Lines]  DOUBLE CLICK TO APPLY
│ └─────────────────────────────────────────────┘ │
│ ┌ ▶ Bounce Scale                        ☆  ⌄ ┐ │
```

**Representative frame 3: FX & Advanced Rigs, 3:15**
```
│ [▭][wand*][⊕][Tt][≔][palette][cube][pen][layers]│
│   FX PRESETS (red, underlined)  │   SHAKES       │
│ [☰]                                       [🔍]  │
│ [▮ ORB GENERATOR                ] [↻] [⚙]      │
│ [⬢ 3D EXTRUSION                      ] [⚙]     │
│ [☰ NUMBER COUNTER                    ] [⚙]     │
│ [▤ GLASS MORPH                       ] [🗑red]  │
│ [Tt FONT REPLACER(BETA)                  ]      │
│ [▤ SRT IMPORTER                      ] [✎]     │
│ [📁 ORGANIZE PROJECT                     ]      │
│ [◯ MASK LAYER SPLITTER                   ]      │
```

**Representative frame 4: FX Manager, 5:24**
```
│ ┌ TOTAL EFFECTS: 29 [🗑]                   (●━) ┐│  red border, red master switch
│ TIMELINE EFFECTS MANAGER                         │
│ [☑] TITLE COLOR                     (12)  🗑     │
│ [☑] GRAPHIC BAR                      (2)  🗑     │
│ [☑] FILL                             (1)  🗑     │
│ [☑] FAST BOX BLUR                    (3)  🗑     │
│ [☑] CAMERA LENS BLUR (red-tinted row) (1) 🗑     │
```

**Frame 5: Colors, 5:52**
```
│ [ 👤 RANDOMIZE                               ]  │
│ ┌ AI COLOR MODE                          [✕] ┐ │
│ │ Type a mood or vibe ("Cyberpunk", "Vintage")│ │
│ │ [starbucks                    ] [GENERATE] │ │
│ │ [■green■|■mint■|■yellow■|■orange■|■red■]   │ │
│ └─────────────────────────────────────────────┘ │
│ CUSTOM COLORS               [AI MODE*][SOLID][GRA]
│ [e.g. #FF5500                       ] [■] (ADD) │
│ MARKETING SOLIDS                                 │
│ ■■■■■■■■■■■■■■ ×6 rows   (hover: APPLY #FF0055) │
│ TRENDING GRADIENTS                               │
```

**Frame 6: Flow & Easing, 6:17**
```
│ CUSTOM EASING EDITOR                     [↻]    │
│ [+]  ┌──────── bezier grid ────────┐            │
│      │   red curve, 2 handles      │            │
│      └─────────────────────────────┘            │
│  X1      Y1      X2      Y2                      │
│ [0.33] [0.00] [0.67] [1.00]                      │
│ [======= APPLY EASING (red outline) =======]     │
│ [ BASE PRESETS* ]          [ MY PRESETS ]        │
│ PRO PRESETS                                      │
│ [∫ FAST IN +][∫ SLOW IN +][⌒ FAST IN][⌣ FAST OUT]│
│ STANDARD CLASSICS                                │
│ [LINEAR][EASE I/O][EASE IN][EASE OUT]            │
│ [SINE IN][SINE OUT][QUAD IN*][QUAD OUT] ← tooltip "QUAD IN (0.55,0.085,0.68,0.53)"
```

**Frame 7: Comp Saver 6:02 / Reference Viewer 6:29**
```
│ 📁 C:/Users/ADMIN/AppData/Roaming/FlexSaveCompLib   [✎][📂][↻][⟳]
│ [My Comps                    ⌄] (SAVE)           │
│ [New category name...        ] (+ CAT)           │
│ (ALL (1)*) (MY COMPS (1))                        │
│ ┌ thumbnail ┐                                    │
│ └ Pre-comp 3 ┘ ✕                                 │
│ FX PRESETS (.FFX)  Drop .ffx file here to save   │
───────────────
│ ┌ reference video ──────────────── [✕] ┐         │
│ ━━━━━━━━━━━━●━━━━━━━━━━━━━━━━━━━━━━━━━━━━         │
│ [✕][◀◀][‹][❚❚][›][▶▶][🔊]  In: -- Out: -- [[][]][⬇]│
```

**Frame 8: Vector Shapes, 5:03**
```
│ CREATE (FITS TO COMP)                            │
│ [   ●   ][   ■   ][   +   ][   —   ]             │
│ MODIFY                                           │
│ [DASHES][WAVE WARP][ROUGHEN EDGES][EXCLUSION]    │
│ [TRIM START][TRIM END]                           │
```

---

## Plugin 2: Easy Workflow Pro

### A2. Tabs and controls, in screen order

The panel is titled "Easy Workflow pro by INTRO HD ≡" [f 0:29].
- A horizontal tab strip of pill buttons with an icon + text label, scrolling sideways with a thin scrollbar under it [f 0:29, 7:01].
- The active tab is a solid purple pill.
- Tabs, in order:
  1. ⚡ **Easy Workflow**
  2. 📈 **Graph**
  3. A **Font Replacer**
  4. ⬢ **Comp Viewer**
  5. ✕-wand **Disable FX**
  6. 🎞 **save comp**
  7. **shape (Beta)**
  8. **Analytics**
  9. ⓘ **About**

  [f 8:18, 8:42]
- Narration covers the tabs in the same order: "Tab 3 Font Replacer, Tab 4 Comp Viewer, Tab 5 Disable FX, Tab 6 Save Comp, Tab 7 Shape (beta), Tab Analytics" [c 7:05–9:29].
- The EW page also lists **Gradient**, **Carousel** and **Expressions** tabs, which do not appear in V2 [page].

#### A2.1 Tab 1: Easy Workflow ("80% of your daily work happens here" [c 0:30])

Laid out as rounded "section cards", each with a small grey all-caps heading, an icon, and a grey "?" help circle on the right [f 0:41, 1:54].

**Row 1, three cards side by side:**

| Card | Controls (exact) | Behaviour | Source |
|---|---|---|---|
| ☰ ALIGN | 2x3 icon buttons: align left, align horizontal centre, align right / align top, align vertical centre, align bottom | Moves the layer exactly to the edge or centre of the comp ("left, right, centre, top, mid, bottom") | [f 0:41, 0:53, 0:57] [c 0:38–0:55] |
| ⊕ ANCHOR | 3x3 arrows ↖ ↑ ↗ / ← • → / ↙ ↓ ↘ | Moves the anchor point to that point of the layer box; the layer stays in place | [f 0:57, 1:32] [c 0:55–1:38] |
| 📁 PRECOMP | **Precomp Tog** · **Precomp Sep** / **Unprecomp** · **Organize** | Tog = precompose the selection together; Sep = one precomp per layer; Unprecomp = bring layers back out; Organize = sort all items into folders ("Comps", "Footage" › "MOV", "WAV", "Solids" [f 2:14]) | [f 1:54] [c 1:38–2:16] |

**Row 2:**

| Card | Controls | Behaviour | Source |
|---|---|---|---|
| ✂ PROPERTY CLIPBOARD (CLEAR link + ?) | Slot buttons **1 · 2 · 3**, **COPY**, **PASTE**. Then full-width pairs: **Delete Before · Delete After**, **Import SRT · Resize Comp**, and **🧨 Explode Text Pro...** | Copy position/scale/opacity/rotation into slot 1, 2 or 3, then paste onto other layers. The selected slot is solid purple; a filled slot shows a dot "•1". Delete Before/After = trim the layer before/after the playhead. Import SRT = subtitles onto the timeline with correct timing. Resize Comp = new comp size, same animation in many formats | [f 2:26, 2:56, 3:02] [c 2:24–3:35] |
| NUMBER COUNTER (?) | Two inputs **0** and **100** (start/end), dropdowns **Custom ▾** (format), **us ▾** (locale), **P ▾** [inf: prefix or position], green **Create** button, input **12** + **Apply poz** button | Builds a counting text animation with no expressions. Demos show "1,000,000" with separators and "$375" with a currency symbol | [f 1:54, 4:08, 4:14, 4:26] [c 4:04–4:23] |

The EW page describes the counter fields as "Start/End, Sym, Pos, FPS, Posterize, Apply Counter" [page]. So "P" is probably Pos (symbol position) and "12" is probably FPS/posterize [inf].

**Explode Text Pro dialog** [f 3:52]:
- Floating card with a thin **orange** border and an orange bomb icon, title "**EXPLODE TEXT PRO**".
- "Split Text By:" radio buttons **Chars / Words / Lines**.
- "Stacking Order (Timeline):" dropdown **Bottom to Top**.
- "Advanced Options:" ☑ **Keep Animations & Keyframes**, ☑ **Delete Original Text Layer**.
- Buttons: **Cancel** / **Explode** (solid orange).
- Narration: "breaks the word into one layer per letter" [c 3:44].

**Row 3, card "LAYER CREATION & EFFECTS" (?)**: a 5-column grid of equal buttons [f 4:32].

| | | | | |
|---|---|---|---|---|
| SOLID | BOUNCE | NULL | CAMERA | TEXT |
| GRAMP | FIT | GLOW | ADJ | TRIM ↓ |
| FILL | TINT | BLUR | SHAPE | CAPITAL |
| FX LOCK | ALIGN ↓ | REMOVE FX | TRUE DUP | Seq Layers |

Last row, 3 wide buttons: **SPLIT MASKS · TRACK PATH · FREEZE FRAME**.

What each one does, from the narration:

| Button | Behaviour | Source |
|---|---|---|
| SOLID | Solid colour layer for backgrounds | [c 4:33] |
| BOUNCE | Bouncy animation on the selected layer | [c 4:38] |
| NULL | Null to control other layers | [c 4:40] |
| CAMERA | Adds a 3D camera | [c 4:48] |
| TEXT | New text layer instantly | [c 4:54] |
| GRAMP | Colour gradient (Gradient Ramp) in one click | [c 5:03] |
| FIT | Fits the layer to the comp size | [c 5:09] |
| GLOW | Adds a glow effect (demo: glowing pink text) | [c 5:13] [f 5:16, 5:48] |
| ADJ | Adjustment layer | [c 5:16] |
| TRIM ↓ | Adds Trim Paths to a shape for line-draw animation (demo: a line drawing on) | [c 5:22] [f 5:24] |
| FILL | Changes the layer colour (Fill effect) | [c 5:29] |
| TINT | Colour tint for mood | [c 5:31] |
| BLUR | Blur on the layer | [c 5:38] |
| SHAPE | Not narrated [inf: new shape layer] | – |
| CAPITAL | Not narrated [inf: uppercase the text] | – |
| FX LOCK | Locks the layer's effects so nothing changes by accident | [c 5:45] |
| ALIGN ↓ | Sequences/aligns layers downward | [c 5:52] |
| REMOVE FX | Removes all effects from the selected layers | [c 5:56] |
| TRUE DUP | "Duplicates with its exact property/position" (narration is unclear) | [c 6:03] |
| Seq Layers | Sequences many layers on the timeline; "you set the timing later" | [c 6:17] |
| SPLIT MASKS | One layer per mask | [c 6:27] |
| TRACK PATH | "Automatically tracks a layer along any path" | [c 6:30] |
| FREEZE FRAME | Permanently freezes the current frame | [c 6:33] |

The EW page lists the buttons as "SOLID, BOUNCE, NULL, CAMERA, TEXT, GRAMP, FIT, GLOW, ADJ, TRIM, FILL, TINT, BLUR, **LUM**, CAPITAL, FX LOCK, ALIGN, REMOVE FX, TRUE DUP, Seq Layers, SPLIT MASKS, TRACK PATH" [page]. So the build in V2 has SHAPE where the page has LUM.

#### A2.2 Tab 2: Graph ("click any preset on the right and the curve on the left changes; star favourites; make your own with Add Custom" [c 6:44–7:03])

- **Left**: square graph editor [f 7:01, 6:50]:
  - Dark grid, white ease curve, **orange** handle dots and lines, draggable.
  - Segmented **IN | BOTH | OUT** (active = blue).
  - "**⇥ Read**" link (reads the ease from the selected keyframes).
  - Live value readout, e.g. "0.02, 0.97, 0.69, 0.31".
  - Full-width blue **APPLY EASING**.
- **Right**: "**PRESETS**" header + blue "**＋ Add Custom**".
  - 4-column grid of curve thumbnails (thick grey stroke) with a ☆ in each corner.
  - Names under the thumbnails: linear, easeIn, easeOut, ease, sineIn, sineOut, sine, quadIn, quadOut, quad, cubicIn, cubicOut, cubic, quartIn, quartOut, quart, quintIn, quintOut, quint, expoIn, expoOut, expo, circIn, circOut, circ, backIn, backOut, back…, then user customs (e.g. "c").
  - A favourited star turns **gold**; the hovered curve turns white [f 6:52, 6:57].
- The EW page also mentions "Influence and Velocity readouts, bulk apply, 18+ presets" [page].

#### A2.3 Tab 3: Font Replacer ("left shows the fonts in this comp; right, choose the replacement; one click changes the whole comp" [c 7:05–7:38])

- Two columns [f 7:08, 7:40]:
  - "**FONTS IN CURRENT COMP** ⓘ" with a blue "↻ Refresh" link, and a list of PostScript names (SansSerifCollection, RobotoCondensed-ExtraLight, MT-Extra). The selected row has a purple left bar and purple tint.
  - "**REPLACEMENT LIST**" with fonts (Montserrat-Bold).
- The mock-up at 9:45 (and the EW page) add:
  - Per-font usage counts ("Montserrat-Bold 3 layers", "Inter-Regular 7 layers"…)
  - "**＋ Add to List**", **🗑 REMOVE**, **★ FAVORITE**
  - ☑ "**Only replace selected layers**"
  - "**REPLACE SELECTED FONT**"

  [f 9:45 mock-up] [page]

#### A2.4 Tab 4: Comp Viewer ("shows a tree of which comp is inside which" [c 7:40–8:01])

- "**Search Comps...**" input + ↻ refresh [f 7:52].
- Indented tree: root comps marked ◈; children as "└ name" at deeper indents (Scene_11 › Text Holder_18, Ramp Map…). The hovered row is highlighted [f 7:59].
- "**RENAME SELECTION**" card [f 7:59]:
  - Text input (e.g. "Glass Logo")
  - Green **Rename** button + blue **Open** button (opens the comp in the viewer)
  - Status line "Ready."

#### A2.5 Tab 5: Disable FX ("AE slows down with many effects… a list of all your effects" [c 8:02–8:18])

- "**PROJECT EFFECTS OVERVIEW**" (?) [f 8:02, 8:18].
- Two buttons: red-outline "**⊘ DISABLE SELECTED**" and green-outline "**✓ ENABLE SELECTED**".
- "**Search effects...**" input + ↻.
- Scrolling list of every distinct effect name in the project, alphabetical, e.g. "(Calculations)", "4-Color Gradient", "A Gradient Color 1", "Background Color #3"… Each row has a right-hand status box: green ✓ = enabled, red ✕ = disabled ("Glow 2" ✕) [f 8:04].
- The selected row is purple-tinted.

#### A2.6 Tab 6: save comp ("your personal library: save complex animations so you never rebuild them" [c 8:15–8:31])

- Empty state [f 8:24]: big purple open-folder icon, "**Setup Library**", "Select a folder to store your co(mps)…", purple "**Load Folder**" button.
- Loaded state "**COMP LIBRARY**" [f 8:30]:
  - "Search comps..." input
  - "**All Clients ▾**" filter
  - Folder/add icon button
  - 2-column cards: thumbnail area (film-strip placeholder icon), name (e.g. "Logo Reveal v2", "Social Post 1", "Wedding Intro", "Podcast Ep 4"), small ⬇ import and 🗑 delete icons
  - The hovered card gets a purple outline
- EW page: "Save Selected Comp" [page].

#### A2.7 Tab 7: shape (Beta) ("turn stroke and fill on/off, width and opacity sliders… all from one place" [c 8:38–9:29])

Sections stacked vertically. Each has a coloured left border and a coloured heading:

- **APPEARANCE** (purple heading) [f 8:42]:
  - **STROKE** toggle switch (white when on) + ⏻ power icon; **FILL** toggle (red swatch-switch) + ⏻
  - **WIDTH** numeric (10)
  - Two **OPACITY %** sliders with purple thumbs
- **TRIM PATHS** (green border, ⓘ) + green-outline pill "**ADD TRIM PATHS**" [f 8:54, 9:00]:
  - **START**, **END**, **OFFSET** sliders, each with a numeric box (e.g. 32 / 72 / 0; offset up to 295)
  - Buttons **◯ Round Cap** and **⋈ Round Join**, which turn solid purple when on
  - "Trim paths are added automatically" [c 9:01]
- **TAPER** (orange border) [f 9:06]: **L-START, W-START, L-END, W-END** sliders with numeric boxes, for stroke taper in drawing animations [c 9:05].
- **DASHES** (blue border, ⓘ) + blue pill "**MANUAL SETUP**" [f 9:24]: **DASH**, **GAP**, **OFFSET** sliders. Live demo: a dashed animated line [f 9:18].

#### A2.8 Analytics ("most unique feature: tracks how much time you spend in AE" [c 9:29])

- "**CURRENT SESSION**" with a huge timer "00:00:00" and the caption "TIME SPENT IN ACTIVE AFTER EFFECTS WINDOW" [f 9:36].
- "**TODAY'S FOCUS**" (orange heading) [f 9:30].
- From the EW page: "This Week", "Detailed Analytics", "Refresh" [page].
- Shown only briefly and blurred.

#### A2.9 Not shown in V2, listed on the EW page [page]

- **Gradient** tab: named presets (Sunset Vibes, Cyberpunk Neon, Royal Purple, Nordic Aurora, Ocean Breeze, Peach Paradise, Crimson Glow, Space Dust, Warm Flame, Minty Fresh, Magic Emerald, Cosmic Purple), **Linear/Radial** modes, "**ANIMATE FLOW**".
- **Carousel & Orbit**:
  - "COPIES" (5)
  - "Rig Effects" toggles: Depth Fade, Float, Fly-In, 3D Sphere, Look At Cam, Fake 3D, Cover Flow, DNA Helix, Physics, Atmo Tint, Cinematic Motion Blur
  - "Custom…", "Detect", "CREATE CAROUSEL (3D)", "CREATE ORBIT (2D)"
- **Expressions**: "CUSTOM EXPRESSIONS", SAVE, APPLY, "SCAN LAYER EXPRESSIONS", "SAVED EXPRESSIONS".
- **Licensing**: 2 devices per licence with remote logout; AE 2020 (17.0)+. Built as a "unified ScriptUI panel", though it looks like a CEP/HTML panel.
- **Sister products**:
  - Auto Captions Pro (offline Whisper captions, silence remover)
  - Project Manager Pro (thumbnail project browser, proxies, batch precompose)

### B2. Interaction details

- **Hover**: buttons get a purple-tinted fill (≈#2a1747) and a purple border (≈#7c3aed) [f 1:54, 2:26, 4:38]. No tooltips are seen. Help is a "?" circle on each section header [inf: hover/click gives help].
- **Selected/active state**: solid purple fill. Property-clipboard slot 3 shows a subtle grid texture when chosen [f 3:02]. Tabs use a solid purple pill.
- **Tab switching**: content crossfades (fade) between tabs [f 6:46].
- **Live previews**: none for presets. Graph thumbnails are static curves; the graph editor updates live when a preset is clicked. The Shape tab sliders drive the layer live (dash/trim demos update while dragging) [f 8:54–9:24].
- **Favourites**: ☆ on easing presets, turning gold when set [f 6:57]. "FAVORITE" in Font Replacer [page].
- **Search**: Comp Viewer, Disable FX and save comp each have a search field.
- **Dialogs**: Explode Text Pro is a separate floating dialog with an orange accent [f 3:52].
- **Status text**: "Ready." line in Comp Viewer [f 7:59].
- **No modifier-click variants** are shown.

### C2. Visual design

**Layout**
- Top tab strip of icon+text pills, scrolling horizontally. In narrower docks it wraps to two rows (mock-up 9:40).
- Below it, a responsive grid of section cards: three cards per row when wide (Align · Anchor · Precomp), two (Clipboard · Number Counter), then one full-width card (Layer Creation).
- Buttons are text-only (sentence/title case in the upper cards, ALL CAPS in Layer Creation), except Align/Anchor, which are icon-only.

**Colours (approximate)**
| Role | Hex |
|---|---|
| Panel background | #0e0e10 |
| Card | #161618, border #262629 |
| Button | #1c1c1f, border #2f2f33 |
| Text | #e8e8e8 |
| Section headings | #9a9aa0 (letter-spaced caps) |
| Accent purple | #7c3aed – #8b30f0 (active tab, selected slot, sliders, Load Folder) |
| Purple hover tint | #2a1747 |
| Success green | #00e07a (Create, Rename, ENABLE outline) |
| Action blue | #3b82f6 (APPLY EASING, Open, BOTH, Add Custom, MANUAL SETUP) |
| Orange | #f59e0b (graph handles, Explode dialog, TAPER, TODAY'S FOCUS) |
| Danger red | #ef4444 (DISABLE SELECTED, disabled ✕, Fill switch) |

**Shape and type**
- Radii: buttons ≈6 px, cards ≈10–12 px, pills ≈8 px, sliders fully round.
- Borders: 1 px on every card and button. The Shape tab uses 3 px coloured left borders per section.
- Glow: the outro mock-up has a strong purple neon frame; the real UI is mostly flat.
- Icons: small monochrome line/filled glyphs in tab labels and section headings.
- Typography: system sans (Segoe/Inter-like). Headings 10–11 px caps with tracking; buttons 11–12 px semibold. Easing labels are camelCase.
- Density: compact. ~26–30 px buttons, ~6 px gaps, ~12 px card padding.

**Representative frame 1: Easy Workflow tab, 0:29 / 4:32**
```
┌ Easy Workflow pro by INTRO HD ≡ ─────────────────────────────────────┐
│ [⚡Easy Workflow*][📈Graph][A Font Replacer][⬢Comp Viewer][✕Disable FX][🎞save comp][shape(Beta)]…
│ ┌☰ ALIGN    ?┐ ┌⊕ ANCHOR   ?┐ ┌📁 PRECOMP              ┐
│ │[⊢][╪][⊣]   │ │[↖][↑][↗]    │ │[Precomp Tog][Precomp Sep]│
│ │[⊤][╫][⊥]   │ │[←][•][→]    │ │[Unprecomp ][Organize   ]│
│ └────────────┘ │[↙][↓][↘]    │ └─────────────────────────┘
│                └─────────────┘
│ ┌✂ PROPERTY CLIPBOARD     CLEAR ?┐ ┌ NUMBER COUNTER      ? ┐
│ │[1][2][3*] [COPY]  [PASTE]      │ │[0        ][100       ] │
│ │[Delete Before ][Delete After ] │ │[Custom▾][us ▾][P ▾]   │
│ │[Import SRT    ][Resize Comp  ] │ │[======= Create =======]│ green
│ │[🧨 Explode Text Pro...        ] │ │[12][   Apply poz     ] │
│ └────────────────────────────────┘ └────────────────────────┘
│ ┌≡ LAYER CREATION & EFFECTS                                   ? ┐
│ │[SOLID][BOUNCE][NULL][CAMERA][TEXT]                             │
│ │[GRAMP][FIT][GLOW][ADJ][TRIM↓]                                  │
│ │[FILL][TINT][BLUR][SHAPE][CAPITAL]                              │
│ │[FX LOCK][ALIGN↓][REMOVE FX][TRUE DUP][Seq Layers]              │
│ │[  SPLIT MASKS  ][  TRACK PATH  ][  FREEZE FRAME  ]             │
└──────────────────────────────────────────────────────────────────────┘
```

**Representative frame 2: Graph, 7:01**
```
│ ┌──────── graph ─────────┐ │ PRESETS                 + Add Custom │
│ │ ●(orange)       ●       │ │ [/☆ ][⌐☆ ][⌒☆ ][∫☆ ]                │
│ │    white S-curve        │ │ linear easeIn easeOut ease          │
│ │ ●                       │ │ [∫☆ ][∫☆ ][∫☆ ][∫☆ ]                │
│ └─────────────────────────┘ │ sineIn sineOut sine quadIn          │
│ [ IN ][ BOTH* ][ OUT ]      │ … quad, cubic, quart, quint, expo,  │
│ ⇥ Read     0.02, 0.97, 0.69, 0.31 │ circ, back + customs (★ gold)  │
│ [======= APPLY EASING (blue) ======]│                                │
```

**Representative frame 3: Disable FX, 8:02**
```
│ ▣ PROJECT EFFECTS OVERVIEW                                     ?  │
│ [ ⊘ DISABLE SELECTED (red) ] [ ✓ ENABLE SELECTED (green) ]        │
│ [Search effects...                                    ] [↻]       │
│ (Calculations)                                           [✓]      │
│ 4-Color Gradient   (purple selected row)                 [✓]      │
│ Background Color #3                                      [✓]      │
│ Glow 2                                                   [✕ red]  │
```

**Representative frame 4: shape (Beta), 8:42 / 9:06**
```
│ ┃● APPEARANCE                                               ●     │ purple
│ ┃ STROKE (○━)⏻              │ FILL (■━)⏻                         │
│ ┃ WIDTH [10]                │                                    │
│ ┃ OPACITY  ━━━━━━━━━●   %    │ OPACITY ━━━━━━━━━●  %              │
│ ┃✂ TRIM PATHS ⓘ                            (ADD TRIM PATHS)      │ green left border
│ ┃ START  ━━●━━━━━━━━━━━  [32]                                    │
│ ┃ END    ━━━━━━━━●━━━━━  [72]                                    │
│ ┃ OFFSET ━━━━━●━━━━━━━━  [0]                                     │
│ ┃ [◯ Round Cap]  [⋈ Round Join]  (purple when on)                │
│ ┃✎ TAPER                                                ●        │ orange
│ ┃ L-START ●━━━━ [0]   W-START ●━━━━ [0]                          │
│ ┃ L-END   ●━━━━ [0]   W-END   ●━━━━ [0]                          │
│ ┃∿ DASHES ⓘ                               (MANUAL SETUP)         │ blue
│ ┃ DASH ━━●━━━ [10]  GAP ━━━━●━ [10]  OFFSET ━━━●━━ [0]           │
```

**Frame 5: Comp Viewer, 7:59**
```
│ [Search Comps...                                  ] [↻] │
│      └ secret animation                                  │
│ ◈ comp secret 281   (hover row)                          │
│ ◈ comp secret 2362                                       │
│ ┌ RENAME SELECTION ─────────────────────────────────┐   │
│ │ [Glass Logo                                     ] │   │
│ │ [==== Rename (green) ====] [==== Open (blue) ====]│   │
│ └───────────────────────────────────────────────────┘   │
│                         Ready.                           │
```

---

## D. Flat feature checklist

**How to read this list**
- "AE implementation" is my guess at how each feature would be built with ExtendScript/CEP.
- "Owner" compares against AE Workbench as it is in the working tree today: `docs/STATUS.md`, `panel/index.html`, `panel/js/registry.js`, and also `panel/js/sections.js` + `panel/data/*.json`, which the current `index.html` renders. The panel appears to be mid-rebuild (14-section rail).
- **Has** = present in the panel UI. Host implementation was not verified unless STATUS.md lists it.
- **Partial** = something similar exists.
- **No** = absent.
- FG = Flex GUI Pro, EW = Easy Workflow Pro.

### Flex GUI Pro: 56 features
| # | Feature | AE implementation guess | Owner |
|---|---|---|---|
| FG1 | Null Object one-click | `comp.layers.addNull()`, sized/placed over the selection | Has (Null) |
| FG2 | Adjustment layer one-click | `addSolid` + `adjustmentLayer=true` | Has |
| FG3 | Solid layer with colour swatch | `addSolid(color,…)` from the swatch value | Has (Solid + colour option) |
| FG4 | 9-point anchor grid (always visible) | `sourceRectAtTime()` → set anchorPoint, compensate position | Has (Transform section grid) |
| FG5 | Precomp each layer individually | loop `comp.layers.precompose([i],name,true)` | No (precomposes together only) |
| FG6 | Fill one-click + colour picker | `addProperty("ADBE Fill")` + `$.colorPicker()` or panel picker | Partial (Color "Apply" auto fill/text/solid) |
| FG7 | Elastic (overshoot) expression | expression on the selected property: velocityAtTime / sine / exp decay | Has (expressions.json "Overshoot (inertia)") |
| FG8 | Inertial Bounce expression | as FG7 with a bounce variant | Has ("Bounce (decay)") |
| FG9 | Purge memory | `app.purge(PurgeTarget.ALL_CACHES)` / `executeCommand(purge id)` | No |
| FG10 | Gradient Lock to comp bounds | expression on Gradient Ramp start/end points: toComp/fromComp of comp corners | No |
| FG11 | Text Exploder: chars/words/lines/paragraphs + controller null | duplicate text per unit, set sourceText, position via sourceRectAtTime; parent to a "<name> - Controller" null | Partial (Split lines/words/letters; no paragraphs, no controller null) |
| FG12 | True Dup (unlinked precomp copy) | duplicate the comp item recursively, replaceSource | Has (Duplicate Independently, verified) |
| FG13 | Un-Precomp | copy layers from the source comp into the parent with time offset, delete the precomp layer | Has (Un-precomp tile) |
| FG14 | Paste image from web/clipboard | Node/CEP reads the clipboard image (PowerShell Get-Clipboard), saves PNG, `importFile` + add to comp | No |
| FG15 | Offset/Steps layer sequencer | shift `startTime` by offset × index in step groups | Has (Sequence offset + order) |
| FG16 | Live Transform inspector with editable values + Reset | poll selection; read/write transform props; scale-link toggle | No (no live inspector) |
| FG17 | 3D transform values (XYZ, X/Y rotation) in the inspector | read `threeDLayer` props | No |
| FG18 | "NO SELECTION" dimmed state | inspector state when selectedLayers is empty | Partial (unavailable() reasons on commands) |
| FG19 | Shape Properties inspector (size, roundness, fill/stroke colour + visibility, stroke width) | walk the shape contents for the first rect/ellipse, fill and stroke | No |
| FG20 | Footer align toolbar (6 align + centre + 2) | position from sourceRectAtTime vs comp size | Has (Align in frame grid; footer placement no) |
| FG21 | RAM usage pill | Node `os` / perf counters | Has (footer system strip, richer) |
| FG22 | Update-available banner | fetch a version JSON on startup | No |
| FG23 | Tooltip on every control with a terse description | HTML title or custom tooltip | Partial (some `title`s) |
| FG24 | ORB Generator (3D image carousel ring) + regenerate + settings | duplicate layers around a null in 3D, rotation expressions | No |
| FG25 | 3D Extrusion for text/shapes | AE 2020: stack N offset duplicates (fake extrusion), or Cinema 4D renderer extrusion depth | No |
| FG26 | Number Counter generator + settings | text layer + Slider Control + sourceText expression with formatting | Partial (expression card "Number counter") |
| FG27 | Glass Morph (frosted glass card), Shift+Click for selected layers | adjustment layer with matte + Fast Box Blur + tint + stroke/highlight | Partial (FX looks; no glass look seen) |
| FG28 | Remove Glass Morph (🗑) | delete the generated layers/effects by tag | No |
| FG29 | Font Replacer modal: scan fonts, target font dropdown, include precomps, selected only | walk TextDocument.font across comps; `font =` new PostScript name | Partial (list fonts + type a replacement name) |
| FG30 | Saved fonts list (+ SAVE CURRENT) | localStorage list | No |
| FG31 | SRT importer (+ edit) | parse SRT, one text layer per cue or a sourceText keyframe track | No |
| FG32 | Organize Project into type folders | iterate items, move to folders by type | Has (Organise) |
| FG33 | Mask Layer Splitter | duplicate the layer per mask, delete the other masks | No |
| FG34 | Shakes: 14 presets (Basic…White Flicker) | expressions / Transform effect wiggle presets, Optics Compensation for Lens, Invert/Exposure for flickers | Partial (wiggle/random expressions only) |
| FG35 | Shake preview video loop | bundled MP4 per preset in a `<video>` | No |
| FG36 | Shake settings: Add Flash, Create at comp time, Speed % | parameters to the generator | No |
| FG37 | FX list/grid toggle + search | UI | Partial (global Ctrl+K search) |
| FG38 | Vector shapes: create circle/square/cross/line fit to comp | shape layer with rect/ellipse sized to comp | Has (Rectangle/Ellipse/Polygon/Star/Line + size) |
| FG39 | Modify: Dashes | add Stroke Dashes | No |
| FG40 | Modify: Wave Warp / Roughen Edges (shape operators: Wiggle Paths, Zig Zag) or effects | addProperty("ADBE Vector Filter - Wiggler"/Zigzag) or effects | Partial (Wiggle path) |
| FG41 | Modify: Exclusion (Merge Paths mode) | ADBE Vector Filter - Merge, mode=Exclude | No |
| FG42 | Trim Start / Trim End (animated trim) | add Trim Paths + 2 keys on Start/End | Partial (Trim paths, no auto-keys) |
| FG43 | Text animation library (66 presets in 3 categories) | text animators + selectors, or .ffx | Has (23 text presets + 64 animation presets) |
| FG44 | Shared animated preview stage with description | HTML/CSS animation of the sample text | Partial (text "Preview text" field; anim-engine cards) |
| FG45 | Apply to Chars / Words / Lines per preset | Range Selector "Based On" | No |
| FG46 | Recent + Favourites categories, count badges | localStorage | Partial (presets have favourites; no recents on presets) |
| FG47 | Double-click to apply | UI | No |
| FG48 | FX Manager: per-effect-type list with instance counts | scan all layers' Effects, group by matchName | No |
| FG49 | FX Manager: enable/disable per type, master switch, total count | set `effect.enabled` | Partial (Effects off/on whole comp, restorable) |
| FG50 | FX Manager: delete per type / delete all | `effect.remove()` | Partial (Remove all on selected) |
| FG51 | Colors: Randomize | random palette applied to the selection | No |
| FG52 | Colors: AI colour mode (vibe/brand → 5-swatch palette) | LLM/API call, or local brand table | No |
| FG53 | Colors: hex input, Solid/Gradient modes, ADD | UI + apply | Has (picker + hex + save palette) |
| FG54 | Marketing solids and trending gradients swatch grids, hover shows hex | apply via Fill / Gradient Ramp | Has (Palettes, Gradients) |
| FG55 | Comp Saver: disk library, categories, thumbnails, filter chips, ffx drop zone | save the comp as .aep (`app.project.save` copy / reduce), render a thumbnail frame | Partial (Shelf, stronger but no thumbnails/categories) |
| FG56 | Flow & Easing: bezier editor + X1..Y2 + base/pro/my presets + value tooltips | KeyframeEase from bezier (influence/speed) | Has (Easing canvas, read from keys, save curve) |
| FG57 | Reference Viewer: drag-drop video, transport, frame step, in/out, import | HTML5 video in the panel; import trims into AE | No |

(57 rows. FG17 and FG18 are inspector sub-features; counting them in, the total is 57.)

### Easy Workflow Pro: 55 features
| # | Feature | AE implementation guess | Owner |
|---|---|---|---|
| EW1 | Align 6 directions | position via sourceRectAtTime vs comp | Has |
| EW2 | Anchor 9-point (layer stays) | anchor + position compensation | Has |
| EW3 | Precomp Together | `precompose(indices)` | Has |
| EW4 | Precomp Separate | per-layer precompose | No |
| EW5 | Unprecomp | as FG13 | Has |
| EW6 | Organize into folders | as FG32 | Has |
| EW7 | Property clipboard: 3 slots, copy/paste transform values, clear | read transform values → JSON in localStorage → write to selected | No (presets/recipes only) |
| EW8 | Delete Before / Delete After playhead | set inPoint/outPoint = comp.time | Has (Start here / End here; In/Out at playhead) |
| EW9 | Import SRT | as FG31 | No |
| EW10 | Resize Comp | change width/height; reposition layers via a parent null scale | Partial (comp presets 1080p/vertical/square/4K as new comps) |
| EW11 | Explode Text Pro dialog: chars/words/lines, stacking order, keep animations, delete original | as FG11 + duplicate animators | Partial (split, no options) |
| EW12 | Number counter: start/end, format, locale, symbol position, fps/posterize, Create | sourceText expression with `toLocaleString`-like formatting + posterizeTime | Partial (expression card) |
| EW13 | SOLID | addSolid | Has |
| EW14 | BOUNCE | expression | Has |
| EW15 | NULL | addNull | Has |
| EW16 | CAMERA | addCamera | Has (Camera) |
| EW17 | TEXT | addText | Has |
| EW18 | GRAMP (Gradient Ramp) | addProperty("ADBE Ramp") | Partial (Gradients section) |
| EW19 | FIT to comp | scale to comp size | Has (Fit width/height/Fill frame) |
| EW20 | GLOW | addProperty("ADBE Glo2") | Partial (FX looks "Glow burst") |
| EW21 | ADJ | adjustment | Has |
| EW22 | TRIM (trim paths) | ADBE Vector Filter - Trim | Has |
| EW23 | FILL effect | ADBE Fill | Partial |
| EW24 | TINT | ADBE Tint | Partial (looks) |
| EW25 | BLUR | Gaussian Blur | Partial (looks / recipe example) |
| EW26 | SHAPE layer | addShape | Has |
| EW27 | CAPITAL (uppercase text) [inf] | TextDocument.allCaps or text.toUpperCase() | Has (UPPER/lower/Title) |
| EW28 | LUM (luma key/matte?) [page only] | Luma Key or set track matte | No |
| EW29 | FX LOCK | lock effects: lock the layer, or an expression guard | Partial (layer Lock switch) |
| EW30 | ALIGN ↓ (sequence down) | stagger downward | Partial (Sequence + order) |
| EW31 | REMOVE FX | remove all effects on the selection | Has (Remove all) |
| EW32 | TRUE DUP | as FG12 | Has |
| EW33 | Seq Layers | as FG15 | Has |
| EW34 | SPLIT MASKS | as FG33 | No |
| EW35 | TRACK PATH (layer follows a path) | copy mask/shape path to Position (paste path as motion) or a pointOnPath expression | No |
| EW36 | FREEZE FRAME | enable time remap, hold key at the current time | Has (Freeze) |
| EW37 | Graph editor with IN/BOTH/OUT | KeyframeEase on in/out separately | Partial (curve editor, no IN/OUT split) |
| EW38 | Read ease from keys | read influence/speed → bezier | Has |
| EW39 | ~30 named easing presets (Penner set) | bezier table | Partial (curve cards; count unknown) |
| EW40 | Star favourites on easing presets | localStorage | No |
| EW41 | Add Custom easing preset | save curve | Has (Save curve) |
| EW42 | Influence/velocity readouts, bulk apply [page] | read ease | No |
| EW43 | Font Replacer: fonts in comp + refresh, replacement list, layer counts, favourites, only selected | as FG29 | Partial |
| EW44 | Comp Viewer: nesting tree with search | walk CompItem layers whose source is CompItem | Has (Navigator tree + find) |
| EW45 | Comp Viewer: Rename selection + Open | `item.name=`, `comp.openInViewer()` | Partial (navigator opens; rename n/a) |
| EW46 | Disable FX: project-wide list of effect names with search | scan all comps | No |
| EW47 | Disable FX: enable/disable selected effect types | effect.enabled | Partial (comp-wide toggle) |
| EW48 | Save comp: choose library folder (empty-state setup) | Folder.selectDialog | Partial (Shelf folder) |
| EW49 | Comp library grid: thumbnails, search, client filter, import, delete | importFile of saved .aep | Partial (Shelf list) |
| EW50 | Shape: stroke/fill toggles, width, opacity sliders for the selected shape layer | set Stroke/Fill enabled, props | Partial (new-shape options only) |
| EW51 | Shape: Trim Paths start/end/offset sliders + add + round cap/join | Trim props, Line Cap/Join | Partial (Trim paths add) |
| EW52 | Shape: Taper L/W start/end | AE 2020 has no stroke Taper (added in AE 2022) → hide or fake with Width expression | No |
| EW53 | Shape: Dashes dash/gap/offset + manual setup | Stroke Dashes group | No |
| EW54 | Analytics: current session active-AE timer, today, this week, detailed | foreground-window polling | Has (Stats › Working time) |
| EW55 | Gradient tab presets, linear/radial, Animate Flow [page] | Gradient Ramp / 4-Color + expression | Partial (Gradients) |
| EW56 | Carousel & Orbit rig with 11 rig toggles [page] | 3D duplicates + expressions | No |
| EW57 | Expressions library: save custom, scan layer expressions [page] | read `property.expression` | Partial (library + remove/bake; no save/scan) |

**Totals**
- Flex GUI Pro: 57 distinct features.
- Easy Workflow Pro: 57 (54 seen in V2 plus 3 from the product page; LUM, Influence readouts and Carousel/Gradient/Expressions extras are page-only).
- Combined: 114.
- Owner status across both lists: about 44 Has, 35 Partial, 35 No.

---

## E. What makes them feel premium: 10 concrete observations

1. **One accent colour applied with discipline.**
   - Flex uses red only for active, hover, important and destructive states: the active tab, hover fill, "Reset", outline buttons, modal borders, tooltips. Everything else is neutral grey.
   - EW does the same with purple for selection, plus green (create/enable), blue (apply) and red (disable) used semantically.
   - The eye always knows what is live.
2. **A self-documenting tooltip on every control** (Flex). Bold, all caps, one sentence, red hairline border, instant, e.g. "EXTRACT LAYERS FROM PRE-COMPS" or "GLASS MORPH | SHIFT+CLICK: FOR SELECTED LAYERS". Even the modifier variants are discoverable.
3. **The panel reflects AE state live**:
   - The Transform inspector with real values, stopwatch icons and a link-scale icon.
   - A shape-only block that appears for shape layers.
   - A "NO SELECTION" dim state.
   - A RAM pill.
   - It feels like part of AE, not a launcher.
4. **Preview before apply, shown once and large**: one preview stage per library (text, shakes) instead of tiny thumbnails, with a one-line plain-English description of the effect and a collapse handle.
5. **Counts everywhere**: category pills "Text Animator 23", chips "ALL (1)", "TOTAL EFFECTS: 29", per-effect "(12)", fonts "3 layers". Numbers make libraries feel big and give the user confidence.
6. **Consistent card system**: every section is a rounded card (≈10–12 px) on a darker ground, with 1 px hairlines and a small caps header plus a "?" or ⓘ help dot (EW). Buttons are an even grid of equal sizes, so nothing looks ad hoc.
7. **Strong typographic contrast**: heavy uppercase micro-labels on buttons against sentence-case UI text for data (inspector, preset names). Section headers are grey, tracked caps. It reads as "designed" even at 10 px.
8. **Purposeful empty states and status**: "DRAG MEDIA" dashed zone, "Setup Library + folder icon + Load Folder", "No saved fonts yet.", "WAITING FOR VIBE...", "Ready." Nothing is ever just blank.
9. **Colour-coded sub-sections in dense tools** (EW Shape tab): purple Appearance, green Trim Paths, orange Taper, blue Dashes, with matching left borders and coloured section pills ("ADD TRIM PATHS", "MANUAL SETUP"). Each section header also carries its own primary action.
10. **Micro-states on every interactive element**:
    - Hover tint plus border recolour.
    - Selected = solid fill.
    - Toggles with power icons.
    - Gold star when favourited.
    - Active tab glow.
    - Live value readouts next to sliders.
    - Crossfade on tab change.

    Bonus: a persistent footer toolbar of the most-used align actions, reachable from every tab (Flex).

What neither does that the owner can use to surpass them:
- They don't verify, roll back, or show "what will change" before acting.
- Neither shows per-tile animated previews on hover.
- EW has no tooltips at all.
- Flex mixes two builds and has typos ("INVERT PIXLE").
- Neither works around AE 2020 limits: for example, EW's Taper needs AE 2022 or later.

---

## F. Gaps and uncertainty

**Flex GUI Pro**
- No official product page was found. All facts come from V1. Price, version history and the full preset lists (66 text presets; FX Presets beyond the 8 rows; Shakes speed range) are unknown.
- Never clicked or opened in V1:
  - The 3x3 header grid (anchor vs align is a guess).
  - The footer toolbar's last three icons.
  - The ⚙ settings popovers for Orb / 3D Extrusion / Number Counter.
  - The list/grid toggle and the FX search.
  - The "Aa | ▪" preview toggle.
  - SRT editor (✎).
  - Glass Morph 🗑.
  - The Reference Viewer ⬇ button.
- Mentioned but barely shown:
  - Mask Layer Splitter (no demo frame).
  - Font Replacer result.
  - FX Presets "Shakes" Speed slider (cut off).
  - "My Presets" in Flow & Easing (empty).
  - Comp Saver import flow.
  - Vector Shapes "animate" ([c 4:50]; no animation controls seen).
- Unreadable:
  - The header's right-hand text ("FLEX-…| V5.0…") at 1:28, 2:08.
  - The SAVE tooltip in Comp Saver at 5:59 (partly legible).
  - The CAMERA LENS BLUR row tint meaning at 5:24.
- The narration says "14+ text animation presets" [c 5:10], but the pills total 66 (23+21+22). The video's build has more than the narration claims.
- 0:00–0:36 and 6:32–6:45 are stylized red-glass mock-ups (not the real UI), and 0:45–1:05 shows AE's own Effects & Presets panel and colour picker (the "manual way").

**Easy Workflow Pro**
- No tooltips were ever seen, and the "?" help circles were never opened.
- Number Counter "P ▾" and "12 / Apply poz" meanings are inferred from the EW page ("Sym, Pos, FPS, Posterize").
- Never narrated: SHAPE and CAPITAL buttons (meaning inferred). The narration for TRUE DUP is self-contradictory [c 6:03–6:17].
- The Analytics tab appears for under 10 s, blurred by a camera move [9:30–9:38]. Only "CURRENT SESSION", the timer, the "TIME SPENT IN ACTIVE AFTER EFFECTS WINDOW" caption and "TODAY'S FOCUS" are legible.
- The About tab was never opened.
- Not in V2, product page only: Gradient, Carousel & Orbit, Expressions tabs, LUM button, Influence/Velocity readouts.
- Font Replacer's richer layout (layer counts, Add to List, Remove/Favorite, Only replace selected) is seen only in the 9:45 purple mock-up and on the EW page. The real UI at 7:08–7:40 shows only the two lists and Refresh.
- The right-hand column of the Easy Workflow tab is cut off by the frame edge in most shots. Labels were read from 4:08, 4:26, 4:32 and 1:54.
- Effect demos (Glow 5:16, 5:48; Trim 5:24; Track Path / Freeze 6:20–6:38) show results only, not the button click.

**Owner comparison**
- `panel/index.html` changed while this report was written: it now renders a 14-section rail from `panel/js/sections.js`.
- "Has" means the control exists in that UI. Host-side behaviour for the new tiles (anchor/align grids, shapes, text split, comp presets) is not listed in `docs/STATUS.md`, so it is unverified here.
