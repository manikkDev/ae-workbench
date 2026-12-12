# Editor workflows and competitive notes

Written by the lead session on 2026-12-12 (the subagent for this topic was refused by the permission system).
Evidence labels: **[seen]** read from a page or file today, **[claim]** the product's or creator's own claim, **[local]** verified on this machine, **[recall]** general product knowledge that was not re-checked today.

## The two reference videos
Both are by the YouTube channel Media Master Works. Read today: titles, lengths and creator descriptions (via YouTube's oEmbed endpoint and the watch pages). The videos themselves and their captions were **not** watched, so there are no timestamped observations; everything below is the creator's description.

| Video | Length | Product shown | What the creator lists [claim] |
|---|---|---|---|
| [The Only After Effects Plugin You Need in 2026: Flex GUI Pro](https://youtu.be/CIWe-FzGkno) | 7:12 | Flex GUI Pro | A "General" tab of daily time-savers; FX presets applied in one click; text, colours, gradients |
| [I Edited 10X Faster With This ONE Plugin](https://youtu.be/A3wzet1kKZU) | 10:07 | Easy Workflow Pro | Align, Anchor, Precomp; a Graph tab with easing presets; Font Replacer; Comp Viewer; Disable FX to speed up preview; Save Comp as a template library; Shape controls (beta); Analytics (working hours) |

**What this changed in the build.** Four of those jobs were not in the brief and were cheap and safe to add, so they were promoted and tested in live AE: easing presets for selected keys, effects off/on for preview speed, align to frame or safe area, anchor move that keeps the layer in place. "Save Comp" is the shelf. Font replacement is not possible to do safely on 17.5 (no font API). Comp navigation and working-hours analytics were left in the backlog.

## Competitive task matrix

| Product | Task | Typical interaction | Friction or failure case | Cost/dependency | What this tool does differently |
|---|---|---|---|---|---|
| Motion Tools Pro [recall] | Frequent actions (anchor, align, ease, null) | Docked button grid, modifier clicks for variants | Many icons to learn; modifiers are hidden | Paid | Three pinned actions plus a searchable palette that says *why* a command cannot run |
| KBar [recall] | User-defined button bar | You configure buttons for scripts, effects, presets | Setup time; it launches things but does not check context | Paid | Commands declare their requirements; unavailable ones explain themselves |
| FX Console [recall] | Find and apply effects | Hotkey, type, Enter | Effects only; no multi-step recipes | Free | Palette covers every tool command; recipes are multi-step and roll back on failure |
| Adobe Quick Apply [seen: Adobe page linked in the brief] | Search effects/presets | Built-in hotkey palette | **Not in 17.5** | Newer AE only | Palette works on 17.5 |
| Mister Horse Animation Composer / User Library [local: installed] | Reusable comps and presets | Browse library, apply to layer | Library items are tied to its own format | Free core, paid packs | Shelf stores real project packages with a manifest, relinks media, reports missing effects before pasting |
| Copy Pasta [local: installed, manifest read] | Copy between apps/projects | Copy in one project, paste in another | Not tested here | Paid | Shelf keeps several named items across restarts, with dependency reports |
| True Comp Duplicator [recall] | Duplicate a comp hierarchy | Select comp, run, get a full copy | Expression references and same-named comps can be missed | Paid | Maps by item id, clones each nested comp once (diamond-safe), retargets only literal `comp("…")` references, lists what it could not trace |
| BeatEdit [seen: product page linked in the brief; claim] | Beat markers | Detects beats on an audio layer, creates markers, selection of beats | Detection quality on syncopated or slowed tracks; price | Paid | Preview before commit, half/double/phase/subdivide, click to add or remove beats, silence yields nothing, tagged markers that re-analysis replaces without touching yours |
| Watchtower [seen: link in the brief; recall] | Watch-folder ingest | Folders sync into the Project panel | n/a | Paid | Not built (backlog) |
| Twixtor 7 [local: installed] | Retime | Apply effect, set Speed %, tune vectors | Warps on cuts, crossings, thin lines, repeated frames | Paid, installed | Cadence check first (Twixtor's own manual says to remove repeated frames), side-by-side comparison including "no interpolation" |
| AE frame blending / Pixel Motion [local] | Retime | Layer switch | Ghosting (Frame Mix), warps (Pixel Motion) | Built in | Same comparison comp |
| AE Roto Brush 2 [local: effect present] | Roto | Paint, propagate, freeze, refine | Manual, not scriptable | Built in | Local automatic matte (click the subject), with the native tool as a guided fallback |

## Lifecycle map and ranked backlog
ingest → organise → assemble → animate → retime/sync → composite → review → export/reuse

| Rank | Job | Stage | Frequency × time saved (estimate) | Confidence | Cost | Fidelity risk | Status |
|---|---|---|---|---|---|---|---|
| 1 | Anchor move that keeps the layer in place | animate | many times a session × 20 s | high | S | low (refuses animated/3D) | **shipped, tested** |
| 2 | Effects off/on for preview | review | several × 1 min of waiting | high | S | low (restores exactly what it disabled) | **shipped, tested** |
| 3 | Easing presets on selected keys | animate | many × 15 s | high | S | low | **shipped, tested** |
| 4 | Align to frame / title-safe / action-safe | assemble | many × 15 s | high | S | low (refuses rotated/parented) | **shipped, tested** |
| 5 | Batch rename with preview | organise | daily × 1 min | high | S | none | **shipped, tested** |
| 6 | Marker-driven layer stagger | retime/sync | per music edit × 2 min | high | S | low | **shipped, tested** |
| 7 | Missing media / effect / font audit | ingest, export | per project × 3 min | high | S | none (read-only) | **shipped, tested** |
| 8 | Preview-vs-render diagnosis | review | weekly × 5 min of guessing | medium | S | none | **shipped** (facts only; cannot time a RAM preview from script) |
| 9 | Render-queue recipes (named output setups) | export | per export × 1 min | medium | M | low | backlog: promote when you name the 2–3 export setups you repeat |
| 10 | Scene-cut navigation markers | assemble | per long clip × 5 min | medium | M (reuse cadence cut detector) | low | backlog: cut detection already exists in the cadence worker |
| 11 | Subtitle-safe vertical reframe | reuse | per short × 5 min | medium | M | medium | backlog: needs your real caption style to tune |
| 12 | Proxy workflow | ingest | per heavy project | medium | M | medium | backlog |
| 13 | Watch-folder ingest | ingest | daily × 1 min | low | M | low | backlog |
| 14 | Font replace | organise | rare | low | not possible on 17.5 | n/a | blocked by host |

Promotion rule: an item moves up when you hit it twice in real edits, or when a timed comparison shows at least 30 s saved per use.

## Timed comparison against the native workflow
See `docs/TEST-REPORT.md`, section "Native workflow comparison".
