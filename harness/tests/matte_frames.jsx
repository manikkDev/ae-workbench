$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("matte_frames", function () {
    var c = null, i, R = AEW_ROOT + "/fixtures/generated/renders", fr = [0, 30, 59, 60, 61, 90, 119];
    for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i).name === "T_matte") c = app.project.item(i);
    var names = []; for (i = 1; i <= c.numLayers; i++) names.push(c.layer(i).name + "|" + (c.layer(i).isTrackMatte ? "matte" : (c.layer(i).trackMatteType === TrackMatteType.ALPHA ? "uses-alpha-matte" : "plain")) + "|start " + c.layer(i).startTime);
    for (i = 0; i < fr.length; i++) { var f = new File(R + "/matte_comp_" + fr[i] + ".png"); if (f.exists) f.remove(); c.saveFrameToPng(fr[i] / 24, f); }
    T.ok("info: layers", true, names);
});
