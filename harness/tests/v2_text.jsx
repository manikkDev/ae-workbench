// Live tests: v2 text commands (aew_text.jsx). Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_text", function () {
    var r, before, fd = 1 / 30, i;
    var c = T.comp("V2_text", 1920, 1080, 10, 30);
    function DP(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function txt(s, font, size) { var L = c.layers.addText(s), d = DP(L).value; d.font = font || "ArialMT"; d.fontSize = size || 100; d.justification = ParagraphJustification.LEFT_JUSTIFY; DP(L).setValue(d); L.inPoint = 1; L.outPoint = 6; return L; }
    function anims(L) { return L.property("ADBE Text Properties").property("ADBE Text Animators"); }
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    var T1 = txt("Hello world"), T2 = txt("Second", "SegoeUI-Bold", 50), LK = txt("Locked one"), SO = c.layers.addSolid([1, 1, 1], "Solid", 10, 10, 1, 10);
    LK.locked = true;

    // ---- text.animate
    var RISE = { id: "rise-by-char", name: "Rise in by character", group: "in", durationFrames: 20, basedOn: "chars",
        from: { opacity: 0, position: [0, 40], scale: [100, 100], rotation: 0, tracking: 0, blur: [0, 0] },
        selector: { animate: "start", shape: "rampUp", easeHigh: 0, easeLow: 0, randomize: false, smoothness: 100 }, ease: [0.2, 0.7, 0.2, 1] };
    T.desel(c); T1.selected = true; T2.selected = true; LK.selected = true; SO.selected = true;
    r = T.run("text.animate", { preset: RISE, at: "in" });
    T.ok("text.animate ok", r.ok, r);
    var an = anims(T1).property(1), ap = an.property("ADBE Text Animator Properties"), sel = an.property("ADBE Text Selectors").property(1), adv = sel.property("ADBE Text Range Advanced");
    T.eq("animator added and named", anims(T1).numProperties === 1 && an.name === "Rise in by character", true);
    T.eq("animator got the 6 listed properties (AE lists every animator property in the group, so the result list is the record)", r.result.layers[0].props.join(","), "opacity,position,scale,rotation,tracking,blur");
    T.eq("from values: opacity 0, position y 40 (100 px type)", ap.property("ADBE Text Opacity").value === 0 && ap.property("ADBE Text Position 3D").value[1] === 40, true);
    T.near("position scaled for 50 px type on T2", anims(T2).property(1).property("ADBE Text Animator Properties").property("ADBE Text Position 3D").value[1], 20, 1e-6);
    var sp = sel.property("ADBE Text Percent Start");
    T.eq("range selector Start keyed 0 -> 100 over 20 frames from the in point", sp.numKeys === 2 && sp.keyValue(1) === 0 && sp.keyValue(2) === 100 && Math.abs(sp.keyTime(1) - 1) < 1e-6 && Math.abs(sp.keyTime(2) - (1 + 20 * fd)) < 1e-6, true);
    T.eq("based on characters, ramp up shape", adv.property("ADBE Text Range Type2").value === 1 && adv.property("ADBE Text Range Shape").value === 2, true);
    T.near("selector ease out influence = x1*100", sp.keyOutTemporalEase(1)[0].influence, 20, 0.01);
    T.near("selector ease out speed = y1/x1 * 100/dur", sp.keyOutTemporalEase(1)[0].speed, (0.7 / 0.2) * 100 / (20 * fd), 0.01);
    T.eq("locked and non-text skipped", r.result.skipped.length === 2 && anims(LK).numProperties === 0, true);
    T.undo(); T.eq("text.animate undo: no animators", anims(T1).numProperties + anims(T2).numProperties, 0);
    // a cascade preset with static start/end, animating offset, at out
    var CAS = { id: "sink", name: "Sink out", group: "out", durationFrames: 15, basedOn: "words", from: { opacity: 0, position: [0, 30] },
        selector: { animate: "offset", shape: "rampDown", start: 0, end: 40, values: [-40, 100], easeLow: 100 }, ease: [0.4, 0, 0.2, 1] };
    T.desel(c); T1.selected = true;
    r = T.run("text.animate", { preset: CAS });
    sel = anims(T1).property(1).property("ADBE Text Selectors").property(1);
    var of = sel.property("ADBE Text Percent Offset");
    T.eq("cascade: offset keyed -40 -> 100, end static 40, words, ramp down", r.ok && of.numKeys === 2 && of.keyValue(1) === -40 && of.keyValue(2) === 100 && sel.property("ADBE Text Percent End").value === 40 && sel.property("ADBE Text Range Advanced").property("ADBE Text Range Type2").value === 3 && sel.property("ADBE Text Range Advanced").property("ADBE Text Range Shape").value === 3, true);
    T.near("cascade at out (default for out group): ends on the last visible frame", of.keyTime(2), 6 - fd, 1e-6);
    T.undo();
    c.time = 2; var LOOP = { id: "wave", name: "Wave", group: "loop", durationFrames: 30, basedOn: "chars", from: { position: [0, -20] }, selector: { animate: "offset", shape: "triangle", values: [-30, 100] }, ease: [0, 0, 1, 1] };
    r = T.run("text.animate", { preset: LOOP, at: "playhead" });
    of = anims(T1).property(1).property("ADBE Text Selectors").property(1).property("ADBE Text Percent Offset");
    T.eq("loop preset at playhead: offset keyed from 2 s with loopOut(cycle)", r.ok && Math.abs(of.keyTime(1) - 2) < 1e-6 && of.expression === 'loopOut("cycle")', true);
    T.undo();
    refuse("text.animate unknown property", "text.animate", { preset: { from: { glow: 1 } } });

    // ---- text.fonts / text.replaceFont
    r = T.run("text.fonts", {});
    var byF = {}; if (r.ok) for (i = 0; i < r.result.fonts.length; i++) byF[r.result.fonts[i].font] = r.result.fonts[i];
    T.eq("fonts: ArialMT x2 (incl. locked), SegoeUI-Bold x1", byF.ArialMT && byF.ArialMT.count === 2 && byF["SegoeUI-Bold"] && byF["SegoeUI-Bold"].count === 1, true);
    var KY = txt("Keyed"); DP(KY).setValueAtTime(1, DP(KY).value); DP(KY).setValueAtTime(2, DP(KY).value);
    r = T.run("text.replaceFont", { from: "ArialMT", to: "SegoeUI-Bold" });
    T.ok("replaceFont ok", r.ok, r);
    T.eq("replaceFont: T1 now SegoeUI-Bold (read back), not substituted", DP(T1).value.font === "SegoeUI-Bold" && r.result.substituted === false, true);
    T.eq("replaceFont: locked and keyframed layers reported, not changed", r.result.skipped.length === 2 && DP(LK).value.font === "ArialMT" && DP(KY).keyValue(1).font === "ArialMT", true);
    T.undo(); T.eq("replaceFont undo", DP(T1).value.font, "ArialMT");
    before = R.snap();
    r = T.run("text.replaceFont", { from: "ArialMT", to: "NoSuchFont-Xyz" });
    T.ok("missing target font: refused after AE substituted it, rolled back", r.ok === false && r.rolledBack === true && r.error.indexOf("not available") >= 0, r);
    T.eq("missing target font: T1 still ArialMT", DP(T1).value.font, "ArialMT"); R.same("missing target font: project unchanged", before);
    refuse("replaceFont font not used", "text.replaceFont", { from: "Nope-Regular", to: "ArialMT" });

    // ---- text.case
    T.desel(c); T1.selected = true; LK.selected = true; KY.selected = true;
    r = T.run("text.case", { mode: "upper" });
    T.eq("case upper; locked and keyed skipped", r.ok && DP(T1).value.text === "HELLO WORLD" && r.result.skipped.length === 2, true);
    T.undo(); T.eq("case undo", DP(T1).value.text, "Hello world");
    r = T.run("text.case", { mode: "title" }); T.eq("case title", r.ok && DP(T1).value.text === "Hello World", true); T.undo();
    var d1 = DP(T1).value; d1.text = "hELLO there. how ARE you"; DP(T1).setValue(d1);
    r = T.run("text.case", { mode: "sentence" }); T.eq("case sentence", r.ok && DP(T1).value.text === "Hello there. How are you", true); T.undo();
    d1 = DP(T1).value; d1.text = "Hello world"; DP(T1).setValue(d1);
    refuse("case bad mode", "text.case", { mode: "camel" });

    // ---- text.split
    var n0 = c.numLayers, rc0 = T1.sourceRectAtTime(c.time, false), p0 = T1.property("ADBE Transform Group").property("ADBE Position").value;
    T.desel(c); T1.selected = true; LK.selected = true;
    r = T.run("text.split", { by: "words" });
    T.ok("split words ok", r.ok, r);
    T.eq("split words: 2 layers, original hidden, locked skipped", c.numLayers === n0 + 2 && T1.enabled === false && r.result.skipped.length === 1, true);
    var w1 = c.layer(T1.name + " - Hello"), w2 = c.layer(T1.name + " - world");
    function leftOf(L) { return L.property("ADBE Transform Group").property("ADBE Position").value[0] + L.sourceRectAtTime(c.time, false).left; }
    T.near("split: first word starts where the original started", leftOf(w1), p0[0] + rc0.left, 1);
    T.near("split: second word ends where the original ended (approximate)", leftOf(w2) + w2.sourceRectAtTime(c.time, false).width, p0[0] + rc0.left + rc0.width, 3);
    T.undo(); T.eq("split undo", c.numLayers === n0 && T1.enabled === true, true);
    d1 = DP(T1).value; d1.text = "Line one\rLine two"; DP(T1).setValue(d1);
    r = T.run("text.split", { by: "lines" });
    var l2 = c.layer(T1.name + " - Line two");
    T.near("split lines: second line one leading lower", r.ok && l2.property("ADBE Transform Group").property("ADBE Position").value[1], p0[1] + (d1.autoLeading ? 120 : DP(T1).value.leading), 0.5);
    T.undo();
    d1 = DP(T1).value; d1.text = "Single"; DP(T1).setValue(d1);
    T.desel(c); T1.selected = true;
    refuse("split a single word", "text.split", { by: "words" });
});
