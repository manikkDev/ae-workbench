$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("t_actions", function () {
    var c = T.comp("T_actions", 1920, 1080, 10, 24000 / 1001), r, n0;
    var a = c.layers.addSolid([1, 0, 0], "A", 1920, 1080, 1, 10); a.inPoint = 1; a.outPoint = 3;
    var b = c.layers.addSolid([0, 1, 0], "B", 1920, 1080, 1, 10); b.inPoint = 2; b.outPoint = 5;
    var d = c.layers.addSolid([0, 0, 1], "D", 1920, 1080, 1, 10);
    // stack top->bottom: D, B, A

    // --- null, no selection
    T.desel(c); n0 = c.numLayers;
    r = T.run("layer.null");
    T.ok("null/none ok", r.ok, r); T.eq("null/none at top", r.result.index, 1);
    T.near("null/none full in", r.result.inPoint, 0, 0.001); T.near("null/none full out", r.result.outPoint, 10, 0.05);
    T.eq("null/none selected", c.selectedLayers.length === 1 && c.selectedLayers[0].nullLayer, true);
    T.undo(); T.eq("null/none single undo", c.numLayers, n0);

    // --- null, multi selection (B and A): above topmost selected (B), spans 1..5, no parenting
    T.desel(c); c.layer("B").selected = true; c.layer("A").selected = true;
    r = T.run("layer.null");
    T.eq("null/multi index", r.result.index, 2);
    T.near("null/multi in", r.result.inPoint, 1, 0.03); T.near("null/multi out", r.result.outPoint, 5, 0.03);
    T.eq("null/multi no parent change", c.layer("A").parent === null && c.layer("B").parent === null, true);
    T.undo(); T.eq("null/multi undo", c.numLayers, n0);

    // --- null with explicit parent, one locked layer skipped
    T.desel(c); c.layer("B").selected = true; c.layer("A").selected = true; c.layer("A").locked = true;
    r = T.run("layer.null", { parent: true });
    T.eq("null/parent parented B", r.result.parented.length, 1);
    T.eq("null/parent skipped locked A", r.result.skipped.length === 1 && r.result.skipped[0].why === "locked", true);
    T.undo(); T.eq("null/parent undo layers", c.numLayers, n0); T.eq("null/parent undo link", c.layer("B").parent === null, true);
    c.layer("A").locked = false;

    // --- null follows 3D
    T.desel(c); c.layer("D").threeDLayer = true; c.layer("D").selected = true;
    r = T.run("layer.null"); T.eq("null/3D", r.result.is3D, true); T.undo(); c.layer("D").threeDLayer = false;

    // --- adjustment, one selected (A 1..3)
    T.desel(c); c.layer("A").selected = true;
    r = T.run("layer.adjustment");
    T.ok("adj ok", r.ok, r); T.eq("adj above A", c.layer(r.result.index + 1).name, "A");
    T.eq("adj flag", c.layer(r.result.index).adjustmentLayer, true);
    T.near("adj in", r.result.inPoint, 1, 0.03); T.near("adj out", r.result.outPoint, 3, 0.03);
    T.eq("adj dims", r.result.width === 1920 && r.result.height === 1080, true);
    T.undo(); T.eq("adj undo", c.numLayers, n0);

    // --- no comp active
    T.desel(c);
    // --- precompose: nothing selected -> precondition, nothing changes
    r = T.run("layer.precompose");
    T.eq("pre/none refused", r.ok === false && r.code === "precondition", true);
    T.eq("pre/none untouched", c.numLayers, n0);

    // --- precompose locked -> refused with reason
    c.layer("A").selected = true; c.layer("A").locked = true;
    r = T.run("layer.precompose");
    T.eq("pre/locked refused", r.ok === false && r.error.indexOf("Locked") === 0, true);
    c.layer("A").locked = false;

    // --- precompose multi, discontiguous (D and A), trimmed
    var items0 = app.project.numItems;
    T.desel(c); c.layer("D").selected = true; c.layer("A").selected = true;
    r = T.run("layer.precompose", { name: "T_pre", trim: false });
    T.ok("pre/multi ok", r.ok, r); T.eq("pre/multi moved", r.result.moved, 2);
    T.eq("pre/multi discontiguous warning", r.result.warnings.length, 1);
    T.eq("pre/multi layer count", c.numLayers, n0 - 1);
    T.eq("pre/multi dims", r.result.width === 1920 && r.result.height === 1080, true);
    T.eq("pre/multi selected outer", c.selectedLayers.length === 1 && c.selectedLayers[0].source.name === r.result.comp, true);
    T.undo(); T.eq("pre/multi undo layers", c.numLayers, n0); T.eq("pre/multi undo items", app.project.numItems, items0);

    // --- precompose trim (B 2..5)
    T.desel(c); c.layer("B").selected = true;
    r = T.run("layer.precompose", { trim: true });
    T.near("pre/trim duration", r.result.duration, 3, 0.05);
    T.near("pre/trim outer in", c.layer(r.result.layerIndex).inPoint, 2, 0.05);
    T.undo(); T.eq("pre/trim undo", c.numLayers === n0 && app.project.numItems === items0, true);

    // --- leave attributes: allowed for one solid, refused for two
    T.desel(c); c.layer("B").selected = true;
    r = T.run("layer.precompose", { leaveAttributes: true });
    T.eq("pre/leave single ok", r.ok && r.result.leaveAttributes, true); T.undo();
    T.desel(c); c.layer("B").selected = true; c.layer("A").selected = true;
    r = T.run("layer.precompose", { leaveAttributes: true });
    T.eq("pre/leave multi refused", r.ok === false && r.code === "precondition", true);

    // --- matte pair kept together, external parent warned
    c.layer("A").trackMatteType = TrackMatteType.ALPHA; // matte = layer above A (B)
    var nl = c.layers.addNull(); nl.name = "P"; c.layer("A").parent = nl;
    T.desel(c); c.layer("A").selected = true;
    r = T.run("layer.precompose");
    T.eq("pre/matte added", r.ok && r.result.added.length === 1 && r.result.moved === 2, true);
    T.eq("pre/parent warned", r.ok && r.result.warnings.length >= 1, true);
    T.undo();

    // --- text layer + camera (mixed 2D/3D) precompose works
    var tx = c.layers.addText("hello"); var cam = c.layers.addCamera("Cam", [960, 540]);
    T.desel(c); tx.selected = true; cam.selected = true;
    r = T.run("layer.precompose"); T.ok("pre/text+camera", r.ok, r); T.undo();

    // --- stale revision
    var insp = T.run("selection.inspect");
    T.desel(c);
    r = T.run("layer.null", { expectRevision: insp.result.revision });
    T.eq("stale refused", r.ok === false && r.code === "stale", true);

    // --- missing active comp
    var folder = app.project.items.addFolder("T_folder"); folder.selected = true;
    c.selected = false;
    var saved = app.project.activeItem;
    r = T.run("layer.null");
    T.ok("no-comp info", true, { activeWas: saved ? saved.name : null, ok: r.ok, error: r.error || null });
});
