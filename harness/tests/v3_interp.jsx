// Live test: AI slow motion host commands (aew_interp.jsx) + one-frame AE renders for the quality comparison.
// Needs: python worker\interp\bench.py fixture && python worker\interp\bench.py run (makes the 2x result used here).
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
var FIX = AEW_ROOT + "/fixtures/generated/interp";
function waitFile(f, maxMs) { // saveFrameToPng returns before the file is written: wait until its size is stable
    var t0 = new Date().getTime(), last = -1;
    while (new Date().getTime() - t0 < maxMs) { $.sleep(250); if (f.exists) { f.open("r"); var n = f.length; f.close(); if (n > 0 && n === last) return new Date().getTime() - t0; last = n; } }
    return -1;
}
function render(comp, t, name) { var f = new File(FIX + "/" + name + ".png"); if (f.exists) f.remove(); comp.saveFrameToPng(t, f); return waitFile(f, 120000); }
var guarded = true;
try { T.guard(); } catch (e) { guarded = false; T.ok("guard", false, String(e)); T.finish("v3_interp"); }
if (guarded) R.main("v3_interp", function () {
    var RES = FIX + "/jobs/rife-v4.6-x2/out/result.mov", src = new File(FIX + "/src30a.mp4"), r, before;
    T.ok("fixtures present", src.exists && new File(RES).exists, RES);
    var c = T.comp("V3_interp", 1920, 1080, 10, 30);
    var item = app.project.importFile(new ImportOptions(src));
    var L = c.layers.add(item); L.startTime = 1;
    function refuse(label, layer) { T.desel(c); layer.selected = true; before = R.snap(); var x = T.run("interp.source", {}); T.eq(label + " refused", x.ok === false && x.code === "precondition", true); T.ok("info: " + label, true, x.error + (x.hint ? " / " + x.hint : "")); R.same(label + " leaves project unchanged", before); }

    // ---- interp.source
    T.desel(c); L.selected = true;
    r = T.run("interp.source", {}); T.ok("source ok", r.ok, r);
    var s = r.result;
    T.eq("source path", s.path, src.fsName); T.near("source fps", s.fps, 30, 1e-6); T.eq("first frame", s.firstFrame, 0); T.eq("frames", s.frames, 120);
    T.near("fileOut", s.fileOut, 4, 1e-6); T.eq("hasAudio", s.hasAudio, true); T.eq("size", s.width + "x" + s.height, "1920x1080");
    L.inPoint = 1.5; L.outPoint = 4; r = T.run("interp.source", {});
    T.eq("trimmed: first frame 15, 75 frames", r.ok && r.result.firstFrame === 15 && r.result.frames === 75, true);
    T.near("trimmed: fileIn 0.5 s", r.result.fileIn, 0.5, 1e-6);
    L.inPoint = 1; L.outPoint = 5;
    var pc = c.layers.add(app.project.items.addComp("Pre", 640, 360, 1, 4, 30)); refuse("precomp", pc); pc.remove();
    var so = c.layers.addSolid([1, 0, 0], "S", 100, 100, 1, 4); refuse("solid", so); so.remove();
    var still = c.layers.add(app.project.importFile(new ImportOptions(new File(FIX + "/bg.png")))); refuse("still image", still); still.remove();
    var D0 = L.duplicate(); D0.timeRemapEnabled = true; refuse("time-remapped", D0); D0.remove();
    D0 = L.duplicate(); D0.stretch = 200; refuse("stretched", D0); D0.remove();
    T.desel(c); L.selected = true;

    // ---- interp.place slowmo
    var items0 = app.project.numItems, n0 = c.numLayers;
    r = T.run("interp.place", { path: RES, factor: 2, mode: "slowmo", layerIndex: L.index, expectSource: src.fsName, firstFrame: 0 });
    T.ok("place slowmo ok", r.ok, r);
    var D = c.layer(1);
    T.eq("new layer on top, source right below", D.name.indexOf("AI 2x slow motion") > 0 && c.layer(2) === L, true);
    T.near("conformed to source fps", D.source.mainSource.conformFrameRate, 30, 1e-6);
    T.near("duration 2x (8 s)", D.source.duration, 8, 1e-3);
    T.near("starts at the source in point", D.inPoint, 1, 1e-6); T.near("ends 8 s later", D.outPoint, 9, 1e-6);
    T.eq("source video off, audio on", L.enabled === false && L.audioEnabled === true, true);
    T.eq("new layer: no frame blending, selected", D.frameBlendingType === FrameBlendingType.NO_FRAME_BLEND && D.selected, true);
    T.eq("one item + one layer added", app.project.numItems === items0 + 1 && c.numLayers === n0 + 1, true);
    T.ok("info: slowmo notes", true, r.result.notes);
    T.undo();
    T.eq("undo: item and layer gone, source video back", app.project.numItems === items0 && c.numLayers === n0 && L.enabled === true, true);

    // ---- interp.place smooth (comp stays 30 fps)
    T.desel(c); L.selected = true;
    r = T.run("interp.place", { path: RES, factor: 2, mode: "smooth", layerIndex: L.index, expectSource: src.fsName, firstFrame: 0 });
    T.ok("place smooth ok", r.ok, r); D = c.layer(1);
    T.near("smooth: conformed to 60 fps", D.source.mainSource.conformFrameRate, 60, 1e-6);
    T.near("smooth: same span (1..5 s)", D.outPoint - D.inPoint, 4, 1e-3);
    T.eq("comp frame rate untouched", c.frameRate, 30);
    T.ok("smooth note explains comp rate", r.result.notes.length === 1 && r.result.notes[0].indexOf("every 2nd") > 0, r.result.notes);
    // AE decodes ProRes and H.264 the same way? Same source frame 60 at comp 3.0 s through each layer.
    T.ok("info: render ms prores", true, render(c, 3.0, "aeprores_f"));
    R.user("show source", function () { D.enabled = false; L.enabled = true; }); T.ok("info: render ms h264", true, render(c, 3.0, "aeh264_f"));
    T.undo(); T.undo();
    T.eq("undo x2: back to the source only", c.numLayers === n0 && L.enabled === true, true);
    r = T.run("interp.place", { path: FIX + "/nope.mov", factor: 2, mode: "slowmo", layerIndex: L.index });
    T.eq("missing result refused", r.ok === false && r.code === "precondition", true);

    // ---- AE's own interpolation of the same withheld frame (truth frame 242 = midway between source frames 60 and 61)
    var c60 = T.comp("V3_pixelmotion", 1920, 1080, 4, 60), P = c60.layers.add(app.project.importFile(new ImportOptions(new File(FIX + "/src30.mp4"))));
    T.ok("info: render ms aesource (frame 60, no blending)", true, render(c60, 120 / 60, "aesource_f"));
    c60.frameBlending = true; P.frameBlendingType = FrameBlendingType.FRAME_MIX;
    T.ok("info: render ms framemix", true, render(c60, 121 / 60, "framemix_f"));
    P.frameBlendingType = FrameBlendingType.PIXEL_MOTION;
    var ms = render(c60, 121 / 60, "pixelmotion_f"); T.ok("pixel motion frame rendered", ms > 0, ms);
});
