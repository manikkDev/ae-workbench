// Reviewer: Duplicate Independently edge cases. NOT YET RUN (AE was blocked by a modal when written).
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_dup", function () {
    var r, i, ms;
    function cloneOf(res, fromId) { for (var k = 0; k < res.clones.length; k++) if (res.clones[k].fromId === fromId) return app.project.itemByID(res.clones[k].toId); return null; }

    // 1. two DIFFERENT comps both named "Child" in one graph, plus an expression in the root naming comp("Child")
    var c1 = T.comp("Child", 100, 100, 5, 30), c2 = T.comp("Child", 200, 200, 5, 30); c1.layers.addSolid([1, 0, 0], "red", 100, 100, 1, 5); c2.layers.addSolid([0, 1, 0], "green", 200, 200, 1, 5);
    var root = T.comp("R_Root", 640, 360, 5, 30); root.layers.add(c1); root.layers.add(c2);
    var n = root.layers.addNull(); var sl = n.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); sl.property(1).expression = 'comp("Child").width';
    r = T.run("dup.independent", { compIds: [root.id] });
    T.ok("dup with two same-named children ok", r.ok, r);
    var nr = cloneOf(r.result, root.id);
    T.ok("each nested layer points at the clone of ITS OWN child (by identity)", nr.layer(3).source.id === cloneOf(r.result, c1.id).id && nr.layer(2).source.id === cloneOf(r.result, c2.id).id, null);
    T.eq("duplicate child names reported, independence not claimed", r.result.independent, false);
    T.near("clone's comp(\"Child\") expression evaluates like the original", nr.layer(1).property("ADBE Effect Parade").property(1).property(1).valueAtTime(0, false), sl.property(1).valueAtTime(0, false), 1e-6);
    T.ok("info clone expression text", true, nr.layer(1).property("ADBE Effect Parade").property(1).property(1).expression);
    T.undo();

    // 2. comp name containing a double quote, referenced with an escaped quote
    var q = T.comp('Q"x', 100, 100, 5, 30), qn = q.layers.addNull(); qn.name = "k"; qn.property("ADBE Transform Group").property("ADBE Opacity").setValue(37);
    var root2 = T.comp("R_Root2", 640, 360, 5, 30), s2 = root2.layers.addSolid([1, 1, 1], "s", 100, 100, 1, 5);
    s2.property("ADBE Transform Group").property("ADBE Opacity").expression = 'comp("Q\\"x").layer("k").transform.opacity';
    r = T.run("dup.independent", { compIds: [root2.id] });
    T.ok("escaped-quote reference: Q\"x cloned and retargeted", r.ok && r.result.clones.length === 2 && r.result.expressionsRetargeted === 1, r);
    if (r.ok) T.undo();

    // 3. value proof through an expression-only controller: equal before, clone edit never reaches the original
    var ctrl = T.comp("R_Ctrl", 100, 100, 5, 30), kn = ctrl.layers.addNull(); kn.name = "knob"; kn.property("ADBE Transform Group").property("ADBE Opacity").setValue(40);
    var root3 = T.comp("R_Root3", 640, 360, 5, 30), s3 = root3.layers.addSolid([1, 1, 1], "s", 100, 100, 1, 5), op3 = s3.property("ADBE Transform Group").property("ADBE Opacity");
    op3.expression = "comp('R_Ctrl').layer('knob').transform.opacity * 2";
    r = T.run("dup.independent", { compIds: [root3.id] });
    var nr3 = cloneOf(r.result, root3.id), nctrl = cloneOf(r.result, ctrl.id), nop = nr3.layer("s").property("ADBE Transform Group").property("ADBE Opacity");
    T.near("clone evaluates like original before edit", nop.valueAtTime(1, false), op3.valueAtTime(1, false), 1e-9);
    nctrl.layer("knob").property("ADBE Transform Group").property("ADBE Opacity").setValue(10);
    T.near("clone follows its own controller", nop.valueAtTime(1, false), 20, 1e-9);
    T.near("original unchanged after editing the clone's controller", op3.valueAtTime(1, false), 80, 1e-9);

    // 4. one nested comp used 50 times -> one clone; 200-comp chain speed
    var leaf = T.comp("R_Leaf", 100, 100, 5, 30); leaf.layers.addSolid([1, 0, 0], "x", 100, 100, 1, 5);
    var many = T.comp("R_Many", 640, 360, 5, 30); for (i = 0; i < 50; i++) many.layers.add(leaf);
    r = T.run("dup.independent", { compIds: [many.id] });
    T.ok("50 uses -> 2 clones, 50 relinked", r.ok && r.result.clones.length === 2 && r.result.layersRelinked === 50, r && r.result ? { clones: r.result.clones.length, relinked: r.result.layersRelinked } : r);
    var prev = T.comp("R_Chain_0", 100, 100, 5, 30); prev.layers.addSolid([0, 0, 1], "b", 100, 100, 1, 5);
    for (i = 1; i < 200; i++) { var cc = app.project.items.addComp("R_Chain_" + i, 100, 100, 1, 5, 30); cc.layers.add(prev); prev = cc; }
    var items0 = app.project.numItems;
    ms = R.ms(function () { r = T.run("dup.independent", { compIds: [prev.id] }); });
    T.ok("info 200-comp chain", r.ok, { ms: ms, clones: r.result && r.result.clones.length, relinked: r.result && r.result.layersRelinked });
    T.ok("200-chain under 30 s", ms < 30000, ms);
    T.undo(); T.eq("200-chain: one undo restores item count", app.project.numItems, items0);
});
