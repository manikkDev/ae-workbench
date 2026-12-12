$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Diamond: T_Root -> T_BranchA -> T_Child, T_Root -> T_BranchB -> T_Child; T_Child reads a slider from T_Ctrl by expression only.
T.build = function () {
    var ctrl = T.comp("T_Ctrl", 100, 100, 5, 30), cn = ctrl.layers.addNull(); cn.name = "ctl";
    var sl = cn.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); sl.name = "Size"; sl.property(1).setValue(40);
    var child = T.comp("T_Child", 640, 360, 5, 30), tx = child.layers.addText("ORIGINAL"); tx.name = "title";
    tx.property("ADBE Transform Group").property("ADBE Scale").expression = 'var s = comp("T_Ctrl").layer("ctl").effect("Size")("Slider"); [s*2, s*2]';
    child.layers.addSolid([0.2, 0.2, 0.8], "bg", 640, 360, 1, 5).moveToEnd();
    var A = T.comp("T_BranchA", 1280, 720, 5, 30); A.layers.add(child);
    var B = T.comp("T_BranchB", 1280, 720, 5, 30); B.layers.add(child); B.layer(1).locked = true;
    var root = T.comp("T_Root", 1920, 1080, 5, 30); root.layers.add(A); root.layers.add(B);
    return { ctrl: ctrl, child: child, A: A, B: B, root: root };
};
T.main("t_dup", function () {
    var x = T.build(), r, i, items0 = app.project.numItems;
    x.root.openInViewer();
    r = T.run("dup.plan", { compIds: [x.root.id] });
    T.eq("plan finds 5 comps", r.result.comps.length, 5);
    T.eq("plan flags expression-only comp", r.result.expressionOnly.length === 1 && r.result.expressionOnly[0] === "T_Ctrl", true);
    T.eq("plan made no changes", app.project.numItems, items0);

    r = T.run("dup.independent", { compIds: [x.root.id] });
    T.ok("dup ok", r.ok, r);
    T.eq("5 clones", r.result.clones.length, 5);
    T.eq("project grew by 5 comps + folder", app.project.numItems, items0 + 6);
    var m = {}; for (i = 0; i < r.result.clones.length; i++) m[r.result.clones[i].from] = app.project.itemByID(r.result.clones[i].toId);
    var nRoot = m["T_Root"], nA = m["T_BranchA"], nB = m["T_BranchB"], nChild = m["T_Child"], nCtrl = m["T_Ctrl"];
    T.eq("root->A clone", nRoot.layer(2).source.id, nA.id); T.eq("root->B clone", nRoot.layer(1).source.id, nB.id);
    T.eq("A->child clone", nA.layer(1).source.id, nChild.id);
    T.eq("B->SAME child clone (diamond)", nB.layer(1).source.id, nChild.id);
    T.eq("locked layer relinked and still locked", nB.layer(1).locked, true);
    T.eq("clone expression points at cloned controller", nChild.layer("title").property("ADBE Transform Group").property("ADBE Scale").expression.indexOf('comp("' + nCtrl.name + '")') >= 0, true);
    T.eq("original expression untouched", x.child.layer("title").property("ADBE Transform Group").property("ADBE Scale").expression.indexOf('comp("T_Ctrl")') >= 0, true);
    T.eq("original links untouched", x.A.layer(1).source.id === x.child.id && x.root.layer(1).source.id === x.B.id, true);
    T.eq("declared independent", r.result.independent, true);

    // edit the copy: title text + controller
    var td = nChild.layer("title").property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.text = "EDITED"; td.setValue(v);
    nCtrl.layer("ctl").property("ADBE Effect Parade").property(1).property(1).setValue(80);
    T.eq("original text unchanged", x.child.layer("title").property("ADBE Text Properties").property("ADBE Text Document").value.text, "ORIGINAL");
    T.eq("original controller unchanged", x.ctrl.layer("ctl").property("ADBE Effect Parade").property(1).property(1).value, 40);
    T.near("copy scale follows copy controller", nChild.layer("title").property("ADBE Transform Group").property("ADBE Scale").valueAtTime(0, false)[0], 160, 0.01);
    T.near("original scale follows original controller", x.child.layer("title").property("ADBE Transform Group").property("ADBE Scale").valueAtTime(0, false)[0], 80, 0.01);
    T.undo(); T.undo(); // the two manual edits
    T.undo();           // the duplicate: one step
    T.eq("single undo restores item count", app.project.numItems, items0);
    T.eq("undo restores references", x.A.layer(1).source.id === x.child.id, true);

    // unresolved: dynamic comp() target must be reported and independence not claimed
    x.child.layer("bg").property("ADBE Transform Group").property("ADBE Opacity").expression = 'var n = "T_" + "Ctrl"; comp(n).layer("ctl").effect("Size")("Slider")';
    r = T.run("dup.independent", { compIds: [x.root.id] });
    T.eq("dynamic reference reported", r.ok && r.result.unresolved.length >= 1 && r.result.independent === false, true);
    T.undo();
    // two roots at once
    r = T.run("dup.independent", { compIds: [x.A.id, x.B.id] });
    T.eq("multi-root shares one child clone", r.ok && r.result.clones.length === 4 && r.result.rootIds.length === 2, true);
    T.undo(); T.eq("multi-root undo", app.project.numItems, items0);
});
