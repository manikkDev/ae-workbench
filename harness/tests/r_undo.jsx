// Reviewer: undo integrity and failure injection for mutating host commands.
// Each case builds its own comp so a destructive failure in one case cannot hide the next.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_undo", function () {
    var r, before, n = 0;
    function setup() { // comp with A, B solids; then the USER adds "Mine" as one separate undo step
        var c = T.comp("R_undo_" + (++n), 1920, 1080, 10, 30);
        c.layers.addSolid([1, 0, 0], "A", 400, 400, 1, 10); c.layers.addSolid([0, 1, 0], "B", 400, 400, 1, 10);
        R.user("make Mine", function () { c.layers.addSolid([0, 0, 1], "Mine", 100, 100, 1, 10); });
        T.desel(c); return c;
    }
    function has(c, name) { for (var i = 1; i <= c.numLayers; i++) if (c.layer(i).name === name) return true; return false; }
    var wav = app.project.importFile(new ImportOptions(new File(AEW_ROOT + "/fixtures/generated/media/music_a.wav")));

    // 1. touch() then throw before any change => dispatch's rollback Ctrl+Z hits the USER's previous step.
    var c = setup(); c.layer("A").selected = true; before = R.snap();
    r = T.run("layer.setProps", { props: { opacity: "not a number" } });
    T.ok("info setProps bad value envelope", true, r);
    T.eq("BLOCKER setProps bad value: user's previous step ('Mine') survives the failed command", has(c, "Mine"), true);
    R.same("setProps bad value: project identical", before);

    c = setup(); c.layer("A").selected = true; before = R.snap();
    r = T.run("layer.setProps", { props: { blendingMode: "NOPE" } });
    T.ok("info setProps bad blend envelope", true, r);
    T.eq("BLOCKER setProps bad blend: 'Mine' survives", has(c, "Mine"), true);
    R.same("setProps bad blend: project identical", before);

    // same hazard reached through recipe.run (the MCP-exposed preset.apply path): first step fails after touch()
    c = setup(); c.layer("A").selected = true; before = R.snap();
    r = T.run("recipe.run", { steps: [{ cmd: "layer.setProps", args: { props: { opacity: "x" } } }] });
    T.eq("BLOCKER recipe whose first step fails: 'Mine' survives", has(c, "Mine"), true);
    R.same("recipe first-step failure: project identical", before);

    // audio-only layer (hidden Transform) as the first processed layer in anchor.move / align.to
    c = setup(); R.user("add audio", function () { var x = c.layers.add(wav); x.name = "AUDIO"; });
    T.desel(c); c.layer("A").selected = true; c.layer("AUDIO").selected = true; before = R.snap();
    r = T.run("anchor.move", { x: "left", y: "top" });
    T.ok("anchor.move solid+audio: audio skipped, solid moved", r.ok === true, r);
    T.eq("BLOCKER anchor.move solid+audio: user's 'add audio' step survives", has(c, "AUDIO"), true);
    if (r.ok) T.undo();
    c = setup(); R.user("add audio", function () { var x = c.layers.add(wav); x.name = "AUDIO"; });
    T.desel(c); c.layer("A").selected = true; c.layer("AUDIO").selected = true;
    r = T.run("align.to", { x: "left", y: "top" });
    T.ok("align.to solid+audio: audio skipped, solid aligned", r.ok === true, r);
    T.eq("BLOCKER align.to solid+audio: user's 'add audio' step survives", has(c, "AUDIO"), true);
    if (r.ok) T.undo();

    // audio layer BELOW the solid: solid is changed first, then the audio layer throws => real rollback
    c = setup(); R.user("add audio", function () { var x = c.layers.add(wav); x.name = "AUDIO"; x.moveToEnd(); });
    T.desel(c); c.layer("A").selected = true; c.layer("AUDIO").selected = true; before = R.snap();
    r = T.run("anchor.move", { x: "left", y: "top" });
    T.ok("info anchor.move solid-then-audio envelope", true, r);
    if (r.ok) T.undo();
    R.same("anchor.move solid-then-audio: project identical afterwards", before);

    // 2. Two commands back to back: one Ctrl+Z removes only the second.
    c = setup(); before = R.snap();
    r = T.run("layer.null"); var r2 = T.run("layer.adjustment");
    T.ok("null then adjustment ok", r.ok && r2.ok, [r, r2]);
    T.undo();
    T.eq("one undo removes only the adjustment", has(c, r.result.layer) && !has(c, r2.result.layer), true);
    T.undo(); R.same("second undo restores project", before);

    // 3. Recipe whose 3rd step fails after two mutations: all rolled back, user's step kept.
    c = setup(); c.layer("A").selected = true; before = R.snap();
    r = T.run("recipe.run", { steps: [
        { cmd: "layer.setProps", args: { props: { opacity: 40 } } },
        { cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2", props: { "Blurriness": 5 } } },
        { cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2", props: { "No Such Param": 1 } } }] });
    T.eq("recipe step3 failure reported + rolled back", r.ok === false && r.rolledBack === true, true);
    R.same("recipe step3: project identical (opacity, effects, Mine)", before);

    // 3b. Recipe: does step 2 act on the user's layer or on what step 1 created (selection chaining)?
    c = setup(); c.layer("A").selected = true;
    r = T.run("recipe.run", { steps: [{ cmd: "layer.null", args: {} }, { cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2" } }] });
    T.ok("info recipe null+effect: where the effect went", true, { ok: r.ok, error: r.error, layerA_fx: c.layer("A").property("ADBE Effect Parade").numProperties, selectedAfter: c.selectedLayers.length ? c.selectedLayers[0].name : null });
    if (r.ok) T.undo();

    // 3c (edit.undo as a recipe step) moved to r_modal_recipe_undo.jsx: it opens a blocking modal.

    // 4. retime.set on a plain solid: ok and one undo restores
    c = setup(); c.layer("A").selected = true; before = R.snap();
    r = T.run("retime.set", { mode: "frameMix" });
    T.ok("info retime.set on solid", true, r);
    if (r.ok) T.undo();
    R.same("retime.set on solid: project identical after undo/rollback", before);

    // 5. anchor.move / align.to with valid + locked + camera: skips reported, one undo restores
    c = setup(); c.layers.addCamera("Cam", [960, 540]); c.layer("B").locked = true;
    T.desel(c); c.layer("A").selected = true; c.layer("B").selected = true; c.layer("Cam").selected = true; before = R.snap();
    r = T.run("align.to", { x: "center", y: "center" });
    T.ok("align.to mixed ok with 2 skips", r.ok && r.result.skipped.length === 2, r);
    if (r.ok) T.undo(); R.same("align.to mixed: one undo restores", before);
    r = T.run("anchor.move", { x: "right", y: "bottom" });
    T.ok("anchor.move mixed ok with 2 skips", r.ok && r.result.skipped.length === 2, r);
    if (r.ok) T.undo(); R.same("anchor.move mixed: one undo restores", before);

    // 6. Precompose where the auto-added matte partner is locked: refused, nothing changes.
    c = setup(); c.layer("A").trackMatteType = TrackMatteType.ALPHA; // matte = layer above A (B)
    c.layer(c.layer("A").index - 1).locked = true;
    T.desel(c); c.layer("A").selected = true; before = R.snap();
    r = T.run("layer.precompose");
    T.eq("precompose with locked matte partner refused", r.ok === false && r.code === "precondition", true);
    R.same("precompose locked partner: identical", before);

    // 7. fx.toggle off, Ctrl+Z, press again: must disable again (toggle memory must not survive the undo)
    c = setup(); var fxp = c.layer("A").property("ADBE Effect Parade"); fxp.addProperty("ADBE Gaussian Blur 2");
    r = T.run("fx.toggle", {}); T.ok("fx.toggle off", r.ok && r.result.state === "disabled", r);
    T.undo(); T.eq("undo re-enabled", fxp.property(1).enabled, true);
    r = T.run("fx.toggle", {});
    T.ok("after undo, next press disables again (not a phantom 'restore')", r.ok && r.result.state === "disabled", r);
});
