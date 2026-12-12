// Live tests: version 3 retiming (aew_retime.jsx): duplicate-frame remover, engines, smooth slow motion, speed ramps.
// Fixtures: fixtures/generated/media/dedupe (python worker/cadence/fixtures.py builds them). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v3_retime", function () {
    var D = AEW_ROOT + "/fixtures/generated/media/dedupe", r, before, i, fd = 1 / 30;
    var tf = new File(D + "/truth.json"); tf.open("r"); var truth = JSON.parse(tf.read()); tf.close();
    function imp(n) { return app.project.importFile(new ImportOptions(new File(D + "/" + n))); }
    var twos = imp("twos.mp4"), irr = imp("irregular.mp4"), ramp = imp("ramp_10s.mp4");
    var c = T.comp("V3_retime", 1920, 1080, 20, 30);
    function TR(L) { return L.property("ADBE Time Remapping"); }
    function only(L) { T.desel(c); L.selected = true; }
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.ok(label + " refused (precondition)", x.ok === false && x.code === "precondition", x); R.same(label + ": refusal leaves project unchanged", before); return x; }
    function shown(L, t) { return Math.round(TR(L).valueAtTime(t, false) * 30 + 1e-6); } // source frame on screen at comp time t

    // ================= frames.dedupe "remove" on drawings on twos
    var A = c.layers.add(twos); A.name = "twos";
    only(A);
    r = T.run("frames.dedupe", { keepFrames: truth["twos.mp4"].keep, sourceFps: 30, mode: "remove" });
    T.ok("dedupe remove ok", r.ok, r);
    T.eq("remove: 60 frames, 30 unique, 30 removed", r.ok && r.result.sourceFrames === 60 && r.result.uniqueFrames === 30 && r.result.duplicatesRemoved === 30, true);
    T.ok("remove: time remap on, 30 hold keys", A.timeRemapEnabled && TR(A).numKeys === 30 && TR(A).keyOutInterpolationType(15) === KeyframeInterpolationType.HOLD, TR(A).numKeys);
    T.near("remove: layer now 1.0 s (each unique frame one comp frame)", A.outPoint - A.inPoint, 1.0, 1e-6);
    var okFrames = true, bad = null;
    for (i = 0; i < 30; i++) { var sf = shown(A, i * fd + fd / 2); if (sf !== 2 * i) { okFrames = false; bad = { k: i, got: sf }; break; } }
    T.ok("remove: comp frame k shows source frame 2k (sampled mid-frame)", okFrames, bad);
    T.ok("remove: undo info stored in the layer comment", A.comment.indexOf("[AEW dedupe]") === 0, A.comment);
    refuse("dedupe twice", "frames.dedupe", { keepFrames: truth["twos.mp4"].keep, sourceFps: 30, mode: "remove" });
    T.undo();
    T.eq("remove: one Ctrl+Z restores (remap off, 2 s, no comment)", !A.timeRemapEnabled && Math.abs(A.outPoint - 2) < 1e-6 && A.comment === "", true);

    // ================= "even" on irregular holds, with a comment of the editor's own, then Remove KF
    var B = c.layers.add(irr); B.name = "irregular"; B.comment = "my own note";
    only(B);
    var keepI = truth["irregular.mp4"].keep;
    r = T.run("frames.dedupe", { keepFrames: keepI, sourceFps: 30, mode: "even" });
    T.ok("dedupe even ok", r.ok, r);
    T.eq("even: 47 frames, 20 unique, span kept", r.ok && r.result.uniqueFrames === 20 && r.result.duplicatesRemoved === 27 && Math.abs(B.outPoint - 47 * fd) < 1e-6, true);
    var mono = true, okKeys = true, seen = {};
    for (i = 1; i <= TR(B).numKeys; i++) { if (Math.abs(TR(B).keyValue(i) * 30 - keepI[i - 1]) > 1e-3) okKeys = false; var kt = TR(B).keyTime(i) / fd; if (Math.abs(kt - Math.round(kt)) > 1e-4) okKeys = false; }
    for (i = 0; i < 47; i++) { var s = shown(B, i * fd + fd / 2); if (i && s < shown(B, (i - 1) * fd + fd / 2)) mono = false; seen[s] = 1; }
    var nSeen = 0; for (var q in seen) if (seen.hasOwnProperty(q)) nSeen++;
    T.ok("even: keys on whole comp frames, values = the unique source frames", okKeys && TR(B).numKeys === 20, TR(B).numKeys);
    T.ok("even: every unique frame is on screen, in order", mono && nSeen === 20, nSeen);
    T.ok("even: comment keeps the editor's note", B.comment.indexOf("my own note\n[AEW dedupe]") === 0, B.comment);
    r = T.run("frames.dedupeUndo", {});
    T.ok("Remove KF ok", r.ok, r);
    T.eq("Remove KF: remap off, in/out and comment restored", !B.timeRemapEnabled && Math.abs(B.inPoint) < 1e-6 && Math.abs(B.outPoint - 47 * fd) < 1e-6 && B.comment === "my own note", true);
    T.undo(); T.ok("Remove KF is one undo step", B.timeRemapEnabled && TR(B).numKeys === 20, B.timeRemapEnabled);
    T.undo(); T.eq("undo the dedupe too", B.timeRemapEnabled, false);

    // ================= trimmed layer: starts on a held frame
    A.inPoint = 5 * fd; A.outPoint = 25 * fd; only(A);
    r = T.run("frames.dedupe", { keepFrames: truth["twos.mp4"].keep, sourceFps: 30, mode: "remove" });
    T.ok("trimmed: 20 frames shown (5..24) -> 11 unique starting with frame 4", r.ok && r.result.sourceFrames === 20 && r.result.uniqueFrames === 11 && shown(A, 5 * fd + fd / 2) === 4 && shown(A, 6 * fd + fd / 2) === 6, r);
    T.near("trimmed: in point kept, 11 frames long", A.outPoint, 16 * fd, 1e-6);
    T.undo(); A.inPoint = 0; A.outPoint = 2;

    // ================= refusals
    only(A); A.stretch = 50;
    refuse("dedupe a stretched layer", "frames.dedupe", { keepFrames: [0, 2], sourceFps: 30 });
    A.stretch = 100; A.inPoint = 0; A.outPoint = 2;
    refuse("dedupe with a wrong frame rate", "frames.dedupe", { keepFrames: truth["twos.mp4"].keep, sourceFps: 24 });
    refuse("dedupe with a decreasing frame list", "frames.dedupe", { keepFrames: [0, 4, 2], sourceFps: 30 });
    var all60 = []; for (i = 0; i < 60; i++) all60.push(i);
    refuse("dedupe when nothing repeats", "frames.dedupe", { keepFrames: all60, sourceFps: 30 });
    refuse("Remove KF on an untouched layer", "frames.dedupeUndo", {});
    A.selected = true; B.selected = true;
    refuse("dedupe with two layers selected", "frames.dedupe", { keepFrames: [0, 2], sourceFps: 30 });
    only(A); A.locked = true;
    refuse("dedupe a locked layer", "frames.dedupe", { keepFrames: [0, 2], sourceFps: 30 });
    A.locked = false;
    A.remove(); B.remove();

    // ================= engines
    r = T.run("retime.engines", {});
    T.ok("engines ok", r.ok, r);
    var tw = r.ok ? r.result.twixtor : null;
    T.ok("info engines found", true, r.ok ? r.result.engines : null);
    T.ok("engines: 7 ramp presets listed for the panel", r.ok && r.result.presets.length === 7, null);
    if (tw) T.ok("engines: Twixtor Pro first, with its Speed % parameter", tw.matchName === "Twixtor 45" && tw.speedParam && tw.speedParam.matchName === "Twixtor 45-0005" && r.result.auto === "twixtor", tw);
    else T.ok("info: Twixtor not installed, auto = Pixel Motion", r.result.auto === "pixelMotion", r.result);

    // ================= retime.smooth
    var S = c.layers.add(ramp); S.name = "smooth"; only(S);
    r = T.run("retime.smooth", { speed: 50, engine: "pixelMotion" });
    T.ok("smooth pixelMotion ok", r.ok, r);
    T.ok("pixelMotion: stretch 200, in 0, out 20 (comp end not a limit; source 10 s -> 20 s), Pixel Motion, comp blending on", S.stretch === 200 && Math.abs(S.inPoint) < 1e-6 && Math.abs(S.outPoint - 20) < 1e-4 && S.frameBlendingType === FrameBlendingType.PIXEL_MOTION && c.frameBlending, { st: S.stretch, i: S.inPoint, o: S.outPoint, fb: S.frameBlendingType });
    T.undo(); T.eq("pixelMotion undo", S.stretch === 100 && Math.abs(S.outPoint - 10) < 1e-6 && S.frameBlendingType === FrameBlendingType.NO_FRAME_BLEND, true);
    S.startTime = 1; S.inPoint = 3; S.outPoint = 5; only(S); // trimmed: source 2..4 s visible
    r = T.run("retime.smooth", { speed: 25, engine: "frameMix" });
    T.ok("frameMix on a trimmed layer: in stays 3, first visible source frame still 2 s, span x4, Frame Mix", r.ok && Math.abs(S.inPoint - 3) < 1e-6 && Math.abs((S.inPoint - S.startTime) * 100 / S.stretch - 2) < 1e-6 && Math.abs(S.outPoint - 11) < 1e-4 && S.frameBlendingType === FrameBlendingType.FRAME_MIX, { st: S.startTime, i: S.inPoint, o: S.outPoint, s: S.stretch });
    T.undo(); T.eq("frameMix undo", S.stretch === 100 && S.startTime === 1 && Math.abs(S.inPoint - 3) < 1e-6, true);
    S.startTime = 0; S.inPoint = 0; S.outPoint = 10;
    if (tw) {
        only(S);
        r = T.run("retime.smooth", { speed: 50, engine: "auto" });
        T.ok("auto picks Twixtor", r.ok && r.result.engine === "twixtor", r);
        var fx = S.property("ADBE Effect Parade").property(1);
        T.ok("Twixtor: effect added, Speed % 50, remap on, layer 20 s, no AE frame blending", fx && fx.matchName === "Twixtor 45" && fx.property("Twixtor 45-0005").value === 50 && S.timeRemapEnabled && Math.abs(S.outPoint - 20) < 1e-4 && S.frameBlendingType === FrameBlendingType.NO_FRAME_BLEND, { o: S.outPoint });
        r = T.run("retime.smooth", { speed: 40, engine: "twixtor" });
        T.ok("Twixtor again: same effect re-used, Speed % 40, length from the 100% span (25 s, not compounded)", r.ok && S.property("ADBE Effect Parade").numProperties === 1 && S.property("ADBE Effect Parade").property(1).property("Twixtor 45-0005").value === 40 && Math.abs(S.outPoint - 25) < 1e-4, { r: r, o: S.outPoint });
        T.undo(); T.undo();
        T.eq("Twixtor undo (2 steps)", S.property("ADBE Effect Parade").numProperties === 0 && !S.timeRemapEnabled && Math.abs(S.outPoint - 10) < 1e-6, true);
    }
    only(S);
    refuse("smooth speed 0", "retime.smooth", { speed: 0 });
    refuse("smooth unknown engine", "retime.smooth", { speed: 50, engine: "optical" });
    S.locked = true; only(S);
    refuse("smooth on a locked layer only", "retime.smooth", { speed: 50, engine: "pixelMotion" });
    S.locked = false;

    // ================= retime.ramp: every preset, speed curve sampled
    function sampleCheck(name, L, res, pre) {
        var tr = TR(L), src = ramp.duration, h = fd / 16, keys = res.keys, inside = true, monoOk = true, worst = 0, where = null, j, u, k;
        var rev = name === "reverseBounce";
        for (var t = L.inPoint; t <= L.outPoint; t += fd / 8) {
            var v = tr.valueAtTime(t, false), v2 = tr.valueAtTime(t + fd / 8, false);
            if (v < -1e-4 || v > src + 1e-4) inside = false;
            var inRev = rev && t >= keys[1].time - 1e-6 && t + fd / 8 <= keys[2].time + 1e-6;
            if (!inRev && v2 < v - 1e-6 && t + fd / 8 <= L.outPoint) monoOk = false;
            if (inRev && v2 > v + 1e-6) monoOk = false;
        }
        T.ok(name + ": source time stays inside the clip", inside, null);
        T.ok(name + ": source time monotonic" + (rev ? " (forward, backward inside the bounce, forward)" : ""), monoOk, null);
        var nk = pre.keys.length;
        for (j = 0; j + 1 < nk; j++) {
            var ta = keys[j].time, tb = keys[j + 1].time, a = keys[j].speed, b = keys[j + 1].speed, cAvg = (keys[j + 1].value - keys[j].value) / (tb - ta);
            for (k = 1; k < 10; k++) {
                u = k / 10; var tt = ta + u * (tb - ta), got = (tr.valueAtTime(tt + h, false) - tr.valueAtTime(tt - h, false)) / (2 * h), want = AEW.retimeHermiteSpeed(a, b, cAvg, u);
                var err = Math.abs(got - want); if (err > worst) { worst = err; where = { seg: j, u: u, got: got, want: want }; }
            }
        }
        T.ok(name + ": sampled speed follows the planned curve (max error < 0.01 = 1%)", worst < 0.01, where);
        var pre0 = (tr.valueAtTime(keys[0].time - 0.3 + h, false) - tr.valueAtTime(keys[0].time - 0.3 - h, false)) / (2 * h);
        T.near(name + ": 100% before the ramp", pre0, 1, 0.005);
        var last = keys[nk - 1], tailWant = res.tailSpeed / 100;
        if (last.time + 0.2 < L.outPoint) { var post = (tr.valueAtTime(last.time + 0.2 + h, false) - tr.valueAtTime(last.time + 0.2 - h, false)) / (2 * h); T.near(name + ": tail speed " + res.tailSpeed + "% after the ramp", post, tailWant, 0.005); }
        var hk = fd / 512; // one-sided and tiny: the speed curve has a corner at a key, a central difference would average it
        for (j = 0; j < nk; j++) { var at = keys[j].time, sp = (tr.valueAtTime(at + hk, false) - tr.valueAtTime(at, false)) / hk; if (Math.abs(sp - keys[j].speed) > 0.01) { T.ok(name + ": speed at key " + j, false, { got: sp, want: keys[j].speed }); break; } }
    }
    var presets = T.run("retime.engines", {}).result.presets;
    for (i = 0; i < presets.length; i++) {
        var P = presets[i], L = c.layers.add(ramp); L.name = "ramp " + P.id; only(L); c.time = 4;
        r = T.run("retime.ramp", { preset: P.id, minSpeed: 25, maxSpeed: 300, at: "playhead" });
        T.ok(P.id + ": ramp ok", r.ok, r);
        if (!r.ok) { L.remove(); continue; }
        var anchorT = r.result.window[0] + P.anchor * (r.result.window[1] - r.result.window[0]);
        T.ok(P.id + ": anchor on the playhead (within one frame), Pixel Motion on", Math.abs(anchorT - 4) <= fd + 1e-6 && L.frameBlendingType === FrameBlendingType.PIXEL_MOTION, { anchor: anchorT, window: r.result.window });
        sampleCheck(P.id, L, r.result, P);
        if (P.id === "slowHit") T.near("slowHit: 25% in the held middle", (TR(L).valueAtTime(4 + fd / 16, false) - TR(L).valueAtTime(4 - fd / 16, false)) / (fd / 8), 0.25, 0.005);
        if (P.id === "smoothStop") T.ok("smoothStop: frozen after the stop, layer keeps its old end", Math.abs(TR(L).valueAtTime(6, false) - TR(L).valueAtTime(8, false)) < 1e-6 && Math.abs(L.outPoint - 10) < 1e-6, L.outPoint);
        if (P.id === "rampIn") T.near("rampIn: out point = where the source ends at the 25% tail speed", L.outPoint, r.result.window[1] + (ramp.duration - r.result.keys[2].value) / 0.25, 1e-3);
        T.undo();
        T.eq(P.id + ": one Ctrl+Z restores the layer", !L.timeRemapEnabled && Math.abs(L.outPoint - 10) < 1e-6 && L.frameBlendingType === FrameBlendingType.NO_FRAME_BLEND, true);
        L.remove();
    }
    // two ramps on one layer: the first one's keys before the second stay, no jump
    var Two = c.layers.add(ramp); Two.name = "two ramps"; only(Two); c.time = 2;
    r = T.run("retime.ramp", { preset: "slowHit", lengthFrames: 24, minSpeed: 50 });
    var k1 = TR(Two).numKeys; c.time = 6;
    var r2 = T.run("retime.ramp", { preset: "flash", lengthFrames: 10, minSpeed: 25, maxSpeed: 250 });
    T.ok("second ramp ok", r.ok && r2.ok, r2);
    var jump = 0; for (var t2 = 0; t2 < 9; t2 += fd / 8) { var dv = Math.abs(TR(Two).valueAtTime(t2 + fd / 8, false) - TR(Two).valueAtTime(t2, false)); if (dv > jump) jump = dv; }
    T.ok("second ramp: first ramp's 4 keys kept, no jump in source time (max step < 2.5x speed)", TR(Two).numKeys === 1 + 4 + 5 + 1 && jump < 2.5 * fd / 8 + 1e-4, { keysAfterFirst: k1, keys: TR(Two).numKeys, maxStep: jump });
    T.undo(); T.undo(); T.eq("both ramps undone", Two.timeRemapEnabled, false);

    // ramp refusals
    only(Two); c.time = 0.1;
    refuse("ramp starting before the layer", "retime.ramp", { preset: "slowHit" });
    c.time = 9.5;
    refuse("ramp past the source end (fast speeds)", "retime.ramp", { preset: "rampOut", lengthFrames: 120, maxSpeed: 800 });
    c.time = 4;
    refuse("ramp unknown preset", "retime.ramp", { preset: "warp" });
    refuse("ramp min speed 200%", "retime.ramp", { preset: "slowHit", minSpeed: 200 });
    refuse("ramp too short", "retime.ramp", { preset: "flash", lengthFrames: 3 });
    Two.stretch = 150; only(Two);
    refuse("ramp on a stretched layer", "retime.ramp", { preset: "slowHit" });
    Two.stretch = 100;
});
