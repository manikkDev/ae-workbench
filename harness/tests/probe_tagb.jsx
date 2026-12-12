$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("probe_tagb", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var c = T.comp("P", 1920, 1080, 20, 30), log = [];
    log.push(T.run("markers.apply", { tag: "A", times: [5, 6] }).result);
    log.push(T.run("markers.apply", { tag: "B", times: [3] }).result);
    log.push(T.run("markers.list", {}).result.markers);
    log.push(T.run("markers.apply", { tag: "B", times: [4] }));
    log.push(T.run("markers.list", {}).result.markers);
    T.ok("info: log", true, log);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
