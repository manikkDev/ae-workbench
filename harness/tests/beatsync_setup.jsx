$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Uses committed beat markers to stagger 12 two-frame white flashes, then queues the comp for aerender.
T.main("beatsync_setup", function () {
    var G = AEW_ROOT + "/fixtures/generated", c = null, i;
    for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i).name === "T_music") c = app.project.item(i);
    c.openInViewer(); c.time = 5.0; T.desel(c);
    var flashes = [];
    for (i = 0; i < 12; i++) { var s = c.layers.addSolid([1, 1, 1], "flash " + i, c.width, c.height, 1, 2 * c.frameDuration); s.startTime = 0; flashes.push(s); }
    T.desel(c); for (i = 0; i < flashes.length; i++) flashes[i].selected = true;
    var r = T.run("layers.staggerToMarkers", { every: 4 });
    T.ok("staggered", r.ok && r.result.moved.length === 12, r.ok ? r.result.moved.length : r);
    var mp = c.markerProperty, mt = []; for (i = 1; i <= mp.numKeys; i++) mt.push(mp.keyTime(i));
    var ins = []; for (i = 0; i < flashes.length; i++) ins.push(flashes[i].inPoint); ins.sort(function (a, b) { return a - b; });
    var out = new File(G + "/renders/beatsync.avi"); if (out.exists) out.remove();
    while (app.project.renderQueue.numItems) app.project.renderQueue.item(1).remove();
    var rq = app.project.renderQueue.items.add(c); rq.outputModule(1).applyTemplate("Lossless"); rq.outputModule(1).file = out;
    app.project.save(new File(G + "/ae/beatsync.aep"));
    T.ok("info: flash in-points", true, { flashes: ins, frameDuration: c.frameDuration, markers: mt.length });
});
