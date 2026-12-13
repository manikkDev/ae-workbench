$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Click-through helper: a precomp of the bars clip, selected in a main comp.
T.main("ui_precomp", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(AEW_ROOT + "/fixtures/generated/media/clip_a.mp4")));
    var pc = app.project.items.addComp("Shot precomp", clip.width, clip.height, 1, clip.duration, clip.frameRate); pc.layers.add(clip);
    var c = T.comp("Main", clip.width, clip.height, clip.duration, clip.frameRate), L = c.layers.add(pc);
    T.desel(c); L.selected = true; c.time = 1; T.ok("made", true);
});
