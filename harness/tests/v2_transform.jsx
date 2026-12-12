// Live tests: v2 transform commands (aew_transform.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_transform", function () {
    var c = T.comp("V2_transform", 1920, 1080, 10, 30), r, before;
    function solid(name, w, h, x, y) { var s = c.layers.addSolid([1, 1, 1], name, w, h, 1, 10); s.property("ADBE Transform Group").property("ADBE Position").setValue([x, y]); return s; }
    function P(L) { return L.property("ADBE Transform Group").property("ADBE Position"); }
    function S(L) { return L.property("ADBE Transform Group").property("ADBE Scale"); }
    function left(L) { return AEW.bounds(L, c.time).l; }
    function cxOf(L) { var b = AEW.bounds(L, c.time); return b.l + b.w / 2; }
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    var A = solid("A", 200, 100, 300, 200), B = solid("B", 100, 100, 800, 600), K = solid("K", 50, 50, 1500, 900);
    K.locked = true;

    // ---- align.to: frame (v1 behaviour) and selection
    T.desel(c); A.selected = true;
    r = T.run("align.to", { x: "left", y: "top", safe: "action" });
    T.eq("align frame/action-safe: top-left at 5%", r.ok && Math.abs(left(A) - 96) < 0.01 && Math.abs(AEW.bounds(A, 0).t - 54) < 0.01, true); T.undo();
    T.eq("align frame undo", P(A).value.toString(), "300,200,0");
    T.desel(c); A.selected = true; B.selected = true; K.selected = true;
    r = T.run("align.to", { x: "left", to: "selection" });
    T.ok("align selection ok", r.ok, r);
    T.near("align selection: A left = union left (200)", left(A), 200, 0.01); T.near("align selection: B left = 200", left(B), 200, 0.01);
    T.eq("align selection: locked K skipped and unmoved", r.result.skipped.length === 1 && P(K).value[0] === 1500, true);
    T.eq("align selection: y untouched", P(B).value[1], 600);
    r = T.run("align.to", { y: "bottom", to: "selection" }); T.undo(); // second command undone alone
    T.near("one undo removes only the second align", left(B), 200, 0.01);
    T.undo(); T.eq("align selection undo restores both", P(A).value.toString() === "300,200,0" && P(B).value.toString() === "800,600,0", true);
    T.desel(c); A.selected = true; K.selected = true;
    refuse("align to selection with one movable layer", "align.to", { x: "left", to: "selection" });

    // ---- transform.center
    T.desel(c); A.selected = true; K.selected = true;
    r = T.run("transform.center", { axis: "x" });
    T.eq("center x: A centred, y kept, K skipped", r.ok && Math.abs(cxOf(A) - 960) < 0.01 && P(A).value[1] === 200 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("center undo", P(A).value.toString(), "300,200,0");
    refuse("center bad axis", "transform.center", { axis: "z" });

    // ---- distribute
    var D = solid("D", 300, 100, 1300, 400);
    T.desel(c); A.selected = true; B.selected = true; D.selected = true; K.selected = true;
    r = T.run("distribute", { axis: "x", by: "centers" });
    T.ok("distribute centers ok", r.ok, r);
    T.near("distribute centers: middle centre halfway", cxOf(B), (300 + 1300) / 2, 0.01);
    T.eq("distribute: ends stay, K skipped", P(A).value[0] === 300 && P(D).value[0] === 1300 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("distribute undo", P(B).value[0], 800);
    r = T.run("distribute", { axis: "x", by: "gaps" });
    var gA = AEW.bounds(B, 0).l - (AEW.bounds(A, 0).l + AEW.bounds(A, 0).w), gB = AEW.bounds(D, 0).l - (AEW.bounds(B, 0).l + AEW.bounds(B, 0).w);
    T.near("distribute gaps: equal gaps", gA, gB, 0.01); T.undo();
    T.desel(c); A.selected = true; B.selected = true; K.selected = true;
    refuse("distribute with two movable layers", "distribute", { axis: "x" });
    D.remove();

    // ---- fit.toComp
    T.desel(c); A.selected = true; K.selected = true;
    r = T.run("fit.toComp", { mode: "fit" });
    T.eq("fit: uniform 960% (width-bound), K skipped", r.ok && Math.abs(S(A).value[0] - 960) < 0.001 && Math.abs(S(A).value[1] - 960) < 0.001 && r.result.skipped.length === 1, true);
    T.near("fit: centred", cxOf(A), 960, 0.01);
    T.undo(); T.eq("fit undo: scale and position back", S(A).value[0] === 100 && P(A).value.toString() === "300,200,0", true);
    r = T.run("fit.toComp", { mode: "fill" }); T.near("fill: 1080%", S(A).value[0], 1080, 0.001); T.undo();
    r = T.run("fit.toComp", { mode: "stretch" }); T.eq("stretch: 960% x 1080%", Math.abs(S(A).value[0] - 960) < 0.001 && Math.abs(S(A).value[1] - 1080) < 0.001, true); T.undo();
    refuse("fit bad mode", "fit.toComp", { mode: "zoom" });

    // ---- flip
    T.desel(c); A.selected = true; K.selected = true;
    r = T.run("flip", { axis: "h" });
    T.eq("flip h: x scale negated, position kept, K skipped", r.ok && S(A).value[0] === -100 && S(A).value[1] === 100 && P(A).value.toString() === "300,200,0" && r.result.skipped.length === 1, true);
    T.undo(); T.eq("flip undo", S(A).value[0], 100);
    refuse("flip bad axis", "flip", { axis: "d" });

    // ---- transform.reset
    var tg = A.property("ADBE Transform Group");
    P(A).setValue([10, 20]); S(A).setValue([50, 70, 100]); tg.property("ADBE Rotate Z").setValue(30); tg.property("ADBE Anchor Point").setValue([0, 0]);
    tg.property("ADBE Opacity").setValuesAtTimes([0, 1], [0, 100]);
    T.desel(c); A.selected = true; K.selected = true;
    r = T.run("transform.reset", {});
    T.ok("reset ok", r.ok, r);
    T.eq("reset: position, scale, rotation, anchor back to defaults", P(A).value.toString() === "960,540,0" && S(A).value.toString() === "100,100,100" && tg.property("ADBE Rotate Z").value === 0 && tg.property("ADBE Anchor Point").value.toString() === "100,50,0", true);
    T.eq("reset: keyed opacity skipped without removeKeys, locked K skipped", tg.property("ADBE Opacity").numKeys === 2 && r.result.skipped.length === 2, true);
    T.undo(); T.eq("reset undo", P(A).value.toString() === "10,20,0" && S(A).value[0] === 50 && tg.property("ADBE Rotate Z").value === 30 && tg.property("ADBE Anchor Point").value[0] === 0, true);
    r = T.run("transform.reset", { props: ["opacity"], removeKeys: true });
    T.eq("reset removeKeys: keys gone, 100%", r.ok && tg.property("ADBE Opacity").numKeys === 0 && tg.property("ADBE Opacity").value === 100, true);
    T.undo(); T.eq("reset removeKeys undo: keys back", tg.property("ADBE Opacity").numKeys === 2 && tg.property("ADBE Opacity").keyValue(1) === 0, true);
    refuse("reset unknown prop", "transform.reset", { props: ["glow"] });
    while (tg.property("ADBE Opacity").numKeys) tg.property("ADBE Opacity").removeKey(1);

    // ---- transform.nudgeScale
    T.desel(c); A.selected = true; B.selected = true; K.selected = true;
    S(B).setValuesAtTimes([0, 2], [[100, 100, 100], [200, 200, 100]]); c.time = 1;
    r = T.run("transform.nudgeScale", { percent: 10 });
    T.eq("nudge +10%: A 50 -> 55, K skipped", r.ok && Math.abs(S(A).value[0] - 55) < 0.001 && r.result.skipped.length === 1, true);
    T.eq("nudge keyed B: key added at playhead", S(B).numKeys === 3 && Math.abs(S(B).valueAtTime(1, false)[0] - 165) < 0.001, true);
    T.undo(); T.eq("nudge undo", S(A).value[0] === 50 && S(B).numKeys === 2, true);
    refuse("nudge zero", "transform.nudgeScale", { percent: 0 });
    T.desel(c); K.selected = true;
    refuse("nudge only locked", "transform.nudgeScale", { percent: 10 });
});
