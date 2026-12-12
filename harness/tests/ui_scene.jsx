$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// A small disposable scene for clicking through the panel: footage, text, shape, solid.
T.main("ui_scene", function () {
    var G = AEW_ROOT + "/fixtures/generated";
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c = T.comp("T_ui", 1920, 1080, 5, 30); c.layers.addSolid([0.08, 0.09, 0.14], "BG", 1920, 1080, 1, 5);
    var L = c.layers.add(clip); L.property("ADBE Transform Group").property("ADBE Scale").setValue([60, 60, 100]);
    var tx = c.layers.addText("LEVEL UP"); var td = tx.property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.fontSize = 140; v.fillColor = [1, 0.85, 0.3]; td.setValue(v);
    tx.property("ADBE Transform Group").property("ADBE Position").setValue([620, 900]);
    T.desel(c); tx.selected = true; c.time = 1; T.ok("made", true);
});
