$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("probe_relink", function () {
    var G = AEW_ROOT + "/fixtures/generated", pk = G + "/shelf_moved/pkg_comps", log = [], i;
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    app.beginSuppressDialogs(); var folder; try { folder = app.project.importFile(new ImportOptions(new File(pk + "/project.aep"))); } finally { app.endSuppressDialogs(false); }
    for (i = 1; i <= app.project.numItems; i++) {
        var it = app.project.item(i); if (!(it instanceof FootageItem) || !it.mainSource.file) continue;
        var seq = /bars_/.test(it.name), local = new File(pk + (seq ? "/media/1/bars_0001.png" : "/media/0/clip_a.mp4"));
        log.push(it.name + " missing=" + it.footageMissing + " localExists=" + local.exists + " path=" + it.mainSource.file.fsName);
        try { if (seq) it.replaceWithSequence(local, false); else it.replace(local); log.push("  replace OK missing=" + it.footageMissing); }
        catch (e) { log.push("  replace FAILED: " + e.message);
            try { var io = new ImportOptions(local); if (seq) io.sequence = true; var ni = app.project.importFile(io); log.push("  fresh import OK " + ni.name); } catch (e2) { log.push("  fresh import FAILED: " + e2.message); } }
    }
    T.ok("info: log", true, log);
});
