$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("t_shelf_a", function () {
    var G = AEW_ROOT + "/fixtures/generated", r, i;
    function rm(folder) { if (!folder.exists) return; var fs = folder.getFiles(), k; for (k = 0; k < fs.length; k++) { if (fs[k] instanceof Folder) rm(fs[k]); else fs[k].remove(); } folder.remove(); }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject(); // release media before deleting old packages
    rm(new Folder(G + "/shelf")); rm(new Folder(G + "/shelf_moved")); (new Folder(G + "/shelf")).create(); (new Folder(G + "/ae")).create();

    // ---------- donor project
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var io = new ImportOptions(new File(G + "/media/seq/bars_0001.png")); io.sequence = true;
    var seq = app.project.importFile(io);
    var inner = T.comp("T_Inner", 640, 360, 3, 30); inner.layers.add(seq); inner.layers.addText("INNER");
    var title = T.comp("T_Title", 1920, 1080, 3, 30); title.layers.add(clip); title.layers.add(inner);
    var tx = title.layers.addText("TITLE"); tx.name = "title text"; tx.inPoint = 0.5; tx.outPoint = 2.5;
    T.comp("T_Unrelated", 320, 240, 1, 30).layers.addSolid([1, 0, 0], "u", 320, 240, 1, 1);
    var donorFile = new File(G + "/ae/donor.aep"); app.project.save(donorFile);
    var items0 = app.project.numItems, mod0 = donorFile.modified.getTime();

    r = T.run("shelf.capture", { mode: "comps", compIds: [title.id], dest: G + "/shelf/pkg_comps", portable: true, name: "Title pack" });
    T.ok("capture comps ok", r.ok, r);
    T.eq("capture found 2 comps", r.result.comps.length, 2);
    T.eq("capture found 2 footage", r.result.footage.length, 2);
    T.eq("portable media copied", (new File(G + "/shelf/pkg_comps/" + r.result.footage[0].rel)).exists && (new File(G + "/shelf/pkg_comps/" + r.result.footage[1].rel)).exists, true);
    T.eq("whole sequence copied", (new Folder(G + "/shelf/pkg_comps/media")).getFiles().length === 2 && (new File(G + "/shelf/pkg_comps/project.aep")).exists, true);
    T.eq("no partial folder left", (new Folder(G + "/shelf/pkg_comps.partial")).exists, false);
    T.eq("source project unchanged", app.project.numItems === items0 && donorFile.modified.getTime() === mod0, true);
    r = T.run("shelf.capture", { mode: "comps", compIds: [title.id], dest: G + "/shelf/pkg_comps" });
    T.eq("existing package not overwritten", r.ok === false && r.code === "precondition", true);

    title.openInViewer(); T.desel(title); title.layer("title text").selected = true; title.layer("T_Inner").selected = true;
    r = T.run("shelf.capture", { mode: "layers", dest: G + "/shelf/pkg_layers", portable: false, name: "Title layers" });
    T.eq("capture layers ok", r.ok && r.result.layers.length === 2 && r.result.footage[0].rel === null, true);
    T.eq("selection preserved after capture", title.selectedLayers.length, 2);

    title.layers.addSolid([0, 0, 0], "dirtying", 10, 10, 1, 1);
    r = T.run("shelf.capture", { mode: "comps", compIds: [title.id], dest: G + "/shelf/pkg_lastsaved" });
    T.eq("unsaved edits: copy is labelled last-saved", r.ok && r.result.snapshot.indexOf("last saved") === 0, true);
    T.ok("info: dirty/revision api", true, { dirty: typeof app.project.dirty, revision: typeof app.project.revision });
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();

    // ---------- unrelated destination with a colliding comp name
    var clash = T.comp("T_Inner", 100, 100, 1, 24); clash.layers.addSolid([0, 1, 0], "mine", 100, 100, 1, 1);
    var dest = T.comp("T_Dest", 1080, 1920, 10, 60);
    app.project.save(new File(G + "/ae/dest.aep"));
    var d0 = app.project.numItems;
    r = T.run("shelf.check", { pkg: G + "/shelf/pkg_comps" });
    T.eq("check reports collision", r.ok && r.result.nameCollisions.length === 1 && r.result.nameCollisions[0] === "T_Inner", true);
    T.eq("check reports fps and size difference", r.result.differences.length, 2);
    T.eq("check: no missing effects/media", r.result.missingEffects.length === 0 && r.result.missingMedia.length === 0, true);
    r = T.run("shelf.check", { pkg: G + "/shelf/nope" });
    T.eq("missing package refused", r.ok === false && r.code === "precondition", true);

    r = T.run("shelf.paste", { pkg: G + "/shelf/pkg_comps" });
    T.ok("paste comps ok", r.ok, r);
    var pasted = app.project.itemByID(r.result.rootIds[0]);
    T.eq("pasted root is T_Title", pasted.name, "T_Title");
    T.eq("collision renamed", r.result.renamed.length === 1 && r.result.renamed[0].to === "T_Inner 2", true);
    T.eq("pasted title uses its own inner comp", pasted.layer(2).source.name === "T_Inner 2" && pasted.layer(2).source.id !== clash.id, true);
    T.eq("my own T_Inner untouched", clash.numLayers === 1 && clash.layer(1).name === "mine", true);
    var hasUnrelated = false, missing = 0; for (i = 1; i <= app.project.numItems; i++) { if (app.project.item(i).name === "T_Unrelated") hasUnrelated = true; if (app.project.item(i) instanceof FootageItem && app.project.item(i).footageMissing) missing++; }
    T.eq("unrelated comp pruned", hasUnrelated, false); T.eq("no missing footage", missing, 0);
    T.eq("media relinked to package", r.result.mediaRelinked, 2);
    T.eq("layer order kept", pasted.layer(1).name === "title text" && pasted.layer(3).name.indexOf("clip_a") === 0, true);
    T.near("relative timing kept", pasted.layer(1).inPoint, 0.5, 0.001);
    var td = pasted.layer(1).property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.text = "TODAY"; td.setValue(v);
    T.eq("pasted text editable", td.value.text, "TODAY"); T.undo();
    var r2 = T.run("shelf.removePaste", r.result);
    T.eq("remove paste restores item count", r2.ok && app.project.numItems === d0, true);
    T.eq("remove paste left my T_Inner alone", clash.numLayers, 1);
    dest.openInViewer(); dest.time = 2.0;
    r = T.run("shelf.paste", { pkg: G + "/shelf/pkg_layers", at: "playhead" });
    T.ok("paste layers ok", r.ok, r);
    T.eq("2 layers pasted in order", dest.numLayers === 2 && dest.layer(1).name === "title text" && dest.layer(2).name.indexOf("T_Inner") === 0, true);
    T.near("paste at playhead: earliest layer starts at 2.0", dest.layer(2).inPoint, 2.0, 0.001);
    T.near("relative offset kept", dest.layer(1).inPoint, 2.5, 0.001);
    T.eq("donor root comp not left behind", (function () { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).name === "T_Title") return true; return false; })(), false);
    r2 = T.run("shelf.removePaste", r.result);
    T.eq("remove layer paste", r2.ok && r2.result.removedLayers === 2 && dest.numLayers === 0 && app.project.numItems === d0, true);
    T.undo(); T.eq("remove paste is itself undoable", dest.numLayers, 2); T.run("shelf.removePaste", r.result);
    r = T.run("shelf.paste", { pkg: G + "/shelf/pkg_layers", at: "original" });
    T.near("paste at original timing", dest.layer(1).inPoint, 0.5, 0.001);
    r = T.run("shelf.paste", { pkg: G + "/shelf/pkg_comps" });
    T.eq("second paste of same pack renames again", r.ok && r.result.renamed.length >= 1, true);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
