$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Withheld-frame test: 30 fps input (every other truth frame) in a 60 fps comp, rendered with each AE interpolation mode.
T.main("retime_render", function () {
    var W = AEW_ROOT + "/worker/cadence/retime_src", G = AEW_ROOT + "/fixtures/generated/renders", modes = ["none", "frameMix", "pixelMotion"], i, times = {};
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var io = new ImportOptions(new File(W + "/input_30/0000.png")); io.sequence = true; var seq = app.project.importFile(io);
    seq.mainSource.conformFrameRate = 30;
    for (i = 0; i < modes.length; i++) {
        var c = app.project.items.addComp("T_retime_" + modes[i], seq.width, seq.height, 1, 3, 60), L = c.layers.add(seq);
        c.openInViewer(); T.desel(c); L.selected = true;
        var r = T.run("retime.set", { mode: modes[i] }); T.ok("set " + modes[i], r.ok, r.ok ? null : r);
        var out = new File(G + "/retime_" + modes[i] + ".avi"); if (out.exists) out.remove();
        var rq = app.project.renderQueue.items.add(c); rq.outputModule(1).applyTemplate("Lossless"); rq.outputModule(1).file = out;
        var t0 = new Date().getTime(); app.project.renderQueue.render(); times[modes[i]] = (new Date().getTime() - t0) / 1000;
        rq.remove();
    }
    T.ok("info: render seconds (180 frames, 640x360)", true, times);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
