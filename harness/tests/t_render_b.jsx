$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// After the package was moved, the original media hidden and AE restarted: paste twice into an unrelated project and render.
T.main("t_render_b", function () {
    var G = AEW_ROOT + "/fixtures/generated", R = new Folder(G + "/renders"), i;
    function png(comp, t, name) { var f = new File(R.fsName + "/" + name + ".png"); if (f.exists) f.remove(); comp.saveFrameToPng(t, f); }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    T.eq("original media really is hidden", (new File(G + "/media/clip_a.mp4")).exists, false);
    var clash = T.comp("T_Title", 100, 100, 1, 24); clash.layers.addSolid([0, 1, 0], "mine", 100, 100, 1, 1); // colliding ROOT name this time
    T.comp("T_Other", 1080, 1920, 10, 60);
    var c1 = T.run("shelf.check", { pkg: G + "/shelf_moved/pkg_comps" });
    T.eq("check: nothing missing from the moved package", c1.ok && c1.result.missingMedia.length === 0 && c1.result.missingEffects.length === 0, true);
    var p1 = T.run("shelf.paste", { pkg: G + "/shelf_moved/pkg_comps" }); T.ok("paste 1", p1.ok, p1.ok ? null : p1);
    var p2 = T.run("shelf.paste", { pkg: G + "/shelf_moved/pkg_comps" }); T.ok("paste 2", p2.ok, p2.ok ? null : p2);
    var missing = 0, outside = 0; for (i = 1; i <= app.project.numItems; i++) { var it = app.project.item(i); if (it instanceof FootageItem && it.mainSource.file) { if (it.footageMissing) missing++; if (it.mainSource.file.fsName.indexOf("shelf_moved") < 0) outside++; } }
    T.ok("info: relinked through a fresh copy (AE media-index quirk)", true, [p1.result.relinkedViaCopy, p2.result.relinkedViaCopy]);
    T.eq("no offline footage", missing, 0); T.eq("all footage resolves inside the moved package", outside, 0);
    T.eq("both pastes renamed around my T_Title", p1.result.renamed.length >= 1 && p2.result.renamed.length >= 1, true);
    png(app.project.itemByID(p1.result.rootIds[0]), 1, "shelf_paste1"); png(app.project.itemByID(p2.result.rootIds[0]), 1, "shelf_paste2");
    T.eq("my own comp untouched", clash.numLayers === 1 && clash.name === "T_Title", true);
    // project stays open: saveFrameToPng finishes after the script returns (closing here loses the frames)
});
