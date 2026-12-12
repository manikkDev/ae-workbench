$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Applies every starter recipe to a real layer of an accepted type in live AE, then undoes it.
T.main("t_recipes", function () {
    var G = AEW_ROOT + "/fixtures/generated", f = new File(AEW_ROOT + "/panel/data/recipes.json"); f.encoding = "UTF-8"; f.open("r"); var data = JSON.parse(f.read()); f.close();
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c = T.comp("T_recipes", 1280, 720, 5, 30), L = {};
    L.footage = c.layers.add(clip); L.text = c.layers.addText("Title"); L.solid = c.layers.addSolid([1, 0, 0], "S", 1280, 720, 1, 5);
    L.adjustment = c.layers.addSolid([1, 1, 1], "Adj", 1280, 720, 1, 5); L.adjustment.adjustmentLayer = true;
    L.shape = c.layers.addShape(); var pre = app.project.items.addComp("T_inner", 640, 360, 1, 5, 30); pre.layers.addSolid([0, 0, 1], "b", 640, 360, 1, 5); L.precomp = c.layers.add(pre);
    L["null"] = c.layers.addNull();
    var list = data.recipes, i, k, ok = 0, bad = [], third = [];
    for (i = 0; i < list.length; i++) {
        var r = list[i], types = (r.requires && r.requires.layerTypes) || ["footage"], layer = null;
        for (k = 0; k < types.length; k++) if (L[types[k]]) { layer = L[types[k]]; break; }
        if (!layer) { bad.push({ id: r.id, why: "no fixture layer for " + types.join(",") }); continue; }
        T.desel(c); layer.selected = true;
        var n0 = layer.property("ADBE Effect Parade").numProperties;
        var res = T.run("recipe.run", { steps: r.steps });
        if (res.ok) { ok++; T.undo(); if (layer.property("ADBE Effect Parade").numProperties !== n0) bad.push({ id: r.id, why: "undo did not restore effects" }); }
        else if (r.thirdParty) third.push({ id: r.id, why: res.error });
        else bad.push({ id: r.id, why: res.error, rolledBack: res.rolledBack });
    }
    T.eq("built-in recipes all apply and undo", bad.length, 0);
    T.ok("info: applied", true, { applied: ok, total: list.length });
    T.ok("info: failures", true, bad);
    T.ok("info: third-party not applied", true, third);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
