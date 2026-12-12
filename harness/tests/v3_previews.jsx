// Live tests: previews.renderLook / previews.renderComp (aew_previews.jsx). The editor's comp must not change and
// Edit > Undo must still undo the editor's own last step afterwards. Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v3_previews", function () {
    var out = AEW_ROOT + "/harness/out/v3_previews_frames", r, i;
    var c = T.comp("Edit", 1920, 1080, 4, 24);
    var bg = c.layers.addSolid([0.2, 0.3, 0.7], "bg", 1920, 1080, 1, 4);
    var t = c.layers.addText("HELLO"); t.name = "Title";
    function pngW(f) { f.encoding = "BINARY"; f.open("r"); var s = f.read(24); f.close(); return (s.charCodeAt(16) << 24) + (s.charCodeAt(17) << 16) + (s.charCodeAt(18) << 8) + s.charCodeAt(19); }
    function noTemp() { for (var k = 1; k <= app.project.numItems; k++) if (app.project.item(k).name === "AEW preview (temporary)") return false; return true; }

    // ---- an adjustment look (Gaussian Blur) rendered from the playhead
    R.user("move title", function () { t.property("ADBE Transform Group").property("ADBE Position").setValue([300, 300]); });
    c.time = 1; c.openInViewer(); T.desel(c);
    var before = R.snap();
    r = T.run("previews.renderLook", { id: "test-blur", outDir: out + "/look", frames: 6, width: 384, layerTypes: ["adjustment"],
        steps: [{ cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2", props: { "Blurriness": 30 } } }] });
    T.ok("renderLook ok, 6 frames on an adjustment layer", r.ok && r.result.frames === 6 && r.result.appliedTo === "adjustment layer" && Math.abs(r.result.start - 1) < 1e-6, r.ok ? r.result : r);
    var fl = new Folder(out + "/look").getFiles("f_*.png");
    T.ok("frames on disk at a quarter of 1920 (480 px)", fl.length === 6 && pngW(fl[0]) === 480, fl.length ? pngW(fl[0]) : 0);
    T.ok("comp unchanged, no temporary comp left", R.snap() === before && noTemp(), R.diff(before, R.snap()));
    T.undo();
    T.ok("next Ctrl+Z undoes the editor's own step (preview left nothing on the undo stack)", Math.abs(t.property("ADBE Transform Group").property("ADBE Position").value[0] - 300) > 1, t.property("ADBE Transform Group").property("ADBE Position").value);

    // ---- a title look goes on the selected text layer
    t.selected = true;
    r = T.run("previews.renderLook", { id: "test-glow", outDir: out + "/look2", frames: 2, width: 256, layerTypes: ["text", "shape"],
        steps: [{ cmd: "effect.add", args: { matchName: "ADBE Glo2" } }] });
    T.ok("text look applied to the selected title", r.ok && r.result.appliedTo === "Title", r.ok ? r.result : r);
    T.eq("title has no effect afterwards", t.property("ADBE Effect Parade").numProperties, 0);

    // ---- refusals
    r = T.run("previews.renderLook", { id: "x", steps: [{ cmd: "effect.add", args: { matchName: "NoSuchEffect 9" } }], layerTypes: ["adjustment"] });
    T.eq("missing effect refused", r.ok === false && r.code === "precondition", true);
    r = T.run("previews.renderLook", { id: "x", steps: [{ cmd: "layer.null", args: {} }], layerTypes: ["footage"], outDir: out + "/x" });
    T.ok("look for a footage layer on a comp without one: refused, nothing left", r.ok === false && noTemp() && c.numLayers === 2, r);

    // ---- renderComp: whole comp spread over its length
    before = R.snap();
    r = T.run("previews.renderComp", { compId: c.id, outDir: out + "/comp", frames: 12, width: 384 });
    T.ok("renderComp: 12 frames, 4 s comp sampled every 1/3 s, playback 3 fps", r.ok && r.result.frames === 12 && Math.abs(r.result.step - 1 / 3) < 1e-6, r.ok ? r.result : r);
    T.ok("renderComp leaves the comp and project unchanged", R.snap() === before && noTemp(), R.diff(before, R.snap()));
});
