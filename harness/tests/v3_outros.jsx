// Live tests: "My outros" (aew_templates.jsx outro.resolve / outro.place on top of shelf.capture / shelf.paste and
// previews.renderComp). Saves a fixture outro (with a nested comp) from a disposable saved project, then adds it to
// another comp in a fresh project: timing, extend, playhead, replace, undo and Remove this paste.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v3_outros", function () {
    var G = new Folder(AEW_ROOT + "/fixtures/generated/outros"), lib = AEW_ROOT + "/harness/out/outro_lib", r, i;
    if (!G.exists) G.create();
    function rmrf(f) { if (!f.exists) return; var a = f.getFiles(); for (var k = 0; k < a.length; k++) { if (a[k] instanceof Folder) rmrf(a[k]); else a[k].remove(); } f.remove(); }
    function exists(id) { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).id === id) return true; return false; }
    function byName(n) { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).name === n) return app.project.item(k); return null; }

    // ---- the outro in its own (saved, disposable) project
    var inner = app.project.items.addComp("Outro inner", 1920, 1080, 1, 5, 30);
    inner.layers.addSolid([0.9, 0.3, 0.2], "logo solid", 400, 400, 1, 5);
    var o = app.project.items.addComp("Outro A", 1920, 1080, 1, 5, 30);
    o.layers.add(inner); o.layers.addText("THANKS").name = "Thanks";
    o.layers.addSolid([0.05, 0.05, 0.1], "bg", 1920, 1080, 1, 5).moveToEnd();
    var other = app.project.items.addComp("Not the outro", 640, 360, 1, 3, 30);
    app.project.save(new File(G.fsName + "/outro_src.aep"));
    other.openInViewer();
    for (i = 1; i <= app.project.numItems; i++) app.project.item(i).selected = false;
    o.selected = true;
    r = T.run("outro.resolve", {});
    T.ok("resolve: the comp selected in the Project panel wins over the open comp", r.ok && r.result.id === o.id && r.result.duration === 5 && r.result.fps === 30, r.ok ? r.result : r);
    inner.selected = true;
    r = T.run("outro.resolve", {}); T.eq("resolve refuses two selected comps", r.ok === false && r.code === "precondition", true);
    inner.selected = false;

    var dest = new Folder(lib + "/test-outro"); rmrf(dest); rmrf(new Folder(dest.fsName + ".partial")); new Folder(lib).create();
    r = T.run("shelf.capture", { mode: "comps", compIds: [o.id], dest: dest.fsName.replace(/\\/g, "/"), name: "Outro A" });
    T.ok("saved to the library with its nested comp", r.ok && r.result.comps.length === 2 && r.result.roots[0].name === "Outro A", r.ok ? r.result.comps : r);
    var snapA = R.snap();
    r = T.run("previews.renderComp", { compId: o.id, outDir: dest.fsName.replace(/\\/g, "/") + "/frames", frames: 10, width: 384 });
    T.ok("preview frames rendered from the outro (5 s / 10 frames, 2 fps sampling)", r.ok && r.result.frames === 10 && Math.abs(r.result.step - 0.5) < 1e-6, r.ok ? r.result : r);
    T.ok("rendering the preview did not change the project", R.snap() === snapA, R.diff(snapA, R.snap()));

    // ---- reuse in another project
    R.fresh();
    var c = T.comp("Edit", 1920, 1080, 10, 30);
    c.layers.addSolid([0.3, 0.3, 0.3], "clip", 1920, 1080, 1, 6);
    var off = c.layers.addSolid([0.3, 0.3, 0.3], "disabled", 1920, 1080, 1, 9); off.enabled = false;
    c.openInViewer();
    var pkg = dest.fsName.replace(/\\/g, "/");
    r = T.run("shelf.check", { pkg: pkg }); T.ok("check: can paste", r.ok && r.result.canPaste && !r.result.missingEffects.length, r.ok ? r.result : r);
    var p1 = T.run("shelf.paste", { pkg: pkg, asNewComp: false }), root1 = p1.ok ? p1.result.rootIds[0] : 0;
    var oc = root1 ? app.project.itemByID(root1) : null;
    T.ok("paste brings Outro A and its nested comp", p1.ok && oc && oc.name === "Outro A" && oc.numLayers === 3 && byName("Outro inner") !== null, p1.ok ? p1.result : p1);
    c.openInViewer();
    var items0 = app.project.numItems;
    r = T.run("outro.place", { rootId: root1, targetCompId: c.id, at: "end", extend: false });
    T.ok("placed at 6 s (end of the last visible layer; the disabled one ignored), on top, comp not extended, 1 s cut off reported",
         r.ok && r.result.startTime === 6 && c.layer(1).source.id === root1 && c.duration === 10 && r.result.cutOffSeconds === 1, r.ok ? r.result : r);
    T.undo(); T.ok("one Undo removes the placement only (import stays: shelf rule)", c.numLayers === 2 && app.project.numItems === items0, { layers: c.numLayers, items: app.project.numItems });
    r = T.run("outro.place", { rootId: root1, targetCompId: c.id, at: "end", extend: true });
    T.ok("extend ticked: comp grows to 11 s", r.ok && c.duration === 11 && r.result.extendedTo === 11 && r.result.cutOffSeconds === 0, r.ok ? r.result : r);
    T.undo(); T.ok("Undo restores 10 s and removes the layer", c.duration === 10 && c.numLayers === 2, c.duration);
    c.time = 2;
    r = T.run("outro.place", { rootId: root1, targetCompId: c.id, at: "playhead" });
    T.ok("at playhead: starts at 2 s", r.ok && r.result.startTime === 2, r.ok ? r.result : r);
    T.undo();
    r = T.run("outro.place", { rootId: root1, targetCompId: c.id, at: "end" });

    // ---- replace with a second paste of the same package
    var p2 = T.run("shelf.paste", { pkg: pkg, asNewComp: false }), root2 = p2.ok ? p2.result.rootIds[0] : 0;
    T.ok("second paste renamed (name clash) and distinct", p2.ok && root2 !== root1 && p2.result.renamed.length >= 1, p2.ok ? p2.result.renamed : p2);
    c.openInViewer();
    r = T.run("outro.place", { rootId: root2, targetCompId: c.id, at: "end", replaceSourceIds: [root1] });
    T.ok("replace: old outro layer swapped for the new one at the same start", r.ok && r.result.replaced === 1 && c.numLayers === 3 && c.layer(1).source.id === root2 && c.layer(1).startTime === 6, r.ok ? r.result : r);

    // ---- Remove this paste (receipts as the panel keeps them)
    r = T.run("shelf.removePaste", { folderId: p1.result.folderId, itemIds: p1.result.itemIds, targetCompId: null, pastedLayerInfo: [] });
    T.ok("old paste removed once nothing uses it", r.ok && r.result.removedItems >= 2 && !exists(root1), r.ok ? r.result : r);
    var info2 = [{ name: c.layer(1).name, inPoint: c.layer(1).inPoint, sourceless: false }];
    r = T.run("shelf.removePaste", { folderId: p2.result.folderId, itemIds: p2.result.itemIds, targetCompId: c.id, pastedLayerInfo: info2 });
    T.ok("Remove this paste: outro layer and its comps gone, editor's layers kept", r.ok && r.result.removedLayers === 1 && c.numLayers === 2 && c.layer(1).name === "disabled" && c.layer(2).name === "clip", r.ok ? r.result : r);

    // ---- refusals
    var before = R.snap();
    r = T.run("outro.place", { rootId: 999999, targetCompId: c.id }); T.eq("missing outro comp refused", r.ok === false && r.code === "precondition", true);
    r = T.run("outro.place", { rootId: c.id, targetCompId: c.id }); T.eq("placing a comp into itself refused", r.ok === false && r.code === "precondition", true);
    T.ok("refusals change nothing", R.snap() === before, R.diff(before, R.snap()));
    rmrf(dest);
});
