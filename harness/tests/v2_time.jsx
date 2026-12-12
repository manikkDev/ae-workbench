// Live tests: v2 time commands (aew_time.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_time", function () {
    var G = AEW_ROOT + "/fixtures/generated", r, before, fd = 1 / 30;
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c = T.comp("V2_time", 1920, 1080, 10, 30);
    function solid(name) { var s = c.layers.addSolid([1, 1, 1], name, 100, 100, 1, 10); s.outPoint = 2; return s; }
    function OP(L) { return L.property("ADBE Transform Group").property("ADBE Opacity"); }
    function clear() { var i; for (i = 1; i <= c.numLayers; i++) { var L = c.layer(i), lk = L.locked; L.locked = false; L.selected = false; var o = OP(L); for (var k = 1; k <= o.numKeys; k++) o.setSelectedAtKey(k, false); o.selected = false; L.locked = lk; } }
    function selKeys(p, ks) { if (!ks.length) p.selected = true; for (var k = 0; k < ks.length; k++) p.setSelectedAtKey(ks[k], true); } // selecting the property itself would select all its keys
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    var C = solid("C"), B = solid("B"), A = solid("A"), K = solid("K"); K.locked = true; // stack: K, A, B, C
    var F = c.layers.add(clip); F.name = "F"; F.moveToEnd(); var srcDur = clip.duration;
    OP(A).setValuesAtTimes([0.5, 1.5], [0, 100]);

    // ---- time.sequence
    clear(); A.selected = true; B.selected = true; C.selected = true; K.selected = true;
    r = T.run("time.sequence", { offsetFrames: 6, order: "stack", from: "first" });
    T.ok("sequence ok", r.ok, r);
    T.eq("sequence: A stays, B +6f, C +12f", Math.abs(A.inPoint) < 1e-6 && Math.abs(B.inPoint - 0.2) < 1e-6 && Math.abs(C.inPoint - 0.4) < 1e-6, true);
    T.eq("sequence: content moves with the layer (B out 2.2), locked K skipped", Math.abs(B.outPoint - 2.2) < 1e-6 && r.result.skipped.length === 1 && K.inPoint === 0, true);
    T.undo(); T.eq("sequence undo", B.inPoint === 0 && C.inPoint === 0 && B.startTime === 0, true);
    r = T.run("time.sequence", { offsetFrames: 0, overlapFrames: 3, order: "reverse" });
    T.eq("sequence end-to-end reverse order: B starts 3f before C ends", r.ok && Math.abs(C.inPoint) < 1e-6 && Math.abs(B.inPoint - (2 - 3 * fd)) < 1e-6 && Math.abs(A.inPoint - (B.outPoint - 3 * fd)) < 1e-6, true);
    T.near("sequence: A's keys moved with it", OP(A).keyTime(1), A.startTime + 0.5, 1e-6);
    T.undo();
    refuse("sequence bad order", "time.sequence", { order: "random" });

    // ---- time.trim
    clear(); c.time = 1; A.selected = true; K.selected = true;
    r = T.run("time.trim", { to: "playheadIn" });
    T.eq("trim playheadIn: in 1, out 2, start unchanged, K skipped", r.ok && Math.abs(A.inPoint - 1) < 1e-6 && Math.abs(A.outPoint - 2) < 1e-6 && A.startTime === 0 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("trim undo", A.inPoint, 0);
    clear(); F.selected = true; r = T.run("time.trim", { to: "comp" });
    T.eq("trim to comp clamps footage to its source", r.ok && r.result.trimmed[0].clampedToSource === (srcDur < 10) && Math.abs(F.outPoint - Math.min(10, srcDur)) < 0.05, true);
    T.undo();
    refuse("trim bad target", "time.trim", { to: "middle" });

    // ---- time.moveTo
    clear(); c.time = 5; A.selected = true; K.selected = true;
    r = T.run("time.moveTo", { edge: "out", at: "playhead" });
    T.eq("moveTo out: A out at 5, in at 3, K skipped", r.ok && Math.abs(A.outPoint - 5) < 1e-6 && Math.abs(A.inPoint - 3) < 1e-6 && r.result.skipped.length === 1, true);
    T.undo(); T.eq("moveTo undo", A.startTime === 0 && A.outPoint === 2, true);
    refuse("moveTo bad edge", "time.moveTo", { edge: "mid" });

    // ---- time.split
    clear(); c.time = 1; var n0 = c.numLayers; A.selected = true; B.selected = true; K.selected = true; B.startTime = 3;
    r = T.run("time.split", {});
    T.ok("split ok", r.ok, r);
    T.ok("split: one new layer, A ends at 1, copy starts at 1 and ends at 2", c.numLayers === n0 + 1 && Math.abs(A.outPoint - 1) < 1e-6 && Math.abs(r.result.split[0].second[0] - 1) < 1e-6 && Math.abs(r.result.split[0].second[1] - 2) < 1e-6, r);
    T.eq("split: B (playhead outside) and locked K skipped", r.result.skipped.length, 2);
    T.undo(); T.eq("split undo", c.numLayers === n0 && A.outPoint === 2, true);
    clear(); B.selected = true;
    refuse("split with playhead outside every layer", "time.split", {});
    B.startTime = 0;

    // ---- time.reverse
    clear(); F.selected = true; A.selected = true; K.selected = true;
    var S0 = F.startTime, lo0 = Math.min(F.inPoint, F.outPoint), hi0 = Math.max(F.inPoint, F.outPoint);
    r = T.run("time.reverse", {});
    T.ok("reverse ok", r.ok, r);
    var lo1 = Math.min(F.inPoint, F.outPoint), hi1 = Math.max(F.inPoint, F.outPoint);
    T.ok("reverse footage: negative stretch, same comp span (AE offsets reversed layers by ~1/3000 s)", F.stretch === -100 && Math.abs(lo1 - lo0) < 1e-3 && Math.abs(hi1 - hi0) < 1e-3, [lo0, hi0, lo1, hi1]);
    T.near("reverse footage: first visible frame shows the old last source time", (lo1 - F.startTime) / (F.stretch / 100), (hi0 - S0), 1e-3);
    T.eq("reverse solid: keys mirrored (0 now at 1.4667, 100 at 0.4667)", Math.abs(OP(A).keyTime(1) - (2 - fd - 1.5)) < 1e-4 && OP(A).keyValue(1) === 100 && Math.abs(OP(A).keyTime(2) - (2 - fd - 0.5)) < 1e-4 && OP(A).keyValue(2) === 0, true);
    T.eq("reverse: locked K skipped", r.result.skipped.length, 1);
    T.undo(); T.eq("reverse undo: stretch and keys back", F.stretch === 100 && F.startTime === S0 && OP(A).keyTime(1) === 0.5 && OP(A).keyValue(1) === 0, true);
    clear(); B.selected = true;
    refuse("reverse a solid without keys", "time.reverse", {});

    // ---- time.freeze
    clear(); c.time = 1; F.selected = true; B.selected = true; K.selected = true;
    r = T.run("time.freeze", {});
    T.ok("freeze ok", r.ok, r);
    var tr = F.property("ADBE Time Remapping");
    T.eq("freeze: remap on, one hold key with source time 1", F.timeRemapEnabled && tr.numKeys === 1 && Math.abs(tr.keyValue(1) - 1) < 1e-4 && tr.keyOutInterpolationType(1) === KeyframeInterpolationType.HOLD, true);
    T.eq("freeze: span kept, solid and locked skipped", Math.abs(Math.max(F.inPoint, F.outPoint) - hi0) < 1e-4 && r.result.skipped.length === 2, true);
    T.undo(); T.eq("freeze undo", F.timeRemapEnabled, false);
    clear(); B.selected = true;
    refuse("freeze a solid", "time.freeze", {});

    // ---- time.loop
    clear(); selKeys(OP(A), []); OP(K).setValuesAtTimes([0, 1], [0, 100]); K.locked = false; OP(K).selected = true; K.locked = true;
    r = T.run("time.loop", { mode: "pingpong", on: "selectedProps" });
    T.ok("loop props ok", r.ok, r);
    T.eq("loop: expression on A opacity, locked K skipped", OP(A).expression === 'loopOut("pingpong")' && OP(K).expression === "" && r.result.skipped.length === 1, true);
    T.undo(); T.eq("loop undo", OP(A).expression, "");
    clear(); OP(B).setValue(50); OP(B).setValueAtTime(1, 50); OP(B).selected = true;
    refuse("loop a property with one key", "time.loop", { on: "selectedProps" });
    while (OP(B).numKeys) OP(B).removeKey(1);
    clear(); F.selected = true;
    r = T.run("time.loop", { mode: "cycle", on: "timeRemap" });
    T.eq("loop time remap: enabled, expression, runs to comp end", r.ok && F.timeRemapEnabled && F.property("ADBE Time Remapping").expression === 'loopOut("cycle")' && Math.abs(F.outPoint - 10) < 1e-4, true);
    T.undo(); T.eq("loop time remap undo", F.timeRemapEnabled, false);
    K.locked = false; while (OP(K).numKeys) OP(K).removeKey(1); K.locked = true;

    // ---- time.stretchKeys
    clear(); selKeys(OP(A), [1, 2]);
    r = T.run("time.stretchKeys", { percent: 200 });
    T.eq("stretchKeys 200%: keys at 0.5 and 2.5, values kept", r.ok && OP(A).keyTime(1) === 0.5 && Math.abs(OP(A).keyTime(2) - 2.5) < 1e-6 && OP(A).keyValue(2) === 100, true);
    T.eq("stretchKeys: keys stay selected", OP(A).keySelected(1) && OP(A).keySelected(2), true);
    T.undo(); T.eq("stretchKeys undo", OP(A).keyTime(2), 1.5);
    clear();
    refuse("stretchKeys with nothing selected", "time.stretchKeys", { percent: 200 });

    // ---- keys.reverse
    OP(A).setTemporalEaseAtKey(1, OP(A).keyInTemporalEase(1), [new KeyframeEase(0, 80)]);
    OP(A).setTemporalEaseAtKey(2, [new KeyframeEase(0, 20)], OP(A).keyOutTemporalEase(2));
    clear(); selKeys(OP(A), [1, 2]);
    r = T.run("keys.reverse", {});
    T.eq("keys.reverse: values swapped in time", r.ok && OP(A).keyValue(1) === 100 && OP(A).keyValue(2) === 0 && OP(A).keyTime(1) === 0.5, true);
    T.near("keys.reverse: eases mirrored (out of first = old in of last)", OP(A).keyOutTemporalEase(1)[0].influence, 20, 1e-3);
    T.near("keys.reverse: in of last = old out of first", OP(A).keyInTemporalEase(2)[0].influence, 80, 1e-3);
    T.undo(); T.eq("keys.reverse undo", OP(A).keyValue(1) === 0 && Math.abs(OP(A).keyOutTemporalEase(1)[0].influence - 80) < 1e-3, true);
    clear(); selKeys(OP(A), [1]);
    var rk = refuse("keys.reverse with one key", "keys.reverse", {}); if (rk.ok) T.ok("info keys.reverse one key", true, rk);

    // ---- keys.stagger
    OP(B).setValuesAtTimes([0.5, 1.5], [0, 100]); K.locked = false; OP(K).setValuesAtTimes([0.5, 1.5], [0, 100]);
    clear(); selKeys(OP(A), [1, 2]); selKeys(OP(B), [1, 2]); selKeys(OP(K), [1, 2]); K.locked = true;
    r = T.run("keys.stagger", { offsetFrames: 5 });
    T.ok("stagger ok", r.ok, r);
    T.eq("stagger: A (first layer) stays, B shifted 5f", OP(A).keyTime(1) === 0.5 && Math.abs(OP(B).keyTime(1) - (0.5 + 5 * fd)) < 1e-6 && Math.abs(OP(B).keyTime(2) - (1.5 + 5 * fd)) < 1e-6, true);
    T.eq("stagger: locked K skipped and unchanged", r.result.skipped.length === 1 && OP(K).keyTime(1) === 0.5, true);
    T.undo(); T.eq("stagger undo", OP(B).keyTime(1), 0.5);
    refuse("stagger zero", "keys.stagger", { offsetFrames: 0 });
});
