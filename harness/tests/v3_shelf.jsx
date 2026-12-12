// Live tests: shelf v3 (aew_shelf.jsx): three comps at once, "timeline" mode (every layer of the open comp) pasted into
// another comp at original times, at the playhead, or as a new comp. Saves only under fixtures/generated/v3shelf.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v3_shelf", function () {
    var G = AEW_ROOT + "/fixtures/generated", W = G + "/v3shelf", r, i;
    function rm(folder) { if (!folder.exists) return; var fs = folder.getFiles(), k; for (k = 0; k < fs.length; k++) { if (fs[k] instanceof Folder) rm(fs[k]); else fs[k].remove(); } folder.remove(); }
    rm(new Folder(W)); new Folder(W).create();
    function item(name) { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).name === name) return app.project.item(k); return null; }

    // ---------- donor: three unrelated comps (one nests a fourth) and an edit comp
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var N1 = T.comp("V3_Nested", 640, 360, 4, 30); N1.layers.addText("NESTED");
    var C1 = T.comp("V3_One", 1920, 1080, 4, 30); C1.layers.add(N1);
    var C2 = T.comp("V3_Two", 1080, 1920, 5, 30); C2.layers.add(clip);
    var C3 = T.comp("V3_Three", 1080, 1080, 6, 25); C3.layers.addSolid([1, 0, 0], "red", 1080, 1080, 1, 6);
    var E = T.comp("V3_Edit", 1280, 720, 8, 24);
    var bg = E.layers.addSolid([0.1, 0.1, 0.2], "bg", 1280, 720, 1, 8);
    var F = E.layers.add(clip); F.startTime = 1; F.name = "shot";
    var ctrl = E.layers.addNull(8); ctrl.name = "Ctrl"; ctrl.property("ADBE Transform Group").property("ADBE Position").setValuesAtTimes([0, 2], [[200, 200], [900, 400]]);
    var title = E.layers.addText("TITLE"); title.name = "Title"; title.inPoint = 0.5; title.outPoint = 6;
    title.parent = ctrl; title.property("ADBE Transform Group").property("ADBE Position").setValue([50, 20]);
    title.property("ADBE Transform Group").property("ADBE Opacity").expression = 'thisComp.layer("Ctrl").transform.opacity';
    var matte = E.layers.addShape(); matte.name = "matte"; matte.property("ADBE Root Vectors Group").addProperty("ADBE Vector Shape - Rect"); matte.property("ADBE Root Vectors Group").addProperty("ADBE Vector Graphic - Fill");
    var N1L = E.layers.add(N1); N1L.name = "nested"; N1L.moveAfter(matte); N1L.trackMatteType = TrackMatteType.ALPHA; N1L.startTime = 2;
    bg.locked = true;
    var names = [], ins = [], n = E.numLayers;
    for (i = 1; i <= n; i++) { names.push(E.layer(i).name); ins.push(E.layer(i).inPoint); }
    var empty = T.comp("V3_Empty", 100, 100, 1, 30);
    app.project.save(new File(W + "/donor.aep"));

    // ---------- three comps at once (Project panel selection)
    for (i = 1; i <= app.project.numItems; i++) app.project.item(i).selected = false;
    C1.selected = true; C2.selected = true; C3.selected = true;
    r = T.run("shelf.capture", { mode: "comps", dest: W + "/pkg_three", name: "Three comps", saveFirst: false });
    T.ok("capture three comps ok", r.ok, r);
    T.ok("three roots, nested comp followed (4 comps), clip and solid listed", r.ok && r.result.roots.length === 3 && r.result.comps.length === 4 && r.result.footage.length === 2, r.ok ? { roots: r.result.roots, comps: r.result.comps.length, footage: r.result.footage.length } : r);
    T.ok("manifest says mode, date and size for the list", r.ok && r.result.mode === "comps" && !!r.result.created && r.result.bytes > 0, null);

    // ---------- whole timeline: every layer, only one selected
    E.openInViewer(); T.desel(E); E.layer("Title").selected = true;
    r = T.run("shelf.capture", { mode: "timeline", dest: W + "/pkg_timeline", name: "Edit timeline", saveFirst: false });
    T.ok("capture timeline ok", r.ok, r);
    T.ok("timeline: all " + n + " layers listed in stack order (selection ignored), parent recorded", r.ok && r.result.mode === "timeline" && r.result.layers.length === n && r.result.layers[0].name === names[0] && r.result.layers[n - 1].name === "bg" && r.result.layers[title.index - 1].parent === ctrl.index, r.ok ? r.result.layers : r);
    T.eq("timeline: selection untouched", E.selectedLayers.length, 1);
    empty.openInViewer();
    r = T.run("shelf.capture", { mode: "timeline", dest: W + "/pkg_empty", saveFirst: false });
    T.ok("timeline of an empty comp refused", r.ok === false && r.code === "precondition" && !(new Folder(W + "/pkg_empty")).exists, r);

    // ---------- destination: unrelated project, a comp with one selected layer of my own
    R.fresh();
    var Tg = T.comp("V3_Target", 1920, 1080, 10, 30), mine = Tg.layers.addSolid([0, 1, 0], "mine", 100, 100, 1, 10); mine.selected = true;
    app.project.save(new File(W + "/dest.aep"));
    var items0 = app.project.numItems;

    r = T.run("shelf.paste", { pkg: W + "/pkg_three" });
    T.ok("paste three comps ok", r.ok, r);
    T.ok("three comps and the nested one arrive", r.ok && r.result.rootIds.length === 3 && item("V3_One") && item("V3_Two") && item("V3_Three") && item("V3_Nested") && item("V3_Edit") === null, r.ok ? r.result.rootIds : r);
    T.ok("remove the three-comp paste", T.run("shelf.removePaste", r.result).ok && app.project.numItems === items0, app.project.numItems);

    Tg.openInViewer();
    r = T.run("shelf.check", { pkg: W + "/pkg_timeline" });
    T.ok("check timeline: needs a comp, reports size and fps difference", r.ok && r.result.needsComp && r.result.canPaste && r.result.differences.length === 2, r);
    r = T.run("shelf.paste", { pkg: W + "/pkg_timeline" });
    T.ok("paste timeline into the open comp ok", r.ok, r);
    var okOrder = Tg.numLayers === n + 1 && Tg.layer(n + 1).name === "mine", okIn = true;
    for (i = 1; i <= n; i++) { if (Tg.layer(i).name !== names[i - 1]) okOrder = false; if (Math.abs(Tg.layer(i).inPoint - ins[i - 1]) > 1e-4) okIn = false; }
    T.ok("timeline: all layers on top in the same order, my selected layer stays below", okOrder, { layers: Tg.numLayers });
    T.ok("timeline: original times kept", okIn, null);
    var tT = Tg.layer("Title"), tC = Tg.layer("Ctrl");
    T.ok("timeline: Title parented to Ctrl again, local position unchanged", tT.parent === tC && Math.abs(tT.property("ADBE Transform Group").property("ADBE Position").value[0] - 50) < 1e-6, tT.parent ? tT.parent.name : null);
    T.ok("timeline: Ctrl keys and Title expression intact, no expression error", tC.property("ADBE Transform Group").property("ADBE Position").numKeys === 2 && tT.property("ADBE Transform Group").property("ADBE Opacity").expressionError === "" && tT.property("ADBE Transform Group").property("ADBE Opacity").expression.indexOf("Ctrl") > 0, tT.property("ADBE Transform Group").property("ADBE Opacity").expressionError);
    T.ok("timeline: track matte kept (nested under its matte)", Tg.layer("nested").trackMatteType === TrackMatteType.ALPHA && Tg.layer("nested").index === Tg.layer("matte").index + 1, null);
    T.ok("timeline: donor comp not left behind, nested comp kept", item("V3_Edit") === null && item("V3_Nested") !== null && r.result.parentsNotCopied.length === 0, null);
    var rp = T.run("shelf.removePaste", r.result);
    T.ok("remove timeline paste: only mine left, items back", rp.ok && rp.result.removedLayers === n && Tg.numLayers === 1 && app.project.numItems === items0, rp);

    Tg.time = 3;
    r = T.run("shelf.paste", { pkg: W + "/pkg_timeline", at: "playhead" });
    var minIn = 1e9; for (i = 1; i <= n; i++) minIn = Math.min(minIn, Tg.layer(i).inPoint);
    T.ok("timeline at playhead: earliest layer starts at 3 s, offsets kept", r.ok && Math.abs(minIn - 3) < 1e-4 && Math.abs(Tg.layer("Title").inPoint - (3 + 0.5)) < 1e-4, minIn);
    T.run("shelf.removePaste", r.result);

    r = T.run("shelf.paste", { pkg: W + "/pkg_timeline", asNewComp: true });
    T.ok("paste timeline as a new comp ok", r.ok, r);
    var nc = r.ok ? app.project.itemByID(r.result.rootIds[0]) : null;
    T.ok("new comp has the source settings and every layer, my comp untouched", nc && nc.width === 1280 && nc.height === 720 && Math.abs(nc.frameRate - 24) < 1e-6 && Math.abs(nc.duration - 8) < 1e-6 && nc.numLayers === n && Tg.numLayers === 1 && r.result.asNewComp === true, nc ? { name: nc.name, w: nc.width, fps: nc.frameRate, layers: nc.numLayers } : null);
    T.ok("remove new-comp paste", T.run("shelf.removePaste", r.result).ok && app.project.numItems === items0, app.project.numItems);
    R.fresh(); rm(new Folder(W));
});
