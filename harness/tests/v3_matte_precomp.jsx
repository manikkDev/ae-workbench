$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Matte on a precomp layer: chunked frame render, then attach to the precomp layer (also after it moved).
T.main("v3_matte_precomp", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var pc = app.project.items.addComp("Inner", 640, 360, 1, 4, 30);
    var sq = pc.layers.addSolid([1, 0.5, 0], "Square", 120, 120, 1, 4);
    sq.property("ADBE Transform Group").property("ADBE Position").setValuesAtTimes([0, 4], [[60, 180], [580, 180]]);
    var c = T.comp("Main", 640, 360, 6, 30), other = c.layers.addSolid([0.1, 0.1, 0.1], "BG", 640, 360, 1, 6);
    var L = c.layers.add(pc); L.startTime = 1; L.inPoint = 2; L.outPoint = 3; // shows precomp seconds 1..2 = frames 30..59
    T.desel(c); L.selected = true;
    var r = T.run("matte.renderPrecomp", {});
    T.eq("info", r.ok && r.result.compId === pc.id && r.result.total === 120 && r.result.fps === 30 && r.result.width === 640, true);
    var dir = Folder.temp.fsName.replace(/\\/g, "/") + "/aew_mp_" + (new Date()).getTime(), from = 30, calls = 0, names = [];
    while (from <= 59) { r = T.run("matte.renderPrecomp", { layerIndex: L.index, from: from, to: 59, dir: dir }); if (!r.ok) break; T.eq("chunk of at most 6 (" + r.result.from + "-" + r.result.to + ")", r.result.to - r.result.from <= 5, true); from = r.result.to + 1; calls++; names = names.concat(r.result.files); }
    T.eq("30 frame files in " + calls + " calls, named by precomp frame", r.ok && names.length === 30 && /f_000030\.png$/.test(names[0]) && /f_000059\.png$/.test(names[29]), true);
    var proj0 = app.project.numItems;
    T.eq("render changes nothing in the project", app.project.numItems === proj0 && c.numLayers === 2, true);
    T.eq("footage layer refused", T.run("matte.renderPrecomp", { layerIndex: other.index }).ok === false, true);
    // matte frames: reuse the rendered PNGs as a stand-in sequence; source frame 30 is file frame 0 of the packed video
    other.moveToBeginning(); // L is now index 2: attach must re-find it by its precomp id
    r = T.run("matte.attach", { layerIndex: 1, expectSource: "comp:" + pc.id, firstFile: AEW_ROOT + "/fixtures/generated/media/seq/bars_0001.png", fps: 30, sourceStart: 30 / 30, label: "binary" });
    var M = c.layer(L.index - 1);
    T.eq("attached above the precomp layer after it moved", r.ok && r.result.attachedTo === "Inner" && L.trackMatteType === TrackMatteType.ALPHA && M.name.indexOf("Matte - Inner") === 0, true);
    T.eq("matte starts where precomp frame 30 plays (t = 2 s)", Math.abs(M.startTime - 2) < 1e-6 && Math.abs(M.inPoint - 2) < 1e-6, true);
    app.executeCommand(16);
    T.ok("one undo removes it", L.trackMatteType === TrackMatteType.NO_TRACK_MATTE && c.numLayers === 2, { matte: String(L.trackMatteType), layers: c.numLayers, items: app.project.numItems });
});
