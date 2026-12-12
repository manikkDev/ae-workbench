$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Fixed benchmark sequence on a disposable edit: 40 one-click commands (timed in the host), then a 3 s render, repeated.
// Label comes from harness/out/bench_label.txt so the same script is reused across conditions.
T.main("bench_seq", function () {
    var G = AEW_ROOT + "/fixtures/generated", lf = new File(AEW_ROOT + "/harness/out/bench_label.txt"), label = "unlabelled", i, k;
    if (lf.exists) { lf.open("r"); label = lf.read().replace(/\s+$/, ""); lf.close(); }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c = T.comp("T_bench", 1280, 720, 3, 30), L = c.layers.add(clip);
    L.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2").property(1).setValue(12);
    var tx = c.layers.addText("BENCH"); tx.property("ADBE Transform Group").property("ADBE Rotate Z").setValuesAtTimes([0, 3], [0, 180]); tx.motionBlur = true; c.motionBlur = true;
    var cmd = [], render = [];
    for (i = 0; i < 40; i++) { T.desel(c); if (i % 2) L.selected = true; var t0 = new Date().getTime(); var r = AEW.dispatch(i % 4 < 2 ? "layer.null" : "layer.adjustment", ""); cmd.push(new Date().getTime() - t0); app.executeCommand(16); }
    for (k = 0; k < 3; k++) {
        while (app.project.renderQueue.numItems) app.project.renderQueue.item(1).remove();
        var out = new File(G + "/renders/bench_" + k + ".avi"); if (out.exists) out.remove();
        var rq = app.project.renderQueue.items.add(c); rq.outputModule(1).applyTemplate("Lossless"); rq.outputModule(1).file = out;
        var t1 = new Date().getTime(); app.project.renderQueue.render(); render.push((new Date().getTime() - t1) / 1000);
    }
    cmd.sort(function (a, b) { return a - b; });
    T.ok("info: bench", true, { label: label, commandMs: { n: cmd.length, median: cmd[20], p95: cmd[37], max: cmd[39] }, renderSeconds: render, first: "cold", rest: "warm" });
    while (app.project.renderQueue.numItems) app.project.renderQueue.item(1).remove();
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
