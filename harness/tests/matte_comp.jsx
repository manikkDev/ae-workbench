$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("matte_comp", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(AEW_ROOT + "/fixtures/generated/media/matte_src.mp4")));
    var c = T.comp("T_matte", 1280, 720, 5, 24), bg = c.layers.addSolid([0.9, 0.1, 0.6], "BG", 1280, 720, 1, 5), L = c.layers.add(clip);
    c.time = 0; T.desel(c); L.selected = true; T.ok("made", true, { dur: clip.duration });
});
