// Reviewer: precompose and null/adjustment edge cases. NOT YET RUN (AE was blocked by a modal when written).
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_precomp", function () {
    var r, before, c, i;
    function mk(name, fps) { var x = T.comp(name, 1920, 1080, 10, fps || 30); return x; }
    function solid(cc, name) { return cc.layers.addSolid([Math.random(), 0.5, 0.5], name, 400, 400, 1, 10); }

    // 1. matte pair when the MATTE (top) is the only selected layer, and when the consumer is the last layer
    c = mk("R_matte_top"); solid(c, "X"); solid(c, "CONSUMER"); solid(c, "MATTE"); // top->bottom MATTE, CONSUMER, X
    c.layer("CONSUMER").trackMatteType = TrackMatteType.ALPHA; c.layer("X").moveToBeginning(); // X, MATTE, CONSUMER(last)
    T.desel(c); c.layer("MATTE").selected = true; before = R.snap();
    r = T.run("layer.precompose");
    T.ok("matte-only selection pulls its consumer (last layer) along", r.ok && r.result.moved === 2, r);
    if (r.ok) { T.undo(); R.same("matte-top: one undo restores", before); }
    T.desel(c); c.layer("CONSUMER").selected = true;
    r = T.run("layer.precompose"); T.ok("consumer-as-last-layer pulls its matte", r.ok && r.result.moved === 2, r); if (r.ok) T.undo();

    // 2. parent + child + grandchild all selected: links kept inside the precomp, no warnings
    c = mk("R_family"); var g = solid(c, "GRAND"), ch = solid(c, "CHILD"), p = solid(c, "PARENT"); ch.parent = p; g.parent = ch;
    T.desel(c); p.selected = true; ch.selected = true; g.selected = true; before = R.snap();
    r = T.run("layer.precompose", { name: "R_family_pre" });
    var nc = r.ok ? app.project.itemByID(r.result.compId) : null;
    T.ok("family precompose ok, no warnings", r.ok && r.result.warnings.length === 0, r);
    if (nc) T.eq("parent chain kept inside", nc.layer("CHILD").parent && nc.layer("CHILD").parent.name === "PARENT" && nc.layer("GRAND").parent.name === "CHILD", true);
    if (r.ok) { T.undo(); R.same("family: one undo restores", before); }

    // 3. trim with one layer starting before 0 and one running past comp end
    c = mk("R_trim"); var early = solid(c, "EARLY"), late = solid(c, "LATE"); early.startTime = -2; late.startTime = 6;
    T.desel(c); early.selected = true; late.selected = true;
    r = T.run("layer.precompose", { trim: true });
    if (r.ok) {
        nc = app.project.itemByID(r.result.compId); var outer = c.layer(r.result.layerIndex);
        T.near("trim: nested duration = visible span (0..10)", nc.duration, 10, 0.04);
        T.near("trim: EARLY keeps its comp timing", nc.layer("EARLY").startTime + outer.startTime, -2, 1e-6);
        T.near("trim: LATE keeps its comp timing", nc.layer("LATE").startTime + outer.startTime, 6, 1e-6);
        T.undo();
    } else T.ok("trim before-0/past-end ok", false, r);

    // 4. leaveAttributes on text (refuse), null (?), camera (refuse)
    c = mk("R_leave"); var tx = c.layers.addText("t"), nl = c.layers.addNull(), cam = c.layers.addCamera("Cam", [960, 540]);
    T.desel(c); tx.selected = true; r = T.run("layer.precompose", { leaveAttributes: true }); T.eq("leave on text refused", r.ok === false && r.code === "precondition", true);
    T.desel(c); cam.selected = true; r = T.run("layer.precompose", { leaveAttributes: true }); T.eq("leave on camera refused", r.ok === false && r.code === "precondition", true);
    T.desel(c); nl.selected = true; before = R.snap(); r = T.run("layer.precompose", { leaveAttributes: true });
    T.ok("info leave on null", true, r); if (r.ok) { T.undo(); R.same("leave on null: undo restores", before); }

    // 5. unicode + very long names; a comp name that already exists 3 times
    c = mk("R_names"); var u = solid(c, "Ünïcødé 名前 é́"); var longName = ""; for (i = 0; i < 300; i++) longName += String.fromCharCode(97 + i % 26);
    var lg = solid(c, "short"); try { lg.name = longName; } catch (e) {}
    R.user("make Mine", function () { solid(c, "Mine"); });
    T.desel(c); u.selected = true; r = T.run("layer.precompose"); T.ok("unicode name precompose", r.ok && r.result.comp.indexOf("名前") >= 0, r); if (r.ok) T.undo();
    T.desel(c); lg.selected = true; before = R.snap(); r = T.run("layer.precompose");
    T.ok("info long-name precompose", true, { ok: r.ok, error: r.error, len: r.ok ? r.result.comp.length : 0 });
    if (r.ok) T.undo(); R.same("long-name precompose: project identical afterwards (incl. user's 'Mine')", before);
    for (i = 0; i < 3; i++) app.project.items.addComp("DUP Comp", 100, 100, 1, 1, 30);
    var d = solid(c, "DUP"); T.desel(c); d.selected = true; r = T.run("layer.precompose");
    T.ok("name collides with 3 existing 'DUP Comp': new name is unique", r.ok && r.result.comp !== "DUP Comp", r); if (r.ok) T.undo();

    // 6. null / adjustment: camera-only selection, reversed layer, displayStartTime, 9:16, fractional fps frame alignment
    c = mk("R_null_cam"); solid(c, "S"); var cm = c.layers.addCamera("Cam", [960, 540]); cm.inPoint = 2; cm.outPoint = 6;
    T.desel(c); cm.selected = true; r = T.run("layer.null");
    T.ok("null over camera-only selection spans the camera", r.ok && Math.abs(r.result.inPoint - 2) < 0.04 && Math.abs(r.result.outPoint - 6) < 0.04, r); if (r.ok) T.undo();
    c = mk("R_reversed"); var rv = solid(c, "REV"); rv.stretch = -100;
    T.desel(c); rv.selected = true; r = T.run("layer.adjustment");
    T.ok("adjustment over reversed layer spans it (in<out)", r.ok && r.result.inPoint < r.result.outPoint && Math.abs((r.result.outPoint - r.result.inPoint) - Math.abs(rv.outPoint - rv.inPoint)) < 0.04, { r: r, rvIn: rv.inPoint, rvOut: rv.outPoint }); if (r.ok) T.undo();
    c = mk("R_dst"); c.displayStartTime = 3600; T.desel(c); r = T.run("layer.null");
    T.ok("null in comp with displayStartTime 3600 spans the comp", r.ok && Math.abs(r.result.inPoint) < 1e-6 && Math.abs(r.result.outPoint - c.duration) < 0.04, r); if (r.ok) T.undo();
    c = T.comp("R_vertical", 1080, 1920, 10, 30); T.desel(c); r = T.run("layer.adjustment");
    T.ok("adjustment in 9:16 is 1080x1920", r.ok && r.result.width === 1080 && r.result.height === 1920 && c.layer(1).source.width === 1080, r); if (r.ok) T.undo();
    var rates = [30000 / 1001, 24000 / 1001];
    for (i = 0; i < rates.length; i++) {
        c = mk("R_fps_" + i, rates[i]); var s7 = solid(c, "S7"), fd = c.frameDuration; s7.inPoint = 7 * fd; s7.outPoint = 70 * fd;
        T.desel(c); r = T.run("layer.null"); var L = c.layer(1);
        T.ok("info fps " + rates[i].toFixed(3) + " no-selection null in/out in frames", true, { inF: L.inPoint / fd, outF: L.outPoint / fd, compDurF: c.duration / fd });
        T.undo();
        T.desel(c); s7.selected = true; r = T.run("layer.null"); L = c.layer(r.result.index);
        T.near("fps " + rates[i].toFixed(3) + " null in on frame 7", L.inPoint / fd, 7, 1e-6);
        T.near("fps " + rates[i].toFixed(3) + " null out on frame 70", L.outPoint / fd, 70, 1e-6);
        T.undo();
    }
});
