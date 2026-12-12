$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
// One representative session in a disposable "today" project, timed step by step (host side).
T.main("session", function () {
    var G = AEW_ROOT + "/fixtures/generated", steps = [], r, i;
    function step(name, clicks, fn) { var t0 = new Date().getTime(), out = fn(); steps.push({ step: name, panelInteractions: clicks, ms: new Date().getTime() - t0, ok: out !== false, note: typeof out === "string" ? out : "" }); }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var clip = app.project.importFile(new ImportOptions(new File(G + "/media/clip_a.mp4"))), mus = app.project.importFile(new ImportOptions(new File(G + "/media/music_a.wav")));
    var today = T.comp("T_Today", 1080, 1920, 30, 30), shot = today.layers.add(clip), music = today.layers.add(mus); music.moveToEnd();
    var paste, dup, root;
    step("Paste last week's title pack from the shelf (portable package)", 1, function () { paste = T.run("shelf.paste", { pkg: G + "/shelf/pkg_comps" }); return paste.ok ? paste.result.mediaRelinked + " media relinked" : false; });
    step("Duplicate the title independently", 2, function () { dup = T.run("dup.independent", { compIds: paste.result.rootIds }); root = dup.ok ? app.project.itemByID(dup.result.rootIds[0]) : null; return dup.ok ? dup.result.clones.length + " comps cloned, independent=" + dup.result.independent : false; });
    step("Revise the nested text in the copy (manual edit in AE)", 0, function () {
        var inner = null; for (i = 0; i < dup.result.clones.length; i++) if (dup.result.clones[i].from.indexOf("T_Inner") === 0) inner = app.project.itemByID(dup.result.clones[i].toId);
        var tl = null; for (i = 1; i <= inner.numLayers; i++) if (inner.layer(i) instanceof TextLayer) tl = inner.layer(i);
        var td = tl.property("ADBE Text Properties").property("ADBE Text Document"), v = td.value; v.text = "TODAY"; td.setValue(v);
        var orig = app.project.itemByID(dup.result.clones[0].fromId); return "original untouched: " + (orig.name !== root.name);
    });
    step("Drop the revised title into today's edit (manual drag in AE)", 0, function () { today.openInViewer(); var tl = today.layers.add(root); tl.startTime = 2; return true; });
    step("Null over the shot + adjustment layer (two pinned buttons)", 2, function () { T.desel(today); shot.selected = true; var a = T.run("layer.null"), b = T.run("layer.adjustment"); return a.ok && b.ok; });
    step("Retime: build the side-by-side comparison for the shot", 1, function () { today.openInViewer(); T.desel(today); shot.selected = true; r = T.run("retime.compare", { twixtor: false }); return r.ok ? r.result.variants.length + " variants" : false; });
    step("Undo the comparison (Ctrl+Z)", 1, function () { T.undo(); return true; });
    step("Try a suggested look on the shot (recipe), then revert", 2, function () { today.openInViewer(); T.desel(today); shot.selected = true; r = T.run("recipe.run", { steps: [{ cmd: "effect.add", args: { matchName: "ADBE Vibrance", props: { "Vibrance": 35 } } }] }); var n = shot.property("ADBE Effect Parade").numProperties; T.undo(); return r.ok && n === 1 && shot.property("ADBE Effect Parade").numProperties === 0; });
    today.openInViewer(); T.desel(today); music.selected = true; today.workAreaStart = 0; today.workAreaDuration = 30;
    var bad = 0; for (i = 0; i < steps.length; i++) if (!steps[i].ok) bad++;
    T.eq("all session steps succeeded", bad, 0); T.ok("info: steps", true, steps);
});
