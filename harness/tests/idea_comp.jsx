$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("idea_comp", function () {
    var G = AEW_ROOT + "/fixtures/generated";
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c = T.comp("T_ideas", 1280, 720, 3, 30), L = c.layers.add(clip);
    var cap = c.layers.addText("caption line here"); cap.property("ADBE Transform Group").property("ADBE Position").setValue([400, 640]);
    T.desel(c); L.selected = true; T.ok("made", true);
});
