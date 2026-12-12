$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// Disposable comp with a real music track: layer starts 2 s into the comp and its first 3 s are trimmed off.
T.guard = function () {}; // reads one of the owner's music files (allowed), in a fresh untitled project
T.main("music_comp", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var f = new File(AEW_ROOT + "/fixtures/generated/media/music_a.wav"); // 45 s excerpt of a track from the owner's music folder
    var a = app.project.importFile(new ImportOptions(f));
    var c = app.project.items.addComp("T_music", 320, 180, 1, 40, 24000 / 1001); c.openInViewer();
    var L = c.layers.add(a); L.startTime = 2.0; L.inPoint = 5.0;
    c.workAreaStart = 5.0; c.workAreaDuration = 30.0;
    for (var i = 1; i <= c.numLayers; i++) c.layer(i).selected = false; L.selected = true;
    T.ok("made", true, { dur: a.duration, inPoint: L.inPoint, start: L.startTime });
});
