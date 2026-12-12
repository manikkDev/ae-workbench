$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Real composited frames: independent duplicate (before / clone / edited clone / original after) and the shelf donor.
T.main("t_render_a", function () {
    var G = AEW_ROOT + "/fixtures/generated", R = new Folder(G + "/renders"); if (!R.exists) R.create();
    function png(comp, t, name) { var f = new File(R.fsName + "/" + name + ".png"); if (f.exists) f.remove(); comp.saveFrameToPng(t, f); }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var ctrl = T.comp("T_Ctrl", 100, 100, 5, 30), cn = ctrl.layers.addNull(); cn.name = "ctl";
    var sl = cn.property("ADBE Effect Parade").addProperty("ADBE Slider Control"); sl.name = "Size"; sl.property(1).setValue(40);
    var child = T.comp("T_Child", 640, 360, 5, 30), tx = child.layers.addText("ORIGINAL"); tx.name = "title";
    tx.property("ADBE Transform Group").property("ADBE Position").setValue([120, 200]);
    tx.property("ADBE Transform Group").property("ADBE Scale").expression = 'var s = comp("T_Ctrl").layer("ctl").effect("Size")("Slider"); [s*2, s*2]';
    child.layers.addSolid([0.2, 0.2, 0.8], "bg", 640, 360, 1, 5).moveToEnd();
    var A = T.comp("T_BranchA", 1280, 720, 5, 30); A.layers.add(child).property("ADBE Transform Group").property("ADBE Position").setValue([400, 250]);
    var B = T.comp("T_BranchB", 1280, 720, 5, 30); B.layers.add(child).property("ADBE Transform Group").property("ADBE Position").setValue([880, 470]);
    var root = T.comp("T_Root", 1280, 720, 5, 30); root.layers.add(A); var lb = root.layers.add(B); lb.blendingMode = BlendingMode.ADD;
    png(root, 1, "dup_original_before");
    var r = T.run("dup.independent", { compIds: [root.id] });
    T.ok("dup ok", r.ok, r.ok ? null : r);
    var m = {}, i; for (i = 0; i < r.result.clones.length; i++) m[r.result.clones[i].from] = app.project.itemByID(r.result.clones[i].toId);
    png(m["T_Root"], 1, "dup_clone_initial");
    var td = m["T_Child"].layer("title").property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.text = "EDITED"; td.setValue(v);
    m["T_Ctrl"].layer("ctl").property("ADBE Effect Parade").property(1).property(1).setValue(70);
    png(m["T_Root"], 1, "dup_clone_edited");
    png(root, 1, "dup_original_after");
    T.ok("frames requested", true, 4);
    // donor reference frame for the shelf test
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
    app.open(new File(G + "/ae/donor.aep"));
    for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i).name === "T_Title") png(app.project.item(i), 1, "shelf_donor");
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
