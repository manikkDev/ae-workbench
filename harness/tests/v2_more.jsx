// Live tests: SPEC-V2 section 9 host commands. Fresh project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("v2_more", function () {
    var G = AEW_ROOT + "/fixtures/generated", r, before, i, fd = 1 / 30;
    var c = T.comp("V2_more", 1920, 1080, 10, 30);
    function refuse(label, cmd, args) { before = R.snap(); var x = T.run(cmd, args); T.eq(label + " refused (precondition)", x.ok === false && x.code === "precondition", true); R.same(label + " refusal leaves project unchanged", before); return x; }
    function TG(L) { return L.property("ADBE Transform Group"); }
    function DP(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function near3(a, b) { return Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4 && Math.abs(a[2] - b[2]) < 1e-4; }
    var A = c.layers.addSolid([1, 0, 0], "A", 200, 100, 1, 10), B = c.layers.addSolid([0, 1, 0], "B", 100, 100, 1, 10), K = c.layers.addSolid([0, 0, 1], "K", 50, 50, 1, 10);
    K.locked = true; // stack K, B, A

    // ---- inspect.transform
    T.desel(c); r = T.run("inspect.transform", {}); T.eq("inspect: nothing selected", r.ok && r.result.layer === null && r.result.count === 0, true);
    TG(A).property("ADBE Rotate Z").setValue(15); TG(A).property("ADBE Opacity").setValuesAtTimes([0, 1], [0, 80]); c.time = 1;
    B.selected = true; A.selected = true;
    r = T.run("inspect.transform", {});
    T.eq("inspect: first selected (B) values", r.ok && r.result.layer === "B" && r.result.count === 2 && r.result.position.toString() === "960,540" && r.result.size.toString() === "100,100", true);
    T.desel(c); A.selected = true; r = T.run("inspect.transform", {});
    T.eq("inspect: A rotation, opacity at playhead, keyed flag, scale [x,y]", r.ok && r.result.rotation === 15 && Math.abs(r.result.opacity - 80) < 1e-6 && r.result.hasKeys.opacity === true && r.result.hasKeys.position === false && r.result.scale.length === 2, true);

    // ---- transform.set
    T.desel(c); A.selected = true; B.selected = true; K.selected = true; c.time = 0.5;
    r = T.run("transform.set", { position: [100, 200], rotation: 45, opacity: 50 });
    T.ok("transform.set ok", r.ok, r);
    T.eq("set: position and rotation on A and B, locked K skipped", TG(A).property("ADBE Position").value.toString() === "100,200,0" && TG(B).property("ADBE Rotate Z").value === 45 && TG(K).property("ADBE Position").value[0] === 960 && r.result.skipped.length === 1, true);
    T.eq("set: keyed opacity gets a key at the playhead, static one is set", TG(A).property("ADBE Opacity").numKeys === 3 && Math.abs(TG(A).property("ADBE Opacity").valueAtTime(0.5, false) - 50) < 1e-6 && TG(B).property("ADBE Opacity").numKeys === 0 && TG(B).property("ADBE Opacity").value === 50, true);
    T.undo(); T.eq("set undo", TG(A).property("ADBE Position").value[0] === 960 && TG(A).property("ADBE Opacity").numKeys === 2 && TG(B).property("ADBE Rotate Z").value === 0, true);
    TG(B).property("ADBE Scale").expression = "[50,50]";
    r = T.run("transform.set", { scale: [10, -10], relative: true });
    T.ok("set relative scale: A 110/90, B expression skipped", r.ok && Math.abs(TG(A).property("ADBE Scale").value[0] - 110) < 1e-6 && Math.abs(TG(A).property("ADBE Scale").value[1] - 90) < 1e-6 && r.result.skipped.length === 2, TG(A).property("ADBE Scale").value.toString());
    T.undo(); TG(B).property("ADBE Scale").expression = "";
    refuse("transform.set nothing given", "transform.set", {});
    refuse("transform.set opacity 150", "transform.set", { opacity: 150 });

    // ---- fx.manager
    var c2 = app.project.items.addComp("Other", 100, 100, 1, 5, 30), O = c2.layers.addSolid([1, 1, 1], "O", 100, 100, 1, 5);
    A.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); B.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); B.property("ADBE Effect Parade").addProperty("ADBE Fill");
    K.locked = false; K.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); K.locked = true; O.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2");
    c.openInViewer();
    r = T.run("fx.manager.list", { scope: "comp" });
    var rows = {}; if (r.ok) for (i = 0; i < r.result.effects.length; i++) rows[r.result.effects[i].matchName] = r.result.effects[i];
    T.eq("fx list comp: blur x3 on 3 layers, fill x1, total 4", r.ok && rows["ADBE Gaussian Blur 2"].total === 3 && rows["ADBE Gaussian Blur 2"].layers === 3 && rows["ADBE Fill"].total === 1 && r.result.totalEffects === 4, true);
    r = T.run("fx.manager.list", { scope: "project" }); T.eq("fx list project: 5 effects", r.ok && r.result.totalEffects === 5, true);
    r = T.run("fx.manager.set", { matchName: "ADBE Gaussian Blur 2", action: "disable", scope: "comp" });
    T.eq("fx set disable: 2 off, locked K skipped, other comp untouched", r.ok && r.result.affected === 2 && r.result.skippedLocked === 1 && !A.property("ADBE Effect Parade").property(1).enabled && O.property("ADBE Effect Parade").property(1).enabled, true);
    T.undo(); T.eq("fx set undo", A.property("ADBE Effect Parade").property(1).enabled, true);
    r = T.run("fx.manager.set", { matchName: "*", action: "delete", scope: "project" });
    T.eq("fx set delete all in project (locked kept)", r.ok && r.result.affected === 4 && B.property("ADBE Effect Parade").numProperties === 0 && O.property("ADBE Effect Parade").numProperties === 0 && K.property("ADBE Effect Parade").numProperties === 1, true);
    T.undo(); T.eq("fx delete undo", B.property("ADBE Effect Parade").numProperties === 2 && O.property("ADBE Effect Parade").numProperties === 1, true);
    refuse("fx set unknown effect", "fx.manager.set", { matchName: "ADBE Nope", action: "delete" });
    refuse("fx set bad action", "fx.manager.set", { matchName: "*", action: "explode" });

    // ---- layer.precomposeEach
    var items0 = app.project.numItems, n0 = c.numLayers;
    T.desel(c); A.selected = true; B.selected = true; K.selected = true;
    r = T.run("layer.precomposeEach", {});
    T.ok("precomposeEach ok", r.ok, r);
    T.eq("precomposeEach: two comps, same indices, named after the layers, locked skipped", r.ok && app.project.numItems === items0 + 2 && c.layer(2).source.name === "B Comp" && c.layer(3).source.name === "A Comp" && c.layer(1).name === "K" && r.result.skipped.length === 1 && c.numLayers === n0, true);
    T.eq("precomposeEach: effects moved inside (move all attributes)", c.layer(3).source.layer(1).property("ADBE Effect Parade").numProperties === 1, true);
    T.undo(); T.eq("precomposeEach undo", app.project.numItems === items0 && c.layer(3).name === "A" && c.layer(3).source instanceof FootageItem, true);
    A = c.layer("A"); B = c.layer("B"); // undoing a precompose re-creates the layers: old references are invalid
    T.desel(c); K.selected = true;
    refuse("precomposeEach only locked", "layer.precomposeEach", {});

    // ---- shape.inspect / shape.set
    T.desel(c); r = T.run("layer.shape", { kind: "rect", size: [200, 100], fill: [1, 0, 0] }); var SH = c.layer(r.result.index);
    T.desel(c); SH.selected = true; A.selected = true;
    r = T.run("shape.inspect", {});
    T.eq("shape.inspect: fill only", r.ok && r.result.count === 1 && r.result.layers[0].fills === 1 && r.result.layers[0].stroke === null && near3(r.result.layers[0].fill.color, [1, 0, 0]), true);
    r = T.run("shape.set", { strokeWidth: 7, strokeColor: [0, 0, 1], cap: "round", join: "bevel", dashes: [10, 5], trimEnd: 60, fillColor: [0, 1, 0] });
    T.ok("shape.set ok", r.ok, r);
    var si = T.run("shape.inspect", {}).result.layers[0];
    T.eq("shape.set: stroke and trim created, values set, solid skipped", si.strokes === 1 && si.stroke.width === 7 && si.stroke.cap === "round" && si.stroke.join === "bevel" && si.stroke.dashes && si.stroke.dashes[0] === 10 && si.stroke.dashes[1] === 5 && si.trim.end === 60 && near3(si.fill.color, [0, 1, 0]) && r.result.skipped.length === 1, true);
    T.undo(); si = T.run("shape.inspect", {}).result.layers[0];
    T.eq("shape.set undo", si.strokes === 0 && si.trims === 0 && near3(si.fill.color, [1, 0, 0]), true);
    r = T.run("shape.set", { fill: false }); T.eq("shape.set fill:false disables the fill", r.ok && SH.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property("ADBE Vector Graphic - Fill").enabled === false, true); T.undo();
    T.desel(c); A.selected = true;
    refuse("shape.set on a solid", "shape.set", { strokeWidth: 3 });
    T.desel(c); SH.selected = true; refuse("shape.set bad cap", "shape.set", { cap: "square" });

    // ---- gradient.apply lock
    T.desel(c); A.selected = true;
    r = T.run("gradient.apply", { type: "linear", colors: [[1, 1, 1], [0, 0, 0]], angle: 90, lock: true });
    var g = A.property("ADBE Effect Parade").property("AEW Gradient");
    T.eq("gradient lock: point expressions follow the bounds", r.ok && g.property("ADBE Ramp-0001").expressionEnabled && g.property("ADBE Ramp-0001").expressionError === "" && g.property("ADBE Ramp-0003").valueAtTime(0, false).toString() === "200,50", true);
    T.undo(); T.eq("gradient lock undo", A.property("ADBE Effect Parade").property("AEW Gradient"), null);

    // ---- text.split options
    var TX = c.layers.addText("One two three"), d = DP(TX).value; d.font = "ArialMT"; d.fontSize = 80; d.justification = ParagraphJustification.LEFT_JUSTIFY; DP(TX).setValue(d);
    TX.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator");
    n0 = c.numLayers; T.desel(c); TX.selected = true;
    r = T.run("text.split", { by: "words", controllerNull: true, order: "reverse" });
    T.ok("split options ok", r.ok, r);
    var ctl = c.layer(r.result.split[0].controller), p1 = c.layer(TX.name + " - One"), p3 = c.layer(TX.name + " - three");
    T.eq("split: controller null parents every piece, last piece on top, animators removed", ctl && ctl.nullLayer && p1.parent && p1.parent.index === ctl.index && p3.index < p1.index && p1.property("ADBE Text Properties").property("ADBE Text Animators").numProperties === 0 && c.numLayers === n0 + 4, true);
    T.undo(); T.eq("split options undo", c.numLayers, n0);
    r = T.run("text.split", { by: "words", keepAnimators: true });
    T.eq("split keepAnimators keeps them", r.ok && c.layer(TX.name + " - One").property("ADBE Text Properties").property("ADBE Text Animators").numProperties === 1, true); T.undo();
    refuse("split bad order", "text.split", { by: "words", order: "sideways" });

    // ---- text.counter
    c.time = 1; T.desel(c); n0 = c.numLayers;
    r = T.run("text.counter", { from: 0, to: 234567.5, durationFrames: 30, decimals: 1, prefix: "$", suffix: " M", grouping: "comma" });
    T.ok("counter ok", r.ok, r);
    var CT = r.ok ? c.layer(r.result.index) : null, src = CT ? DP(CT) : null;
    T.eq("counter: end text formatted with grouping", CT && src.valueAtTime(2.5, false).text === "$234,567.5 M", true);
    T.eq("counter: start text", CT && src.valueAtTime(0.5, false).text === "$0.0 M", true);
    T.eq("counter: slider keyed from the playhead", CT && CT.property("ADBE Effect Parade").property("Count").property(1).numKeys === 2 && Math.abs(CT.property("ADBE Effect Parade").property("Count").property(1).keyTime(1) - 1) < 1e-6, true);
    T.undo(); T.eq("counter undo", c.numLayers, n0);
    r = T.run("text.counter", { from: 0, to: 987654.3, grouping: "indian" }); T.eq("counter indian grouping", r.ok && DP(c.layer(r.result.index)).valueAtTime(9, false).text === "9,87,654", true); T.undo();
    r = T.run("text.counter", { from: 5000, to: -2500.25, decimals: 2, grouping: "dot", durationFrames: 10 }); T.eq("counter dot grouping, negative", r.ok && DP(c.layer(r.result.index)).valueAtTime(9, false).text === "-2.500,25", true); T.undo();
    refuse("counter beyond slider range", "text.counter", { to: 5e7 });

    // ---- subs.import
    n0 = c.numLayers;
    var subs = [{ start: 0.5, end: 2, text: "First line" }, { start: 2, end: 3.5, text: "Second\nline" }, { start: 20, end: 21, text: "after the end" }];
    r = T.run("subs.import", { entries: subs, position: "bottom", size: 40 });
    T.ok("subs ok", r.ok, r);
    var s1 = r.ok ? c.layer(r.result.layers[0].index) : null;
    T.ok("subs: 2 layers, timed from entries, third reported", r.ok && c.numLayers === n0 + 2 && Math.abs(s1.inPoint - 0.5) < 1e-6 && Math.abs(s1.outPoint - 2) < 1e-6 && r.result.skipped.length === 1, r);
    var srt = s1.sourceRectAtTime(1, false), sb = TG(s1).property("ADBE Position").value[1] + (srt.top + srt.height - TG(s1).property("ADBE Anchor Point").value[1]);
    T.near("subs: bottom edge on the 90% caption-safe line", sb, 1080 * 0.9, 0.5);
    T.eq("subs: second has a line break, centred", DP(c.layer(r.result.layers[1].index)).value.text === "Second\rline" && DP(s1).value.justification === ParagraphJustification.CENTER_JUSTIFY, true);
    T.undo(); T.eq("subs undo", c.numLayers, n0);
    refuse("subs over maxEntries", "subs.import", { entries: subs, maxEntries: 2 });
    refuse("subs bad entry", "subs.import", { entries: [{ start: 3, end: 1, text: "x" }] });

    // ---- project.importFile
    var items1 = app.project.numItems; n0 = c.numLayers; c.time = 2;
    r = T.run("project.importFile", { path: G + "/media/seq/bars_0001.png" });
    T.eq("importFile: item + layer at the playhead", r.ok && app.project.numItems === items1 + 1 && c.numLayers === n0 + 1 && Math.abs(c.layer(r.result.index).startTime - 2) < 1e-6, true);
    T.undo(); T.eq("importFile undo removes item and layer", app.project.numItems === items1 && c.numLayers === n0, true);
    refuse("importFile missing", "project.importFile", { path: G + "/media/none.png" });
    refuse("importFile project", "project.importFile", { path: G + "/ae/whatever.aep" });

    // ---- system.purge (last: it clears the undo history)
    R.user("user step", function () { c.layers.addNull().name = "USERNULL"; });
    r = T.run("system.purge", {});
    T.eq("purge ok and says it is not undoable", r.ok && r.result.undoable === false, true);
    T.undo(); var still = false; for (i = 1; i <= c.numLayers; i++) if (c.layer(i).name === "USERNULL") still = true;
    T.ok("info: after purge, Ctrl+Z " + (still ? "can no longer undo the previous step" : "still undid the previous step"), true, { previousStepStillThere: still });
});
