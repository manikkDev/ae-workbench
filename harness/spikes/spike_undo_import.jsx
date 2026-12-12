$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("spike_undo_import", function () {
    var G = AEW_ROOT + "/fixtures/generated", log = [], i;
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var c = T.comp("T_Dest", 1080, 1920, 10, 60);
    log.push("start " + app.project.numItems);
    var r = T.run("shelf.paste", { pkg: G + "/shelf/pkg_comps" });
    log.push("pasted ok=" + r.ok + " items " + app.project.numItems);
    for (i = 0; i < 4; i++) { try { app.executeCommand(16); } catch (e) { log.push("undo threw " + e); } log.push("undo" + (i + 1) + " items " + app.project.numItems); }
    // plain import with no grouping at all
    var f = app.project.importFile(new ImportOptions(new File(G + "/shelf/pkg_comps/project.aep")));
    log.push("raw import items " + app.project.numItems);
    app.executeCommand(16); log.push("raw undo1 items " + app.project.numItems);
    T.ok("info: log", true, log);
});
