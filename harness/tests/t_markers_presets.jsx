$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("t_markers_presets", function () {
    var c = T.comp("T_markers", 1920, 1080, 20, 24000 / 1001), fd = c.frameDuration, r, mp = c.markerProperty, i;
    var manual = new MarkerValue("chorus"); mp.setValueAtTime(100 * fd, manual);

    r = T.run("markers.plan", { target: "comp", times: [1.0, 2.0, 2.001, 100 * fd + 0.004, 30] });
    T.eq("plan add", r.result.willAdd, 2); T.eq("plan skip clash", r.result.skippedExisting, 1); T.eq("plan no mutation", mp.numKeys, 1);
    r = T.run("markers.apply", { target: "comp", times: [1.0, 2.0, 2.001, 100 * fd + 0.004, 30] });
    T.eq("apply add", r.result.willAdd, 2); T.eq("apply total keys", mp.numKeys, 3);
    T.near("snapped to frame 24", mp.keyTime(1), 24 * fd, 1e-6); T.near("snapped to frame 48", mp.keyTime(2), 48 * fd, 1e-6);
    T.undo(); T.eq("apply single undo", mp.numKeys, 1);
    T.run("markers.apply", { target: "comp", times: [1.0, 2.0] });
    r = T.run("markers.apply", { target: "comp", times: [3.0] });
    T.eq("reapply replaced", r.result.willReplace, 2); T.eq("reapply keys", mp.numKeys, 2);
    var keptComment = ""; for (i = 1; i <= mp.numKeys; i++) if (mp.keyValue(i).comment === "chorus") keptComment = "chorus";
    T.eq("manual marker survives re-analysis", keptComment, "chorus");
    r = T.run("markers.apply", { target: "comp", times: [100 * fd], policy: "merge", replaceTagged: false });
    T.eq("merge count", r.result.mergedIntoExisting, 1);
    T.eq("merge keeps comment", mp.keyValue(mp.nearestKeyIndex(100 * fd)).comment, "chorus");
    r = T.run("markers.apply", { target: "comp", times: [] , replaceTagged: false});
    T.eq("empty times no-op", r.ok && r.result.willAdd === 0, true);

    var L1 = c.layers.addSolid([1, 0, 0], "L1", 100, 100, 1, 2), L2 = c.layers.addSolid([0, 1, 0], "L2", 100, 100, 1, 2), L3 = c.layers.addSolid([0, 0, 1], "L3", 100, 100, 1, 2);
    L1.locked = true; T.desel(c); L1.selected = true;
    r = T.run("markers.apply", { target: "layer", times: [1] });
    T.eq("locked layer refused", r.ok === false && r.code === "precondition", true);
    L1.locked = false;
    r = T.run("markers.apply", { target: "layer", times: [1, 2] });
    T.eq("layer markers", L1.property("ADBE Marker").numKeys, 2);
    T.eq("comp markers untouched by layer commit", mp.numKeys, 2);

    T.run("markers.apply", { target: "comp", times: [4.0, 5.0, 6.0] });
    c.time = 3.5; T.desel(c); L1.selected = true; L2.selected = true; L3.selected = true;
    r = T.run("layers.staggerToMarkers", {});
    T.ok("stagger ok", r.ok, r);
    T.near("stagger bottom layer first beat", L1.inPoint, Math.round(4.0 / fd) * fd, 1e-6);
    T.near("stagger top layer third beat", L3.inPoint, Math.round(6.0 / fd) * fd, 1e-6);
    T.undo(); T.near("stagger undo", L1.inPoint, 0, 1e-6);

    // ---------- presets / recipes
    var c2 = T.comp("T_presets", 1280, 720, 5, 30), S = c2.layers.addSolid([1, 1, 1], "S", 1280, 720, 1, 5), fxp = S.property("ADBE Effect Parade"), op = S.property("ADBE Transform Group").property("ADBE Opacity");
    T.desel(c2); S.selected = true;
    r = T.run("effect.add", { matchName: "ADBE Gaussian Blur 2", props: { "Blurriness": 12 } });
    T.ok("effect.add ok", r.ok, r); T.eq("effect added", fxp.numProperties, 1); T.undo(); T.eq("effect undo", fxp.numProperties, 0);

    r = T.run("recipe.run", { steps: [{ cmd: "layer.setProps", args: { props: { opacity: 50 } } }, { cmd: "effect.add", args: { matchName: "NOPE Missing FX", displayName: "Missing Glow" } }] });
    T.eq("recipe missing effect refused up front", r.ok === false && r.code === "precondition" && r.rolledBack === false, true);
    T.eq("recipe missing effect: nothing changed", op.value, 100);

    r = T.run("recipe.run", { steps: [{ cmd: "layer.setProps", args: { props: { opacity: 50 } } }, { cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2", props: { "No Such Param": 1 } } }] });
    T.eq("recipe step-2 failure rolled back", r.ok === false && r.rolledBack === true, true);
    T.eq("rollback restored opacity", op.value, 100); T.eq("rollback removed effect", fxp.numProperties, 0);

    r = T.run("recipe.run", { steps: [{ cmd: "layer.setProps", args: { props: { opacity: 50 } } }, { cmd: "effect.add", args: { matchName: "ADBE Gaussian Blur 2", props: { "Blurriness": 8 } } }] });
    T.eq("recipe success", r.ok && op.value === 50 && fxp.numProperties === 1, true);
    T.undo(); T.eq("recipe single undo", op.value === 100 && fxp.numProperties === 0, true);

    r = T.run("preset.applyFfx", { path: "C:/nope/missing.ffx" });
    T.eq("ffx missing refused", r.ok === false && r.code === "precondition", true);
    function findFfx(folder, depth) { var fs = folder.getFiles(), i, x; for (i = 0; i < fs.length; i++) { if (fs[i] instanceof File && /\.ffx$/i.test(fs[i].name)) return fs[i]; } if (depth > 0) for (i = 0; i < fs.length; i++) if (fs[i] instanceof Folder) { x = findFfx(fs[i], depth - 1); if (x) return x; } return null; }
    var ffx = findFfx(new Folder(Folder.appPackage.fsName + "/Presets/Image - Creative"), 1) || findFfx(new Folder(Folder.appPackage.fsName + "/Presets"), 2);
    if (ffx) {
        r = T.run("preset.applyFfx", { path: ffx.fsName });
        T.ok("ffx applied: " + decodeURI(ffx.name), r.ok && fxp.numProperties >= 0, r);
        T.undo();
    } else T.ok("ffx fixture found", false, "no .ffx under AE Presets");
    r = T.run("effects.available", { matchNames: ["ADBE Gaussian Blur 2", "NOPE"] });
    T.eq("effects.available", r.result["ADBE Gaussian Blur 2"] === true && r.result["NOPE"] === false, true);
});
