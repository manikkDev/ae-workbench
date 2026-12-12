$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("t_keys_extras", function () {
    var G = AEW_ROOT + "/fixtures/generated", r, i;
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var c = T.comp("T_keys", 1920, 1080, 10, 24000 / 1001);
    var S = c.layers.addSolid([1, 0, 0], "S", 200, 200, 1, 10), tg = S.property("ADBE Transform Group");
    var op = tg.property("ADBE Opacity"), rot = tg.property("ADBE Rotate Z"), pos = tg.property("ADBE Position"), sc = tg.property("ADBE Scale");
    // opacity: 0,25,50,75,100 on a straight line -> 3 interior keys redundant
    op.setValuesAtTimes([0, 1, 2, 3, 4], [0, 25, 50, 75, 100]);
    // rotation: straight line 0..90 with a deliberate hold pair in the middle (equal values) and an eased key
    rot.setValuesAtTimes([0, 1, 2, 3, 4, 5, 6], [0, 30, 60, 60, 90, 120, 150]);
    var ez = new KeyframeEase(0, 60); rot.setTemporalEaseAtKey(6, [ez], [ez]);
    // scale: hold keys must never be touched
    sc.setValuesAtTimes([0, 1, 2, 3], [[100, 100, 100], [110, 110, 100], [120, 120, 100], [130, 130, 100]]);
    for (i = 1; i <= 4; i++) sc.setInterpolationTypeAtKey(i, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
    // position (spatial): collinear points, linear, zero tangents -> interior removable
    pos.setValuesAtTimes([0, 1, 2], [[100, 100, 0], [200, 200, 0], [300, 300, 0]]);
    for (i = 1; i <= 3; i++) { pos.setSpatialTangentsAtKey(i, [0, 0, 0], [0, 0, 0]); pos.setInterpolationTypeAtKey(i, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR); pos.setSpatialAutoBezierAtKey(i, false); pos.setSpatialContinuousAtKey(i, false); pos.setSpatialTangentsAtKey(i, [0, 0, 0], [0, 0, 0]); }
    T.desel(c); S.selected = true;
    r = T.run("keys.analyze");
    T.ok("analyze ok", r.ok, r);
    var by = {}; if (r.ok) for (i = 0; i < r.result.properties.length; i++) by[r.result.properties[i].property.split(" > ").pop()] = r.result.properties[i];
    T.eq("opacity: 3 removable", by["Opacity"] && by["Opacity"].removable, 3);
    T.eq("rotation: hold pair + eased key protected", by["Rotation"] && by["Rotation"].removable, 1);
    T.eq("scale holds: 0 removable", by["Scale"] && by["Scale"].removable, 0);
    T.eq("position: 1 removable", by["Position"] && by["Position"].removable, 1); T.ok("info: position reasons", true, by["Position"] ? by["Position"].protectedReasons : null);
    T.eq("analyze changed nothing", op.numKeys === 5 && rot.numKeys === 7, true);
    var mid = op.valueAtTime(1.37, true), rmid = rot.valueAtTime(2.5, true);
    r = T.run("keys.reduce");
    T.ok("reduce ok", r.ok, r);
    T.eq("reduce removed exactly 5", r.ok && r.result.removed, 5);
    T.eq("opacity keys 2", op.numKeys, 2); T.eq("rotation keys 6", rot.numKeys, 6); T.eq("scale keys 4", sc.numKeys, 4); T.eq("position keys 2", pos.numKeys, 2);
    T.near("opacity curve identical between frames", op.valueAtTime(1.37, true), mid, 1e-4);
    T.near("rotation hold preserved", rot.valueAtTime(2.5, true), rmid, 1e-4);
    T.undo(); T.eq("reduce single undo", op.numKeys === 5 && rot.numKeys === 7 && pos.numKeys === 3, true);
    // an expression that reads key count protects everything
    var S2 = c.layers.addSolid([0, 1, 0], "S2", 50, 50, 1, 10); S2.property("ADBE Transform Group").property("ADBE Opacity").expression = 'thisComp.layer("S").transform.opacity.numKeys * 10';
    T.desel(c); S.selected = true;
    r = T.run("keys.analyze");
    T.eq("expression reading numKeys protects all", r.ok && r.result.removableTotal, 0);
    S2.remove();

    // ---------- extras
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4")));
    var c2 = T.comp("T_retime", 1280, 720, 6, 60), L = c2.layers.add(clip); L.stretch = 200; c2.time = 2;
    T.desel(c2); L.selected = true;
    r = T.run("retime.set", { mode: "frameMix" });
    T.eq("retime.set frameMix", r.ok && L.frameBlendingType === FrameBlendingType.FRAME_MIX && c2.frameBlending, true); T.undo();
    var n0 = app.project.numItems;
    r = T.run("retime.compare", {});
    T.ok("retime.compare ok", r.ok, r);
    T.ok("info: compare variants", true, r.ok ? r.result.variants : null);
    T.eq("original layer untouched by compare", L.frameBlendingType === FrameBlendingType.NO_FRAME_BLEND && L.stretch === 200, true);
    T.undo(); T.eq("compare single undo", app.project.numItems, n0);
    c2.openInViewer(); L.stretch = 100; T.desel(c2); L.selected = true;
    r = T.run("cadence.apply", { keepFrames: [0, 2, 4, 6, 8, 10], sourceFps: 30 });
    T.ok("cadence.apply ok", r.ok, r);
    T.eq("cadence: derived layer + original kept, video off", c2.numLayers === 2 && c2.layer(2).enabled === false && c2.layer(1).timeRemapEnabled === true, true);
    T.eq("cadence: hold keys", c2.layer(1).property("ADBE Time Remapping").numKeys, 6);
    T.undo(); T.eq("cadence undo", c2.numLayers === 1 && c2.layer(1).enabled === true, true);

    T.desel(c2); L.selected = true;
    r = T.run("matte.attach", { firstFile: G + "/media/seq/bars_0001.png", fps: 30, label: "test" });
    T.ok("matte.attach ok", r.ok, r);
    T.eq("matte attached as alpha track matte", c2.numLayers === 2 && c2.layer(2).trackMatteType === TrackMatteType.ALPHA && c2.layer(1).isTrackMatte, true);
    T.undo(); T.eq("matte undo", c2.numLayers === 1 && L.trackMatteType === TrackMatteType.NO_TRACK_MATTE, true);

    var c3 = T.comp("T_anchor", 1000, 1000, 2, 30), A = c3.layers.addSolid([1, 1, 0], "A", 200, 100, 1, 2), at = A.property("ADBE Transform Group");
    at.property("ADBE Rotate Z").setValue(90); at.property("ADBE Scale").setValue([200, 200, 100]);
    function corner() { var p = at.property("ADBE Position").value, a = at.property("ADBE Anchor Point").value, s = at.property("ADBE Scale").value[0] / 100, rr = at.property("ADBE Rotate Z").value * Math.PI / 180, dx = (0 - a[0]) * s, dy = (0 - a[1]) * s; return [p[0] + dx * Math.cos(rr) - dy * Math.sin(rr), p[1] + dx * Math.sin(rr) + dy * Math.cos(rr)]; }
    var k0 = corner(); T.desel(c3); A.selected = true;
    r = T.run("anchor.move", { x: "left", y: "top" });
    var k1 = corner();
    T.eq("anchor moved to top-left", r.ok && at.property("ADBE Anchor Point").value[0] === 0 && at.property("ADBE Anchor Point").value[1] === 0, true);
    T.near("appearance kept x (rotated + scaled)", k1[0], k0[0], 0.001); T.near("appearance kept y", k1[1], k0[1], 0.001);
    T.undo();
    r = T.run("layers.rename", { base: "Shot", preview: true });
    T.eq("rename preview changes nothing", r.ok && r.result.changes[0].to === "Shot 01" && A.name === "A", true);
    // promoted additions: align, effects toggle, easing
    c3.openInViewer(); T.desel(c3); at.property("ADBE Rotate Z").setValue(0); A.selected = true;
    r = T.run("align.to", { x: "center", y: "bottom", safe: "title" });
    var ar = A.sourceRectAtTime(0, false), bottom = at.property("ADBE Position").value[1] + (ar.top + ar.height - at.property("ADBE Anchor Point").value[1]) * at.property("ADBE Scale").value[1] / 100;
    T.near("align: bottom edge sits on the title-safe line", bottom, 900, 0.01); T.undo();
    A.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); A.property("ADBE Effect Parade").addProperty("ADBE Exposure2"); A.property("ADBE Effect Parade").property(2).enabled = false;
    r = T.run("fx.toggle", {}); T.eq("fx off: only the enabled one recorded", r.ok && r.result.effects === 1 && A.property("ADBE Effect Parade").property(1).enabled === false, true);
    r = T.run("fx.toggle", {}); T.eq("fx restore: back on, the one I had off stays off", r.ok && r.result.state === "restored" && A.property("ADBE Effect Parade").property(1).enabled === true && A.property("ADBE Effect Parade").property(2).enabled === false, true);
    var ao = at.property("ADBE Opacity"); ao.setValuesAtTimes([0, 1], [0, 100]); ao.selected = true; ao.setSelectedAtKey(1, true); ao.setSelectedAtKey(2, true);
    r = T.run("ease.apply", { preset: "snappy" });
    T.eq("ease applied to 2 keys, values kept", r.ok && r.result.keys === 2 && ao.keyValue(2) === 100 && ao.keyInInterpolationType(2) === KeyframeInterpolationType.BEZIER, true);
    T.near("ease influence", ao.keyInTemporalEase(2)[0].influence, 85, 0.01); T.undo();
    r = T.run("audit.project"); T.ok("audit ok", r.ok && r.result.missingFootage.length === 0, r);
    T.desel(c2); c2.openInViewer(); L.selected = true;
    r = T.run("roto.guided"); T.ok("info: roto guided", r.ok, r.ok ? { effectAdded: r.result.effectAdded } : r);
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
});
