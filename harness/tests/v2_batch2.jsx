// Live tests: SPEC-V2 section 10 host commands (aew_rigs.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_batch2", function () {
    var r, before, i, fd = 1 / 30;
    var c = T.comp("V2_batch2", 1920, 1080, 10, 30);
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    function TG(L) { return L.property("ADBE Transform Group"); }
    function solid(name, w, h) { return c.layers.addSolid([1, 1, 1], name, w || 200, h || 100, 1, 10); }
    function mask(L, vs) { var m = L.property("ADBE Mask Parade").addProperty("ADBE Mask Atom"), s = new Shape(); s.vertices = vs; s.closed = true; m.property("ADBE Mask Shape").setValue(s); return m; }
    function near3(a, b) { return Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4 && Math.abs(a[2] - b[2]) < 1e-4; }
    var K = solid("K", 50, 50); K.locked = true;

    // ---- mask.split
    var M = solid("M", 400, 400); mask(M, [[0, 0], [100, 0], [100, 100]]).name = "Tri"; mask(M, [[200, 200], [300, 200], [300, 300], [200, 300]]).name = "Sq";
    var n0 = c.numLayers; T.desel(c); M.selected = true;
    r = T.run("mask.split", {});
    T.ok("mask.split ok", r.ok, r);
    var p1 = c.layer("M - Tri"), p2 = c.layer("M - Sq");
    T.eq("mask.split: one layer per mask, each with only its mask, original hidden", r.ok && c.numLayers === n0 + 2 && p1.property("ADBE Mask Parade").numProperties === 1 && p1.property("ADBE Mask Parade").property(1).name === "Tri" && p2.property("ADBE Mask Parade").property(1).name === "Sq" && M.enabled === false, true);
    T.undo(); T.eq("mask.split undo", c.numLayers === n0 && M.enabled === true, true);
    M.property("ADBE Mask Parade").property(2).remove(); T.desel(c); M.selected = true;
    refuse("mask.split with one mask", "mask.split", {});
    M.locked = true; refuse("mask.split locked", "mask.split", {}); M.locked = false; M.remove();

    // ---- path.track
    var PL = solid("Path", 1920, 1080); mask(PL, [[100, 100], [900, 100]]); PL.property("ADBE Mask Parade").property(1).property("ADBE Mask Shape").expression = ""; // straight line
    var ms = PL.property("ADBE Mask Parade").property(1).property("ADBE Mask Shape"), sh = ms.value; sh.closed = false; ms.setValue(sh);
    TG(PL).property("ADBE Position").setValue([960, 540]); // layer space = comp space
    var FO = solid("Follower", 20, 20); FO.inPoint = 0; FO.outPoint = 4;
    T.desel(c); PL.selected = true; FO.selected = true;
    r = T.run("path.track", { progressKeys: true });
    T.ok("path.track ok", r.ok, r);
    var fpos = TG(FO).property("ADBE Position"), prog = FO.property("ADBE Effect Parade").property("Progress");
    T.eq("path.track: Progress slider keyed 0 -> 100 over the layer span", r.ok && prog && prog.property(1).numKeys === 2 && prog.property(1).keyValue(2) === 100 && Math.abs(prog.property(1).keyTime(2) - (4 - fd)) < 1e-6, true);
    T.ok("path.track: follows the path (start, end)", r.ok && Math.abs(fpos.valueAtTime(0, false)[0] - 100) < 0.5 && Math.abs(fpos.valueAtTime(4 - fd, false)[0] - 900) < 0.5 && Math.abs(fpos.valueAtTime(2, false)[1] - 100) < 0.5, [fpos.valueAtTime(0, false).toString(), fpos.valueAtTime(4 - fd, false).toString()]);
    T.undo(); T.eq("path.track undo", fpos.expression === "" && FO.property("ADBE Effect Parade").numProperties === 0, true);
    var NP = solid("NoPath"); T.desel(c); NP.selected = true; FO.selected = true;
    refuse("path.track without any path", "path.track", {});
    NP.remove(); PL.remove(); FO.remove();

    // ---- rig.orbit
    var O1 = solid("O1"), O2 = solid("O2"), O3 = solid("O3"); n0 = c.numLayers;
    T.desel(c); O1.selected = true; O2.selected = true; O3.selected = true; K.selected = true;
    r = T.run("rig.orbit", { radius: 500, tilt: 10 });
    T.ok("rig.orbit ok", r.ok, r);
    var ctl = r.ok ? c.layer(r.result.control) : null, nap = ctl ? TG(ctl).property("ADBE Anchor Point").value : [0, 0, 0];
    function dist(L) { var p = TG(L).property("ADBE Position").value; return Math.sqrt((p[0] - nap[0]) * (p[0] - nap[0]) + (p[2] - nap[2]) * (p[2] - nap[2])); }
    T.eq("orbit: control null 3D with spin slider + Y expression, tilt 10, locked K skipped", ctl && ctl.threeDLayer && ctl.property("ADBE Effect Parade").property("Spin (deg/sec)") !== null && TG(ctl).property("ADBE Rotate Y").expression.indexOf("Spin") > 0 && TG(ctl).property("ADBE Rotate X").value === 10 && r.result.skipped.length === 1, true);
    T.eq("orbit: layers 3D, parented, on the ring at 0/120/240 deg", O2.threeDLayer && O2.parent && O2.parent.index === ctl.index && Math.abs(dist(O1) - 500) < 1e-3 && Math.abs(dist(O3) - 500) < 1e-3 && Math.abs(TG(O2).property("ADBE Rotate Y").value - 120) < 1e-6 && Math.abs(TG(O1).property("ADBE Rotate Y").value - 240) < 1e-6 && TG(O3).property("ADBE Rotate Y").value === 0, true);
    T.undo(); T.eq("orbit undo", c.numLayers === n0 && !O1.threeDLayer && O1.parent === null, true);
    T.desel(c); O1.selected = true; O2.selected = true; K.selected = true;
    refuse("orbit with two usable layers", "rig.orbit", {});
    O1.remove(); O2.remove(); O3.remove();

    // ---- fake.extrude
    T.desel(c); r = T.run("layer.shape", { kind: "star", size: [200, 200] }); var ST = c.layer(r.result.index); n0 = c.numLayers;
    T.desel(c); ST.selected = true; K.selected = true;
    r = T.run("fake.extrude", { depth: 10, color: [0.1, 0.1, 0.3] });
    T.ok("fake.extrude ok", r.ok, r);
    var e1 = c.layer(ST.index + 1), e10 = c.layer(ST.index + 10);
    T.eq("extrude: 10 copies below, parented, shy, Fill colour, locked skipped", r.ok && c.numLayers === n0 + 10 && e1.name === ST.name + " extrude 01" && e10.name === ST.name + " extrude 10" && e1.parent.index === ST.index && e1.shy && near3(e1.property("ADBE Effect Parade").property(1).property("ADBE Fill-0002").value, [0.1, 0.1, 0.3]) && r.result.skipped.length === 1, true);
    T.near("extrude: farthest copy offset depth/sqrt2 down-right in the parent's space", TG(e10).property("ADBE Position").value[0] - TG(ST).property("ADBE Anchor Point").value[0], 10 * 0.7071, 1e-3);
    T.undo(); T.eq("extrude undo", c.numLayers, n0);
    r = T.run("fake.extrude", { depth: 500 }); T.eq("extrude caps at 60 copies", r.ok && r.result.extruded[0].copies === 60, true); T.undo();
    T.desel(c); K.selected = true; refuse("extrude a solid", "fake.extrude", {});

    // ---- look.glass / look.glass.remove
    T.desel(c); n0 = c.numLayers;
    r = T.run("look.glass", { blur: 30, tintAmount: 20 });
    T.ok("look.glass ok", r.ok, r);
    var gb = c.layer(r.result.cards[0].blur), gm = c.layer(r.result.cards[0].matte), gs = c.layer(r.result.cards[0].stroke);
    T.eq("glass: stroke, matte, blur stacked; blur uses the matte above as alpha matte", r.ok && c.numLayers === n0 + 3 && gs.index === gm.index - 1 && gm.index === gb.index - 1 && gb.trackMatteType === TrackMatteType.ALPHA && gb.adjustmentLayer, true);
    T.eq("glass: blur 30 and tint 20%", gb.property("ADBE Effect Parade").property(1).property(1).value === 30 && Math.abs(gb.property("ADBE Effect Parade").property(2).property("ADBE Fill-0005").value - 0.2) < 1e-6, true);
    T.undo(); T.eq("glass undo", c.numLayers, n0);
    T.desel(c); ST.selected = true;
    r = T.run("look.glass", { toSelected: true, stroke: false });
    var gb2 = r.ok ? c.layer(r.result.cards[0].blur) : null;
    T.ok("glass toSelected: card behind the layer, sized to its bounds + 48", r.ok && Math.abs(r.result.cards[0].size[0] - (AEW.bounds(ST, c.time).w + 48)) < 1e-6 && gb2.index > ST.index && c.layer(r.result.cards[0].matte).index === ST.index + 1, { bw: AEW.bounds(ST, c.time).w, size0: r.ok && r.result.cards[0].size[0], st: ST.index, blur: gb2 && gb2.index, matte: c.layer(r.result.cards[0].matte).index });
    r = T.run("look.glass.remove", {});
    T.eq("glass.remove deletes exactly the glass layers", r.ok && r.result.removed.length === 2 && c.numLayers === n0, true);
    T.undo(); T.eq("glass.remove undo", c.numLayers, n0 + 2); T.undo();
    refuse("glass.remove with none", "look.glass.remove", {});
    ST.remove();

    // ---- comp.resize
    var RS = solid("RS", 200, 200); TG(RS).property("ADBE Position").setValue([960, 540]);
    var RK = solid("RK", 100, 100); TG(RK).property("ADBE Position").setValuesAtTimes([0, 1], [[0, 0], [1920, 1080]]);
    K.locked = true;
    r = T.run("comp.resize", { width: 1080, height: 1920, scaleLayers: true });
    T.ok("comp.resize ok", r.ok, r);
    var sc = 1920 / 1080 * 100;
    T.eq("resize: size and cover scale on layers, centred, null removed, locked relocked", r.ok && c.width === 1080 && c.height === 1920 && Math.abs(TG(RS).property("ADBE Scale").value[0] - sc) < 1e-3 && Math.abs(TG(RS).property("ADBE Position").value[0] - 540) < 1e-3 && Math.abs(TG(RS).property("ADBE Position").value[1] - 960) < 1e-3 && K.locked, true);
    var k2 = TG(RK).property("ADBE Position").keyValue(2), want2 = [540 + (1920 - 960) * sc / 100, 960 + (1080 - 540) * sc / 100];
    T.ok("resize: keyed position keys are carried too", Math.abs(k2[0] - want2[0]) < 0.01 && Math.abs(k2[1] - want2[1]) < 0.01, { got: k2.toString(), want: want2.toString() });
    T.undo(); T.eq("resize undo", c.width === 1920 && TG(RS).property("ADBE Scale").value[0] === 100 && TG(RK).property("ADBE Position").keyValue(2)[0] === 1920, true);
    refuse("resize to the same size", "comp.resize", { width: 1920, height: 1080 });

    // ---- layer.lumaMatte
    var LM = solid("LM"), mid = solid("MID"), LL = solid("LL"); // stack: LL, MID, LM ...
    LL.moveToEnd(); T.desel(c); LM.selected = true; LL.selected = true;
    var top = AEW.sel(c)[0], low = AEW.sel(c)[1];
    r = T.run("layer.lumaMatte", { invert: true });
    T.eq("lumaMatte: upper moved directly above, inverted luma", r.ok && top.index === low.index - 1 && low.trackMatteType === TrackMatteType.LUMA_INVERTED, true);
    T.undo(); T.eq("lumaMatte undo", low.trackMatteType === TrackMatteType.NO_TRACK_MATTE && top.index !== low.index - 1, true);
    T.desel(c); LM.selected = true; K.selected = true;
    refuse("lumaMatte with a locked layer", "layer.lumaMatte", {});
    LM.remove(); mid.remove(); LL.remove();

    // ---- color.randomize
    T.desel(c); r = T.run("layer.shape", { kind: "rect", fill: [1, 1, 1] }); var S1 = c.layer(r.result.index); r = T.run("layer.shape", { kind: "ellipse", fill: [1, 1, 1] }); var S2 = c.layer(r.result.index);
    T.desel(c); S1.selected = true; S2.selected = true; K.selected = true;
    var PAL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    r = T.run("color.randomize", { palette: PAL, seed: 42 });
    function fillOf(L) { return L.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").value; }
    T.eq("randomize: palette colours, neighbours differ, locked skipped", r.ok && !near3(fillOf(S1), fillOf(S2)) && (near3(fillOf(S1), PAL[0]) || near3(fillOf(S1), PAL[1]) || near3(fillOf(S1), PAL[2])) && r.result.skipped.length === 1, true);
    var again = r.result.colored[0].color.toString(); T.undo();
    T.eq("randomize undo", near3(fillOf(S1), [1, 1, 1]) && near3(fillOf(S2), [1, 1, 1]), true);
    r = T.run("color.randomize", { palette: PAL, seed: 42 }); T.eq("randomize: same seed, same colours", r.ok && r.result.colored[0].color.toString() === again, true); T.undo();
    refuse("randomize empty palette", "color.randomize", { palette: [] });

    // ---- keys.easeSide
    var EZ = solid("EZ"), op = TG(EZ).property("ADBE Opacity"); op.setValuesAtTimes([1, 2, 3], [0, 100, 50]);
    T.desel(c); op.setSelectedAtKey(2, true);
    var in2 = op.keyInTemporalEase(2)[0].influence;
    r = T.run("keys.easeSide", { side: "out", x1: 0.3, y1: 0 });
    T.eq("easeSide out: only key 2 out side (influence 30, speed 0), in side kept", r.ok && Math.abs(op.keyOutTemporalEase(2)[0].influence - 30) < 0.01 && op.keyOutTemporalEase(2)[0].speed === 0 && Math.abs(op.keyInTemporalEase(2)[0].influence - in2) < 0.01, true);
    T.undo(); T.near("easeSide undo", op.keyOutTemporalEase(2)[0].influence, 16.666, 0.01);
    r = T.run("keys.easeSide", { side: "in", x2: 0.6, y2: 1 });
    T.eq("easeSide in: key 2 in influence 40", r.ok && Math.abs(op.keyInTemporalEase(2)[0].influence - 40) < 0.01 && r.result.sides === 1, true); T.undo();
    T.desel(c); op.setSelectedAtKey(1, false); op.setSelectedAtKey(2, false); op.setSelectedAtKey(3, true);
    refuse("easeSide out on the last key", "keys.easeSide", { side: "out", x1: 0.3, y1: 0 });

    // ---- expr.scan
    TG(EZ).property("ADBE Rotate Z").expression = "time * 10"; TG(EZ).property("ADBE Scale").expression = "badName()";
    T.desel(c); EZ.selected = true;
    r = T.run("expr.scan", {});
    T.eq("expr.scan lists both, with the error of the broken one", r.ok && r.result.count === 2 && r.result.expressions[0].property === "Transform > Scale" && r.result.expressions[0].error !== null && r.result.expressions[1].expression === "time * 10", true);
    T.desel(c); refuse("expr.scan nothing selected", "expr.scan", {});
});
