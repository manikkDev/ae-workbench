// Live tests: v2 comp and project commands (aew_comps.jsx, aew_project.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_comps_project", function () {
    var G = AEW_ROOT + "/fixtures/generated", r, before, i;
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    function P(L) { return L.property("ADBE Transform Group").property("ADBE Position"); }
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var wav = app.project.importFile(new ImportOptions(new File(G + "/media/music_a.wav")));
    var png = app.project.importFile(new ImportOptions(new File(G + "/media/seq/bars_0001.png")));
    var inner = app.project.items.addComp("Inner", 1000, 1000, 1, 5, 30), deep = app.project.items.addComp("Deep", 500, 500, 1, 5, 30);
    inner.layers.add(deep);
    var c = T.comp("Main", 1000, 1000, 10, 30), F = c.layers.add(clip); F.name = "F"; var IL = c.layers.add(inner);
    var top = app.project.items.addComp("Top", 1000, 1000, 1, 10, 30); top.layers.add(c); c.openInViewer();

    // ---- comp.tree / comp.list / comp.open
    r = T.run("comp.tree", {});
    T.eq("tree: parent Top, child Inner > Deep", r.ok && r.result.parents.length === 1 && r.result.parents[0].name === "Top" && r.result.children.length === 1 && r.result.children[0].name === "Inner" && r.result.children[0].children[0].name === "Deep", true);
    r = T.run("comp.list", { filter: "e" });
    var names = []; if (r.ok) for (i = 0; i < r.result.comps.length; i++) names.push(r.result.comps[i].name + ":" + r.result.comps[i].usedIn + ":" + r.result.comps[i].layers);
    T.eq("list filter 'e': Inner (used 1, 1 layer), Deep (used 1, 0 layers)", names.sort().join(","), "Deep:1:0,Inner:1:1");
    r = T.run("comp.open", { id: inner.id }); T.eq("comp.open makes it the active comp", r.ok && app.project.activeItem.id === inner.id, true);
    refuse("comp.open bad id", "comp.open", { id: 999999 });
    c.openInViewer();

    // ---- comp.new
    var n0 = app.project.numItems;
    r = T.run("comp.new", { preset: "vertical1080", duration: 15 });
    var nc = r.ok ? app.project.itemByID(r.result.id) : null;
    T.eq("comp.new vertical1080: 1080x1920 30 fps 15 s, opened", nc && nc.width === 1080 && nc.height === 1920 && nc.frameRate === 30 && nc.duration === 15 && app.project.activeItem.id === nc.id, true);
    T.undo(); T.eq("comp.new undo", app.project.numItems, n0);
    r = T.run("comp.new", { preset: "custom", width: 640, height: 480, fps: 24, name: "Custom" }); T.eq("comp.new custom", r.ok && r.result.width === 640 && r.result.fps === 24 && r.result.name === "Custom", true); T.undo();
    refuse("comp.new custom without size", "comp.new", { preset: "custom" });
    c.openInViewer();

    // ---- comp.settings
    var S = c.layers.addSolid([1, 0, 0], "S", 200, 100, 1, 10); P(S).setValue([500, 400]);
    var LK = c.layers.addSolid([1, 1, 1], "LK", 10, 10, 1, 10); LK.locked = true;
    r = T.run("comp.settings", { width: 1200, recenter: true });
    T.eq("settings width 1200 recenter: layers shift by 100 (locked too, then relocked)", r.ok && c.width === 1200 && P(S).value[0] === 600 && P(S).value[1] === 400 && P(LK).value[0] === 600 && LK.locked === true, true);
    T.undo(); T.eq("settings undo", c.width === 1000 && P(S).value[0] === 500, true);
    r = T.run("comp.settings", { fps: 25, duration: 8 }); T.eq("settings fps/duration only", r.ok && c.frameRate === 25 && c.duration === 8 && c.width === 1000 && P(S).value[0] === 500, true); T.undo();
    T.eq("settings fps undo", c.frameRate === 30 && c.duration === 10, true);
    refuse("settings nothing given", "comp.settings", {});

    // ---- comp.trimToWorkArea
    c.workAreaStart = 2; c.workAreaDuration = 3;
    c.markerProperty.setValueAtTime(0.5, new MarkerValue("early")); c.markerProperty.setValueAtTime(3, new MarkerValue("keep"));
    r = T.run("comp.trimToWorkArea", {});
    T.eq("trim: duration 3, layers slid 2 s earlier (locked too), marker at 1, early marker dropped", r.ok && Math.abs(c.duration - 3) < 1e-6 && Math.abs(S.startTime + 2) < 1e-6 && Math.abs(LK.startTime + 2) < 1e-6 && c.markerProperty.numKeys === 1 && Math.abs(c.markerProperty.keyTime(1) - 1) < 1e-6, true);
    T.undo(); T.eq("trim undo", c.duration === 10 && S.startTime === 0 && c.markerProperty.numKeys === 2 && c.workAreaStart === 2, true);
    c.workAreaStart = 0; c.workAreaDuration = 10;
    refuse("trim with a full work area", "comp.trimToWorkArea", {});
    while (c.markerProperty.numKeys) c.markerProperty.removeKey(1);

    // ---- comp.cropToSelection
    T.desel(c); S.selected = true;
    r = T.run("comp.cropToSelection", { margin: 10 });
    T.eq("crop: 220x120 around S, S moved to (110, 60)", r.ok && c.width === 220 && c.height === 120 && P(S).value[0] === 110 && P(S).value[1] === 60, true);
    T.eq("crop: locked layer shifted too and relocked", P(LK).value[0] === 500 - 390 && LK.locked === true, true);
    T.undo(); T.eq("crop undo", c.width === 1000 && P(S).value[0] === 500, true);
    T.desel(c);
    refuse("crop with nothing selected", "comp.cropToSelection", {});

    // ---- comp.duplicate
    n0 = app.project.numItems;
    r = T.run("comp.duplicate", {}); var dc = r.ok ? app.project.itemByID(r.result.id) : null;
    T.eq("duplicate: same layers", dc && dc.numLayers === c.numLayers && dc.id !== c.id, true);
    T.undo(); T.eq("duplicate undo", app.project.numItems, n0);

    // ---- comp.saveFrame / context.frame
    var fp = G + "/review/v2_frame.png", f = new File(fp); if (f.exists) f.remove();
    r = T.run("comp.saveFrame", { path: fp });
    T.eq("saveFrame: PNG written at comp size", r.ok && new File(fp).exists && r.result.width === 1000 && r.result.height === 1000, true);
    refuse("saveFrame to a missing folder", "comp.saveFrame", { path: G + "/no_such_dir/x.png" });
    var rf0 = c.resolutionFactor.toString(); var cp = G + "/review/v2_context.png";
    R.user("user step", function () { c.layers.addNull().name = "USERNULL"; });
    r = T.run("context.frame", { maxWidth: 480, path: cp });
    T.ok("context.frame ok", r.ok, r);
    T.eq("context.frame: full-size PNG written, comp resolution untouched", r.ok && r.result.width === 1000 && new File(cp).exists && c.resolutionFactor.toString() === rf0, true);
    T.undo(); var hasUser = false; for (i = 1; i <= c.numLayers; i++) if (c.layer(i).name === "USERNULL") hasUser = true;
    T.eq("context.frame is not an undo step (next undo removes the user's step)", hasUser, false);
    try { new File(fp).remove(); new File(cp).remove(); } catch (e) {}

    // ---- fx.removeAll / fx.copyTo
    var fxp = S.property("ADBE Effect Parade"), gb = fxp.addProperty("ADBE Gaussian Blur 2"); gb.property(1).setValuesAtTimes([0, 1], [0, 10]);
    gb.property(1).setTemporalEaseAtKey(1, gb.property(1).keyInTemporalEase(1), [new KeyframeEase(0, 70)]);
    var fl = fxp.addProperty("ADBE Fill"); fl.property("ADBE Fill-0002").setValue([0, 0.5, 1, 1]); fl.property("ADBE Fill-0005").expression = "50"; fl.enabled = false; fl.name = "My fill";
    var T2 = c.layers.addSolid([0, 1, 0], "T2", 50, 50, 1, 10);
    LK.locked = true; T.desel(c); S.selected = true; T2.selected = true; LK.selected = true; // S is topmost selected? ensure order
    S.moveToBeginning();
    r = T.run("fx.copyTo", {});
    T.ok("fx.copyTo ok", r.ok, r);
    var t2 = T2.property("ADBE Effect Parade");
    T.eq("copyTo: two effects with name, enabled state", t2.numProperties === 2 && t2.property(2).name === "My fill" && t2.property(2).enabled === false, true);
    T.eq("copyTo: keys and ease copied", t2.property(1).property(1).numKeys === 2 && t2.property(1).property(1).keyValue(2) === 10 && Math.abs(t2.property(1).property(1).keyOutTemporalEase(1)[0].influence - 70) < 0.01, true);
    T.eq("copyTo: value and expression copied; locked skipped", Math.abs(t2.property(2).property("ADBE Fill-0002").value[1] - 0.5) < 1e-4 && t2.property(2).property("ADBE Fill-0005").expression === "50" && r.result.skipped.length === 1, true);
    T.undo(); T.eq("copyTo undo", t2.numProperties, 0);
    T.desel(c); T2.selected = true; S.selected = true; T2.moveToBeginning();
    refuse("copyTo from a layer without effects", "fx.copyTo", {});
    T.desel(c); S.selected = true; LK.selected = true;
    r = T.run("fx.removeAll", {});
    T.eq("removeAll: 2 removed, locked skipped", r.ok && fxp.numProperties === 0 && r.result.removed[0].effects === 2 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("removeAll undo", S.property("ADBE Effect Parade").numProperties, 2);
    T.desel(c); T2.selected = true;
    refuse("removeAll without effects", "fx.removeAll", {});

    // ---- project.reveal
    T.desel(c); F.selected = true;
    r = T.run("project.reveal", {}); T.eq("reveal: the footage file", r.ok && r.result.kind === "footage" && r.result.path.indexOf("clip_a.mp4") > 0, true);

    // ---- project.removeUnused
    function item(nm) { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).name === nm) return app.project.item(k); return null; }
    n0 = app.project.numItems; before = R.snap();
    r = T.run("project.removeUnused", {});
    var un = []; if (r.ok) for (i = 0; i < r.result.unused.length; i++) un.push(r.result.unused[i].name);
    T.eq("removeUnused dry run lists wav and png, removes nothing", r.ok && r.result.dryRun === true && un.length === 2 && un.join(",").indexOf("music_a.wav") >= 0 && un.join(",").indexOf("bars_0001.png") >= 0, true);
    R.same("dry run changes nothing", before);
    r = T.run("project.removeUnused", { dryRun: false }); T.eq("removeUnused removes 2", r.ok && r.result.removed === 2 && app.project.numItems === n0 - 2, true);
    T.undo(); T.eq("removeUnused undo", app.project.numItems, n0);

    // ---- project.organize (undo re-creates items: look them up again by name)
    clip = item("clip_a.mp4"); wav = item("music_a.wav"); png = item("bars_0001.png");
    var beforeOrg = R.snap();
    r = T.run("project.organize", {});
    T.ok("organize ok", r.ok, r);
    function folderOf(it) { return it.parentFolder.name; }
    T.eq("organize: Comps/Precomps/Footage/Audio/Images", r.ok && folderOf(top) === "Comps" && folderOf(c) === "Precomps" && folderOf(inner) === "Precomps" && folderOf(clip) === "Footage" && folderOf(wav) === "Audio" && folderOf(png) === "Images", true);
    refuse("organize when everything is in folders", "project.organize", {});
    T.undo(); R.same("organize undo: every item back at the root, folders gone", beforeOrg);

    // ---- project.saveIncrement
    T.desel(c);
    refuse("saveIncrement on an unsaved project", "project.saveIncrement", {});
    var f1 = new File(G + "/ae/v2_inc_v001.aep"), f2 = new File(G + "/ae/v2_inc_v002.aep");
    if (f1.exists) f1.remove(); if (f2.exists) f2.remove();
    app.project.save(f1);
    r = T.run("project.saveIncrement", {});
    T.eq("saveIncrement: _v002 written and now the open project", r.ok && f2.exists && app.project.file.name === "v2_inc_v002.aep", true);
    R.fresh(); try { f1.remove(); f2.remove(); } catch (e2) {}
});
