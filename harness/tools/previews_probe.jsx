// One-off probe for the preview pipeline: render/output templates, effect availability, fonts, render speed.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("previews_probe", function () {
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var c = app.project.items.addComp("probe", 1920, 1080, 1, 1, 24);
    var s = c.layers.addSolid([0.2, 0.3, 0.8], "bg", 1920, 1080, 1, 1);
    s.property("ADBE Effect Parade").addProperty("ADBE Glo2");
    var t = c.layers.addText("PROBE"), fonts = ["Arial-BoldMT", "Arial-Black", "SegoeUI-Black", "SegoeUI-Bold", "Impact", "Bahnschrift-Bold", "Verdana-Bold"], got = {}, i;
    for (i = 0; i < fonts.length; i++) { var td = t.property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.font = fonts[i]; td.setValue(v); got[fonts[i]] = td.value.font; }
    T.ok("info fonts", true, got);
    var rq = app.project.renderQueue.items.add(c), om = rq.outputModule(1);
    T.ok("info rq templates", true, rq.templates);
    T.ok("info om templates", true, om.templates);
    var gs = null; try { gs = rq.getSettings(GetSettingsFormat.STRING); } catch (e) { gs = "ERR " + e; }
    T.ok("info rq settings", true, gs);
    var os = null; try { os = om.getSettings(GetSettingsFormat.STRING); } catch (e) { os = "ERR " + e; }
    T.ok("info om settings", true, os);
    var d = new Folder(AEW_ROOT + "/harness/out/probe_render"); if (!d.exists) d.create();
    var tmpl = null; for (i = 0; i < om.templates.length; i++) if (/png/i.test(om.templates[i])) tmpl = om.templates[i];
    T.ok("info png template", !!tmpl, tmpl);
    if (tmpl) om.applyTemplate(tmpl);
    om.file = new File(d.fsName + "/f_[###].png");
    try { rq.setSettings({ "Resolution": [2, 2] }); T.ok("info setSettings resolution", true, rq.getSettings(GetSettingsFormat.STRING)["Resolution"]); } catch (e) { T.ok("info setSettings resolution", false, String(e)); }
    var t0 = new Date().getTime(); app.project.renderQueue.render();
    T.ok("info render 24 frames 1080 half (s)", true, (new Date().getTime() - t0) / 1000);
    var fl = d.getFiles("*.png"); T.ok("info files", true, fl.length + " " + (fl.length ? fl[0].name + " " + fl[0].length : ""));
    var names = ["ADBE Exposure2","ADBE Invert","ADBE Brightness & Contrast 2","ADBE Radial Blur","ADBE Turbulent Displace","ADBE Posterize Time","ADBE Glo2","ADBE Tile","ADBE Motion Blur","ADBE Geometry2","ADBE Gaussian Blur 2","ADBE Mosaic","ADBE Wave Warp","CC Force Motion Blur","ADBE OFMotionBlur","ADBE Timewarp","ADBE Echo","ADBE Drop Shadow","CC Light Rays","ADBE Ramp","ADBE HUE SATURATION","ADBE Unsharp Mask2","ADBE Box Blur2","ADBE PhotoFilterPS","ADBE Noise","ADBE Vibrance","ADBE Tritone","ADBE Bulge","ADBE Simple Choker","ADBE Sharpen","Twixtor 45","PEDG2","Smart Motion Blur 3.x","Universe_Distort_Chromatic_Aberration","Universe_Distort_Camera_Shake_Pro","ADBE Leave Color","ADBE Tint","ADBE Threshold2","ADBE Posterize","ADBE Find Edges","CC Vignette","ADBE 4ColorGradient","ADBE Fractal Noise","ADBE Slider Control","ADBE Color Control","ADBE Checkbox Control","ADBE Fill","ADBE Linear Wipe","ADBE Venetian Blinds","ADBE Point Control","ADBE Layer Control","ADBE Angle Control","ADBE Dropdown Control"];
    var ix = {}, miss = []; for (i = 0; i < app.effects.length; i++) ix[app.effects[i].matchName] = 1;
    for (i = 0; i < names.length; i++) if (!ix[names[i]]) miss.push(names[i]);
    T.ok("info missing effects", true, miss);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
