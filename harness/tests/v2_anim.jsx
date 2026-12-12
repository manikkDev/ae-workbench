// Live tests: v2 animation engine (aew_anim.jsx): anim.apply, ease.bezier/ease.read, expressions. Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_anim", function () {
    var r, before, fd = 1 / 30, i;
    var c = T.comp("V2_anim", 1920, 1080, 10, 30);
    function snap(t) { return Math.round(t / fd) * fd; }
    function TG(L) { return L.property("ADBE Transform Group"); }
    function OP(L) { return TG(L).property("ADBE Opacity"); }
    function SC(L) { return TG(L).property("ADBE Scale"); }
    function PO(L) { return TG(L).property("ADBE Position"); }
    function solid(name) { var s = c.layers.addSolid([1, 1, 1], name, 200, 100, 1, 10); s.inPoint = 1; s.outPoint = 6; return s; }
    function clearKeys(L) { var ps = [OP(L), SC(L), TG(L).property("ADBE Rotate Z"), PO(L)], k; for (k = 0; k < ps.length; k++) { ps[k].expression = ""; while (ps[k].numKeys) ps[k].removeKey(1); } }
    function only(L) { T.desel(c); var k; for (k = 1; k <= c.numLayers; k++) { var lk = c.layer(k).locked; c.layer(k).locked = false; for (var j = 1; j <= TG(c.layer(k)).numProperties; j++) try { TG(c.layer(k)).property(j).selected = false; } catch (e) {} c.layer(k).locked = lk; } if (L) L.selected = true; }
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    // expected temporal ease from the spec formula
    function outE(x1, y1, dv, dt) { return { inf: x1 * 100, speed: (y1 / x1) * dv / dt }; }
    function inE(x2, y2, dv, dt) { return { inf: (1 - x2) * 100, speed: ((1 - y2) / (1 - x2)) * dv / dt }; }
    function easeIs(label, e, want) { T.ok(label, Math.abs(e.influence - want.inf) < 0.01 && Math.abs(e.speed - want.speed) < Math.max(0.01, Math.abs(want.speed) * 1e-4), { got: [e.influence, e.speed], want: [want.inf, want.speed] }); }
    function bez(x1, y1, x2, y2, x) { // cubic-bezier progress at x (bisection on the curve parameter)
        var lo = 0, hi = 1, u, k;
        function B(a, b, t) { return 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t; }
        for (k = 0; k < 60; k++) { u = (lo + hi) / 2; if (B(x1, x2, u) < x) lo = u; else hi = u; }
        return B(y1, y2, (lo + hi) / 2);
    }
    var POP = { id: "pop-in", name: "Pop in", group: "in", tags: ["scale", "bouncy"], durationFrames: 12, tracks: [
        { prop: "scale", keys: [{ t: 0, v: 0 }, { t: 0.7, v: 1.12 }, { t: 1, v: 1 }], ease: [[0.2, 0.8, 0.3, 1], [0.4, 0, 0.6, 1]] },
        { prop: "opacity", keys: [{ t: 0, v: 0 }, { t: 0.35, v: 1 }], ease: [[0.2, 0.6, 0.4, 1]] }] };
    var A = solid("A"), K = solid("K"); K.locked = true;

    // ---- pop-in, at in
    only(A); K.selected = true;
    r = T.run("anim.apply", { preset: POP, at: "in" });
    T.ok("pop-in ok", r.ok, r);
    var st = [1, snap(1 + 0.7 * 0.4), 1.4], ot = [1, snap(1 + 0.35 * 0.4)];
    T.eq("pop-in: 3 scale keys, 2 opacity keys", SC(A).numKeys === 3 && OP(A).numKeys === 2, true);
    for (i = 0; i < 3; i++) T.near("pop-in scale key " + (i + 1) + " time", SC(A).keyTime(i + 1), st[i], 1e-6);
    T.eq("pop-in scale values 0 / 112 / 100", SC(A).keyValue(1)[0] === 0 && Math.abs(SC(A).keyValue(2)[0] - 112) < 1e-6 && SC(A).keyValue(3)[1] === 100 && SC(A).keyValue(2)[2] === 100, true);
    T.eq("pop-in opacity values 0 / 100 at frame-aligned times", OP(A).keyValue(1) === 0 && OP(A).keyValue(2) === 100 && Math.abs(OP(A).keyTime(2) - ot[1]) < 1e-6, true);
    easeIs("pop-in scale seg1 out ease (x)", SC(A).keyOutTemporalEase(1)[0], outE(0.2, 0.8, 112, st[1] - st[0]));
    easeIs("pop-in scale seg1 out ease (z: no change, speed 0)", SC(A).keyOutTemporalEase(1)[2], outE(0.2, 0.8, 0, st[1] - st[0]));
    easeIs("pop-in scale seg1 in ease", SC(A).keyInTemporalEase(2)[1], inE(0.3, 1, 112, st[1] - st[0]));
    easeIs("pop-in scale seg2 out ease", SC(A).keyOutTemporalEase(2)[0], outE(0.4, 0, -12, st[2] - st[1]));
    easeIs("pop-in scale seg2 in ease", SC(A).keyInTemporalEase(3)[0], inE(0.6, 1, -12, st[2] - st[1]));
    easeIs("pop-in opacity out ease", OP(A).keyOutTemporalEase(1)[0], outE(0.2, 0.6, 100, ot[1] - ot[0]));
    easeIs("pop-in opacity in ease", OP(A).keyInTemporalEase(2)[0], inE(0.4, 1, 100, ot[1] - ot[0]));
    var tm = ot[0] + 0.3 * (ot[1] - ot[0]);
    T.near("pop-in opacity curve equals cubic-bezier(0.2,0.6,0.4,1) at 30%", OP(A).valueAtTime(tm, false), 100 * bez(0.2, 0.6, 0.4, 1, 0.3), 0.05);
    T.eq("pop-in: locked K skipped, untouched", r.result.skipped.length === 1 && r.result.skipped[0].why === "locked" && SC(K).numKeys === 0, true);
    T.undo(); T.eq("pop-in undo: no keys left", SC(A).numKeys === 0 && OP(A).numKeys === 0 && SC(A).value[0] === 100, true);

    // ---- strength
    r = T.run("anim.apply", { preset: POP, at: "in", strength: 0.5 });
    T.eq("strength 0.5: scale 50 / 106 / 100", r.ok && Math.abs(SC(A).keyValue(1)[0] - 50) < 1e-6 && Math.abs(SC(A).keyValue(2)[0] - 106) < 1e-6 && SC(A).keyValue(3)[0] === 100, true);
    T.undo();
    r = T.run("anim.apply", { preset: POP, at: "in", durationFrames: 24 });
    T.near("durationFrames override: last key at in + 24f", r.ok && SC(A).keyTime(3), 1 + 24 * fd, 1e-6); T.undo();

    // ---- position slide (relative offset in fractions of layer size), spatial ease
    var SLIDE = { id: "slide", group: "in", durationFrames: 15, tracks: [{ prop: "position", keys: [{ t: 0, v: [-0.5, 0.25] }, { t: 1, v: [0, 0] }], ease: [[0.25, 0.1, 0.25, 1]] }] };
    only(A); r = T.run("anim.apply", { preset: SLIDE, at: "in" });
    T.ok("slide ok", r.ok, r);
    T.eq("slide: from [860,565] to [960,540]", PO(A).keyValue(1)[0] === 860 && PO(A).keyValue(1)[1] === 565 && PO(A).keyValue(2)[0] === 960 && PO(A).keyValue(2)[1] === 540, true);
    var dl = Math.sqrt(100 * 100 + 25 * 25), pdt = 0.5;
    easeIs("slide spatial out ease uses path length", PO(A).keyOutTemporalEase(1)[0], outE(0.25, 0.1, dl, pdt));
    easeIs("slide spatial in ease", PO(A).keyInTemporalEase(2)[0], inE(0.25, 1, dl, pdt));
    var pm = PO(A).valueAtTime(1 + 0.5 * pdt, false), prog = bez(0.25, 0.1, 0.25, 1, 0.5);
    T.near("slide: path progress at mid-time equals the cubic-bezier", pm[0], 860 + 100 * prog, 0.5);
    T.undo(); T.eq("slide undo", PO(A).numKeys === 0 && PO(A).value[0] === 960, true);
    r = T.run("anim.apply", { preset: SLIDE, at: "in", strength: 2 });
    T.eq("slide strength 2: offset doubled (760)", r.ok && PO(A).keyValue(1)[0] === 760, true); T.undo();

    // ---- rotation + opacity, at out
    var SPINOUT = { id: "spin-out", group: "out", durationFrames: 10, tracks: [
        { prop: "rotation", keys: [{ t: 0, v: 0 }, { t: 1, v: 90 }], ease: [[0.4, 0, 1, 1]] },
        { prop: "opacity", keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }], ease: [[0.4, 0, 1, 1]] }] };
    only(A); TG(A).property("ADBE Rotate Z").setValue(10);
    r = T.run("anim.apply", { preset: SPINOUT });
    var rz = TG(A).property("ADBE Rotate Z"), e1 = snap(6 - fd), e0 = snap(6 - fd - 10 * fd);
    T.ok("spin-out (default at=out from group) ok", r.ok && r.result.at === "out", r);
    T.eq("spin-out: ends on the last visible frame", Math.abs(rz.keyTime(2) - e1) < 1e-6 && Math.abs(rz.keyTime(1) - e0) < 1e-6, true);
    T.eq("spin-out: rotation relative (10 -> 100), opacity 100 -> 0", rz.keyValue(1) === 10 && rz.keyValue(2) === 100 && OP(A).keyValue(1) === 100 && OP(A).keyValue(2) === 0, true);
    easeIs("spin-out in ease (x2=1 clamps to influence 0.1)", rz.keyInTemporalEase(2)[0], { inf: 0.1, speed: ((1 - 1) / 0.001) * 90 / (e1 - e0) });
    T.undo(); rz.setValue(0);

    // ---- blur at playhead
    c.time = 3; only(A);
    var BLUR = { id: "blur-in", group: "in", durationFrames: 12, tracks: [{ prop: "blur", keys: [{ t: 0, v: 20 }, { t: 1, v: 0 }] }] };
    r = T.run("anim.apply", { preset: BLUR, at: "playhead" });
    var fx = A.property("ADBE Effect Parade").property("AEW Blur"), bl = fx ? fx.property("ADBE Gaussian Blur 2-0001") : null;
    T.eq("blur: Gaussian Blur added and Blurriness keyed 20 -> 0 at the playhead", r.ok && fx && fx.matchName === "ADBE Gaussian Blur 2" && bl.numKeys === 2 && bl.keyValue(1) === 20 && bl.keyTime(1) === 3 && Math.abs(bl.keyTime(2) - 3.4) < 1e-6, true);
    T.eq("blur: no ease given -> linear", bl && bl.keyOutInterpolationType(1) === KeyframeInterpolationType.LINEAR, true);
    T.undo(); T.eq("blur undo removes the effect", A.property("ADBE Effect Parade").numProperties, 0);

    // ---- existing keys kept; same-time key needs overwrite
    OP(A).setValuesAtTimes([4, 5], [80, 30]);
    r = T.run("anim.apply", { preset: POP, at: "in" });
    T.eq("existing keys kept: 2 old + 2 new opacity keys", r.ok && OP(A).numKeys === 4 && OP(A).keyValue(3) === 80 && OP(A).keyValue(4) === 30, true);
    T.near("new opacity end value = multiplier x the existing curve at that time (80 before the first old key)", OP(A).keyValue(2), 80, 1e-6);
    T.undo(); T.eq("existing-keys undo: only the old keys", OP(A).numKeys, 2);
    OP(A).setValueAtTime(1, 55);
    r = T.run("anim.apply", { preset: POP, at: "in" });
    T.eq("key at the same time: opacity track skipped, scale still keyed", r.ok && OP(A).numKeys === 3 && Math.abs(OP(A).keyValue(1) - 55) < 1e-4 && SC(A).numKeys === 3 && r.result.skipped.length === 1, true);
    T.undo();
    r = T.run("anim.apply", { preset: POP, at: "in", overwrite: true });
    T.eq("overwrite:true replaces the key at the same time", r.ok && OP(A).keyValue(1) === 0 && OP(A).numKeys === 4, true);
    T.undo(); T.near("overwrite undo restores 55", OP(A).keyValue(1), 55, 1e-4);
    clearKeys(A);

    // ---- separated dimensions
    var Bs = solid("Bsep"); PO(Bs).dimensionsSeparated = true; only(Bs);
    r = T.run("anim.apply", { preset: SLIDE, at: "in" });
    var X = TG(Bs).property("ADBE Position_0"), Y = TG(Bs).property("ADBE Position_1");
    T.eq("separated: X keyed 860 -> 960, Y keyed 565 -> 540", r.ok && X.numKeys === 2 && X.keyValue(1) === 860 && X.keyValue(2) === 960 && Y.numKeys === 2 && Y.keyValue(1) === 565, true);
    easeIs("separated X ease is per-dimension", X.keyOutTemporalEase(1)[0], outE(0.25, 0.1, 100, 0.5));
    T.undo(); T.eq("separated undo", X.numKeys + Y.numKeys, 0);
    Bs.remove();

    // ---- loop preset carried as an expression ({{frames}}, {{strength}} filled by the host when still present)
    only(A);
    r = T.run("anim.apply", { preset: { id: "sway", group: "loop", durationFrames: 40, expression: { prop: "rotation", code: "value + 6 * {{strength}} * Math.cos(2 * Math.PI * (time - inPoint) / ({{frames}} * thisComp.frameDuration))" } }, strength: 2 });
    T.eq("loop expression preset: code on rotation with frames/strength filled", r.ok && TG(A).property("ADBE Rotate Z").expression.indexOf("6 * 2 *") > 0 && TG(A).property("ADBE Rotate Z").expression.indexOf("(40 *") > 0, true);
    T.undo(); T.eq("loop expression undo", TG(A).property("ADBE Rotate Z").expression, "");
    // opacity is not scaled by strength (matches the preview engine); scale is floored at 0
    r = T.run("anim.apply", { preset: POP, strength: 3 });
    T.eq("strength 3: opacity start stays 0, scale start floored at 0", r.ok && OP(A).keyValue(1) === 0 && SC(A).keyValue(1)[0] === 0 && Math.abs(SC(A).keyValue(2)[0] - 136) < 1e-6, true);
    T.undo();

    // ---- refusals
    only(A);
    refuse("anim.apply unknown track", "anim.apply", { preset: { tracks: [{ prop: "glow", keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] }] } });
    refuse("anim.apply strength 5", "anim.apply", { preset: POP, strength: 5 });
    only(K); refuse("anim.apply only a locked layer", "anim.apply", { preset: POP });

    // ---- ease.bezier / ease.read round trips
    var Sh = c.layers.addShape(), rect = Sh.property("ADBE Root Vectors Group").addProperty("ADBE Vector Shape - Rect").property("ADBE Vector Rect Size");
    Sh.inPoint = 0;
    OP(A).setValuesAtTimes([1, 2], [10, 90]); SC(A).setValuesAtTimes([1, 2], [[100, 100, 100], [150, 60, 100]]); PO(A).setValuesAtTimes([1, 2], [[100, 100], [700, 400]]);
    rect.setValuesAtTimes([1, 2], [[100, 100], [300, 50]]);
    var props = [["1D opacity", OP(A)], ["3D non-spatial scale", SC(A)], ["2D non-spatial rect size", rect], ["spatial position", PO(A)]];
    var curves = [[0.42, 0, 0.58, 1], [0.2, 0.8, 0.3, 1], [0.1, 0.4, 0.9, 0.6]];
    for (i = 0; i < props.length; i++) for (var cv = 0; cv < curves.length; cv++) {
        var p = props[i][1], q = curves[cv];
        only(null); p.setSelectedAtKey(1, true);
        r = T.run("ease.bezier", { x1: q[0], y1: q[1], x2: q[2], y2: q[3] });
        var rd = T.run("ease.read", {});
        T.ok("round trip " + props[i][0] + " " + q.join(","), r.ok && rd.ok && Math.abs(rd.result.x1 - q[0]) < 0.01 && Math.abs(rd.result.y1 - q[1]) < 0.01 && Math.abs(rd.result.x2 - q[2]) < 0.01 && Math.abs(rd.result.y2 - q[3]) < 0.01, { r: r.ok ? r.result.pairs : r, read: rd.result });
        if (cv === 0) { T.undo(); T.eq("ease.bezier undo " + props[i][0] + ": out influence back", Math.abs(p.keyOutTemporalEase(1)[0].influence - 16.666) < 0.01 || p.keyOutInterpolationType(1) === KeyframeInterpolationType.LINEAR, true); }
    }
    T.near("1D curve after ease.bezier matches cubic-bezier(0.1,0.4,0.9,0.6) at 25%", OP(A).valueAtTime(1.25, false), 10 + 80 * bez(0.1, 0.4, 0.9, 0.6, 0.25), 0.05);
    only(null); OP(A).setSelectedAtKey(1, true);
    r = T.run("ease.bezier", { x1: 0.3, y1: 1.4, x2: 0.6, y2: 1 }); var rd2 = T.run("ease.read", {});
    T.ok("overshoot allowed on 1D (y1 1.4 round-trips)", r.ok && r.result.notes.length === 0 && Math.abs(rd2.result.y1 - 1.4) < 0.01, rd2);
    only(null); PO(A).setSelectedAtKey(1, true);
    r = T.run("ease.bezier", { x1: 0.3, y1: 1.4, x2: 0.6, y2: 1 }); rd2 = T.run("ease.read", {});
    T.ok("overshoot on spatial is clamped with a note", r.ok && r.result.notes.length === 1 && Math.abs(rd2.result.y1 - 1) < 0.01, { r: r, read: rd2 });
    only(null); refuse("ease.bezier with no keys selected", "ease.bezier", { x1: 0.4, y1: 0, x2: 0.6, y2: 1 });
    OP(A).setSelectedAtKey(1, true); refuse("ease.bezier x1 out of range", "ease.bezier", { x1: 2, y1: 0, x2: 0.6, y2: 1 });
    K.locked = false; OP(K).setValuesAtTimes([1, 2], [0, 100]); only(null); OP(K).setSelectedAtKey(1, true); OP(A).setSelectedAtKey(1, true); K.locked = true;
    var kIn = OP(K).keyOutTemporalEase(1)[0].influence;
    r = T.run("ease.bezier", { x1: 0.5, y1: 0, x2: 0.5, y2: 1 });
    T.eq("ease.bezier mixed: locked layer's keys skipped", r.ok && r.result.pairs === 1 && r.result.skipped.length === 1 && OP(K).keyOutTemporalEase(1)[0].influence === kIn, true);
    T.undo(); Sh.remove(); clearKeys(A);

    // ---- expressions
    var WIG = { id: "wiggle", appliesTo: ["position"], params: [{ id: "freq", "default": 2, min: 0, max: 20 }, { id: "amp", "default": 30, min: 0, max: 500 }], code: "wiggle({{freq}}, {{amp}})" };
    only(A); K.selected = true;
    r = T.run("expr.apply", { entry: WIG, params: { amp: 50 } });
    T.eq("expr.apply: natural property gets the code with params, locked skipped", r.ok && PO(A).expression === "wiggle(2, 50)" && r.result.applied[0].error === null && r.result.skipped.length === 1, true);
    T.undo(); T.eq("expr.apply undo", PO(A).expression, "");
    only(A); OP(A).selected = true;
    r = T.run("expr.apply", { entry: { id: "spin", appliesTo: ["any"], params: [{ id: "speed", "default": 90 }], code: "time * {{speed}}" } });
    T.eq("expr.apply on a selected property", r.ok && OP(A).expression === "time * 90", true);
    r = T.run("expr.remove", {});
    T.eq("expr.remove clears the selected property", r.ok && OP(A).expression === "" && r.result.removed.length === 1, true);
    T.undo(); T.eq("expr.remove undo brings it back", OP(A).expression, "time * 90");
    only(A); refuse("expr.apply param above max", "expr.apply", { entry: WIG, params: { amp: 1000 } });
    var byId = T.run("expr.apply", { id: "wiggle" });
    T.ok("expr.apply by id from panel/data/expressions.json (refused cleanly if the file is missing)", byId.ok || byId.code === "precondition", byId.ok ? byId.result.code : byId.error);
    if (byId.ok) T.undo();
    // bake: AE's own menu command, no dialog
    only(A); OP(A).expression = "time * 10"; OP(A).selected = true;
    r = T.run("expr.bake", {});
    T.ok("expr.bake ok", r.ok, r);
    T.eq("expr.bake: keys over the layer span, expression off", r.ok && OP(A).numKeys >= 140 && OP(A).expressionEnabled === false, true);
    T.near("expr.bake: baked value at 3 s", OP(A).valueAtTime(3, false), 30, 0.01);
    T.undo(); T.eq("expr.bake undo: no keys, expression back on", OP(A).numKeys === 0 && OP(A).expressionEnabled === true, true);
    only(A); OP(A).expression = ""; SC(A).selected = true;
    refuse("expr.bake without an expression", "expr.bake", {});
});
