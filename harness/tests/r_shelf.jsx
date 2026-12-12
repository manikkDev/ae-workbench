// Reviewer: shelf paste / removePaste receipts and broken packages. NOT YET RUN (AE was blocked by a modal when written).
// Saves only under fixtures/generated/review. Ends in a fresh empty project.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_rlib.jsx"));
R.main("r_shelf", function () {
    var G = AEW_ROOT + "/fixtures/generated/review", stamp = (new Date()).getTime(), r, before, i;
    new Folder(G).create(); new Folder(G + "/shelf").create();
    function copyPkg(src, dst, edit) { // linked packages hold only project.aep + manifest.json
        var d = new Folder(dst); d.create();
        (new File(src + "/project.aep")).copy(dst + "/project.aep");
        var mf = new File(src + "/manifest.json"); mf.encoding = "UTF-8"; mf.open("r"); var s = mf.read(); mf.close();
        var out = new File(dst + "/manifest.json"); out.encoding = "UTF-8"; out.open("w"); out.write(edit ? edit(s) : s); out.close();
    }
    function has(c, name) { for (var i = 1; i <= c.numLayers; i++) if (c.layer(i).name === name) return true; return false; }

    // donor project, saved inside fixtures/generated/review
    var donor = T.comp("R_Donor", 640, 360, 5, 30), tl = donor.layers.addText("PASTED"); tl.name = "Title";
    donor.layers.addSolid([0.2, 0.2, 0.8], "bg", 640, 360, 1, 5).moveToEnd();
    app.project.save(new File(G + "/r_shelf_donor_" + stamp + ".aep"));
    var pkgC = G + "/shelf/comps_" + stamp, pkgL = G + "/shelf/layers_" + stamp;
    r = T.run("shelf.capture", { dest: pkgC, compIds: [donor.id], saveFirst: false });
    T.ok("capture comps", r.ok, r);
    donor.openInViewer(); T.desel(donor); donor.layer("Title").selected = true;
    r = T.run("shelf.capture", { dest: pkgL, mode: "layers", saveFirst: false });
    T.ok("capture layers", r.ok, r);

    R.fresh(); // destination: unrelated, unsaved project
    var mine = T.comp("R_Mine", 1920, 1080, 10, 30); var myTitle = mine.layers.addText("MY OWN"); myTitle.name = "Title";
    var other = T.comp("R_UserOther", 100, 100, 5, 30);
    mine.openInViewer();

    // A. same package pasted 3 times, removed in order 2, 1, 3: each receipt removes only its own items
    var base = R.snap(), rec = [];
    for (i = 0; i < 3; i++) { r = T.run("shelf.paste", { pkg: pkgC }); T.ok("paste " + (i + 1), r.ok, r); rec.push(r.result); }
    var order = [1, 0, 2];
    for (i = 0; i < 3; i++) {
        r = T.run("shelf.removePaste", rec[order[i]]); // the full receipt, as the panel sends it
        T.ok("removePaste #" + (order[i] + 1), r.ok, r);
        for (var j = i + 1; j < 3; j++) T.ok("paste #" + (order[j] + 1) + " still present after removing #" + (order[i] + 1), app.project.itemByID(rec[order[j]].folderId) !== null, null);
    }
    R.same("three pastes removed out of order: project back to baseline", base);

    // B. user drags one of THEIR comps into the paste folder, then removes the paste: their comp must survive
    r = T.run("shelf.paste", { pkg: pkgC }); var rcB = r.result;
    other.parentFolder = app.project.itemByID(rcB.folderId);
    r = T.run("shelf.removePaste", rcB);
    var otherAlive = false; for (i = 1; i <= app.project.numItems; i++) if (app.project.item(i).name === "R_UserOther") otherAlive = true;
    T.eq("MAJOR removePaste keeps the user's own comp that was moved into the paste folder", otherAlive, true);
    if (!otherAlive) { T.undo(); }

    // C. user uses a pasted comp in their own comp, then removes the paste: what happens to their layer?
    r = T.run("shelf.paste", { pkg: pkgC }); var rcC = r.result, pastedRoot = app.project.itemByID(rcC.rootIds[0]);
    var usedBy = mine.layers.add(pastedRoot); usedBy.name = "uses pasted";
    var n0 = mine.numLayers;
    r = T.run("shelf.removePaste", rcC);
    T.ok("info removePaste while the user's comp uses the pasted comp", true, { ok: r.ok, result: r.result, userLayersBefore: n0, userLayersAfter: mine.numLayers });
    T.eq("removePaste warns/refuses instead of silently deleting a layer in the user's comp", mine.numLayers, n0);
    if (mine.numLayers !== n0) T.undo();
    for (i = mine.numLayers; i >= 1; i--) if (mine.layer(i).name === "uses pasted") mine.layer(i).remove();

    // D. layers mode into a comp that has a same-named user layer; user then moves the pasted layer down
    mine.openInViewer(); T.desel(mine);
    r = T.run("shelf.paste", { pkg: pkgL }); T.ok("layers paste", r.ok, r); var rcD = r.result;
    mine.layer(1).moveToEnd(); // the pasted "Title" goes to the bottom; the user's own "Title" is now layer 1
    r = T.run("shelf.removePaste", rcD);
    var mineTitle = false; for (i = 1; i <= mine.numLayers; i++) { var L = mine.layer(i); if (L.name === "Title" && L instanceof TextLayer && L.property("ADBE Text Properties").property("ADBE Text Document").value.text === "MY OWN") mineTitle = true; }
    T.eq("MAJOR removePaste never deletes the user's own same-named layer", mineTitle, true);
    if (!mineTitle) T.undo();

    // E. corrupt manifest: clean failure, nothing imported
    var bad = G + "/shelf/badjson_" + stamp; copyPkg(pkgC, bad, function (s) { return s.slice(0, Math.floor(s.length / 2)); });
    before = R.snap(); r = T.run("shelf.paste", { pkg: bad });
    T.eq("corrupt manifest refused", r.ok, false); R.same("corrupt manifest: nothing imported", before);

    // F. manifest names a root the .aep does not contain, after a USER step: failure must not undo the user's step
    var noroot = G + "/shelf/noroot_" + stamp; copyPkg(pkgC, noroot, function (s) { return s.split('"R_Donor"').join('"R_NotThere"'); });
    R.user("make Mine2", function () { mine.layers.addSolid([0, 1, 0], "Mine2", 100, 100, 1, 10); });
    before = R.snap(); r = T.run("shelf.paste", { pkg: noroot });
    T.ok("info missing-root paste envelope", true, r);
    T.eq("missing root refused", r.ok, false);
    T.eq("BLOCKER missing-root paste: user's previous step ('Mine2') survives", has(mine, "Mine2"), true);
    R.same("missing-root paste: project identical", before);
});
