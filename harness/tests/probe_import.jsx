$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("probe_import", function () {
    var G = AEW_ROOT + "/fixtures/generated", log = [], files = [G + "/shelf_moved/pkg_comps/media/0/clip_c.mp4", G + "/shelf_moved/pkg_comps/media/9/clip_a.mp4", G + "/shelf_moved/pkg_comps/media/0/clip_a.mp4"], i;
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    for (i = 0; i < files.length; i++) { var f = new File(files[i]); if (!f.exists) { log.push("absent " + files[i]); continue; } try { var it = app.project.importFile(new ImportOptions(f)); log.push("OK " + files[i].split("generated")[1] + " dur=" + it.duration); } catch (e) { log.push("FAIL " + files[i].split("generated")[1] + ": " + e.message); } }
    T.ok("info: log", true, log);
});
