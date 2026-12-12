$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("make_comp", function () {
    var c = T.comp("T_ui", 1920, 1080, 10, 30);
    c.layers.addSolid([0.8, 0.2, 0.2], "Red", 1920, 1080, 1, 10); c.layers.addSolid([0.2, 0.8, 0.2], "Green", 600, 400, 1, 10);
    T.desel(c); T.ok("made", true, c.numLayers);
});
