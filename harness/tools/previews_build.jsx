// Batch preview renderer, driven by harness/tools/previews_build.js through run-jsx.ps1.
// Reads harness/out/previews_job.json, renders each look on the synthetic sample scene to a TIFF sequence
// under job.outRoot/<id>/f_###.tif, and writes harness/out/previews_build.json. Own disposable project in and out.
$.evalFile(new File(AEW_ROOT + "/harness/tests/_lib.jsx"));
T.main("previews_build", function () {
    var jf = new File(AEW_ROOT + "/harness/out/previews_job.json"); jf.encoding = "UTF-8"; jf.open("r"); var job = JSON.parse(jf.read()); jf.close();
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();
    var PV = AEW.previews, FPS = job.fps || 24, LEN = job.frames || 48, W = job.width || 384, queued = [], i;
    function outDir(id) { var d = new Folder(job.outRoot + "/" + id); if (!d.exists) d.create(); var o = d.getFiles("f_*.tif"); for (var k = 0; k < o.length; k++) o[k].remove(); return d.fsName.replace(/\\/g, "/"); }
    function info(it, extra) { T.ok("item " + it.id, extra.ok !== false, extra); }

    if (job.kind === "looks") {
        var S = buildSample(FPS, LEN / FPS);
        for (i = 0; i < job.items.length; i++) {
            var it = job.items[i], miss = it.steps ? PV.missingEffects(it.steps) : [];
            if (miss.length) { info(it, { ok: true, missing: "needs " + miss.join(", ") + " (not installed on the build machine)" }); continue; }
            var dup = S.scene.duplicate(); dup.name = "look " + it.id; dup.openInViewer();
            try {
                var on = it.steps ? PV.applyLook(dup, it, function (kind) { return byName(dup, { text: "Title", shape: "Accent", footage: "Sample footage" }[kind] || ""); }, 0, LEN / FPS) : null; // a map, not chained ?: (ExtendScript mis-associates those)
                var fx = on ? on.property("ADBE Effect Parade") : null, fxn = [];
                for (var q = 1; fx && q <= fx.numProperties; q++) fxn.push(fx.property(q).matchName);
                queued.push({ id: it.id, rq: queue(dup, outDir(it.id), 0, LEN, W), frames: LEN, poster: 0, on: on ? on.name + " [" + fxn.join(",") + "]" : null });
            } catch (e) { info(it, { ok: false, error: String(e.message || e) }); }
        }
    }
    var t0 = new Date().getTime(), rqs = [];
    for (i = 0; i < queued.length; i++) rqs.push(queued[i].rq);
    if (rqs.length) renderOnly(rqs);
    $.sleep(300); // let AE settle before the project is closed
    T.ok("info render seconds", true, (new Date().getTime() - t0) / 1000);
    for (i = 0; i < queued.length; i++) {
        var got = new Folder(job.outRoot + "/" + queued[i].id).getFiles("f_*.tif").length;
        info(queued[i], { ok: got === queued[i].frames, frames: got, want: queued[i].frames, poster: queued[i].poster, on: queued[i].on });
    }
    app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES); app.newProject();

    // ---------- the synthetic sample scene: everything moves on a 2 s period, so the preview loops without a jump
    function buildSample(fps, len) {
        var inner = app.project.items.addComp("Sample footage", 1920, 1080, 1, len, fps), A = "var a = time / " + len + " * 2 * Math.PI;";
        var bg = inner.layers.addSolid([0.1, 0.1, 0.2], "BG", 1920, 1080, 1, len), g = bg.property("ADBE Effect Parade").addProperty("ADBE 4ColorGradient");
        var cols = [[0.17, 0.11, 0.38], [0.06, 0.45, 0.50], [0.89, 0.42, 0.24], [0.07, 0.13, 0.26]], base = [[380, 260], [1560, 240], [1500, 900], [360, 860]], k;
        for (k = 0; k < 4; k++) {
            g.property("Color " + (k + 1)).setValue(cols[k]);
            g.property("Point " + (k + 1)).expression = A + " [" + base[k][0] + " + 220 * Math.cos(a + " + k * 1.6 + "), " + base[k][1] + " + 140 * Math.sin(a + " + k * 1.6 + ")]";
        }
        var subj = shape(inner, "Subject"); ell(subj, "Blob", 560, 560, [1, 0.71, 0.54]);
        subj.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2").property("Blurriness").setValue(90);
        pos(subj).expression = A + " [960 + 380 * Math.cos(a), 600 + 120 * Math.sin(a)]";
        var hi = shape(inner, "Highlights"), hs = [[60, [-40, -20]], [34, [70, 40]], [22, [-90, 70]]];
        for (k = 0; k < 3; k++) { var gr = ell(hi, "Spark " + (k + 1), hs[k][0], hs[k][0], [1, 0.98, 0.9]); gr.property("ADBE Vector Transform Group").property("ADBE Vector Position").setValue(hs[k][1]); }
        pos(hi).expression = A + " [1240 + 60 * Math.sin(a), 330 + 40 * Math.cos(a)]";
        // fine detail: a dot lattice drifting exactly one cell per period
        var dots = shape(inner, "Detail grid");
        var lat = dots.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); lat.name = "Lattice";
        var lc = lat.property("ADBE Vectors Group");
        lc.addProperty("ADBE Vector Shape - Ellipse").property("ADBE Vector Ellipse Size").setValue([6, 6]);
        lc.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue([1, 1, 1]);
        var r1 = lc.addProperty("ADBE Vector Filter - Repeater"); r1.property("ADBE Vector Repeater Copies").setValue(50); r1.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").setValue([40, 0]);
        var r2 = lat.property("ADBE Vectors Group").addProperty("ADBE Vector Filter - Repeater"); r2.property("ADBE Vector Repeater Copies").setValue(29); r2.property("ADBE Vector Repeater Transform").property("ADBE Vector Repeater Position").setValue([0, 40]);
        dots.property("ADBE Transform Group").property("ADBE Opacity").setValue(28);
        pos(dots).expression = "[-20 + 40 * (time / " + len + "), -20]";
        dots.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([0, 0]);
        // colour chips: saturated hues so tint, isolate and posterize looks read
        var sw = shape(inner, "Swatches"), hues = [[0.92, 0.18, 0.2], [1, 0.82, 0.1], [0.2, 0.78, 0.3], [0.1, 0.8, 0.9], [0.18, 0.35, 0.95], [0.85, 0.25, 0.85]];
        for (k = 0; k < 6; k++) { var sg = rect(sw, "Chip " + (k + 1), 84, 84, 16, hues[k]); sg.property("ADBE Vector Transform Group").property("ADBE Vector Position").setValue([k * 104, 0]); }
        pos(sw).setValue([150, 950]); sw.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([0, 0]);

        var scene = app.project.items.addComp("Scene", 1920, 1080, 1, len, fps); scene.motionBlur = true;
        var fl = scene.layers.add(inner); fl.name = "Sample footage";
        var acc = shape(scene, "Accent"); rect(acc, "Card", 170, 170, 34, [0.22, 0.82, 1]);
        pos(acc).expression = A + " [1420 + 280 * Math.sin(a + 1), 770]";
        acc.property("ADBE Transform Group").property("ADBE Rotate Z").expression = A + " 160 * Math.sin(a + 1)";
        var title = scene.layers.addText("MOTION"); title.name = "Title";
        var td = title.property("ADBE Text Properties").property("ADBE Text Document"), v = td.value;
        v.font = "Arial-Black"; v.fontSize = 230; v.fillColor = [1, 1, 1]; v.applyFill = true; v.applyStroke = false; v.tracking = 20; v.justification = ParagraphJustification.CENTER_JUSTIFY; td.setValue(v);
        var b = title.sourceRectAtTime(0, false);
        title.property("ADBE Transform Group").property("ADBE Anchor Point").setValue([b.left + b.width / 2, b.top + b.height / 2]);
        pos(title).expression = A + " [960 + 140 * Math.sin(a), 470 + 18 * Math.sin(2 * a)]";
        title.property("ADBE Transform Group").property("ADBE Rotate Z").expression = A + " 3 * Math.sin(a)";
        if (job.original) { var od = scene.duplicate(); od.name = "original"; queued.push({ id: "_original", rq: queue(od, outDir("_original"), 0, LEN, W), frames: LEN, poster: 0 }); }
        scene.openInViewer();
        return { scene: scene };
    }
    // 17.5 cannot switch an output module to PNG by script (Format is read-only): TIFF sequence, resized by AE, packed by ffmpeg.
    function queue(comp, dir, start, frames, width) {
        var rq = app.project.renderQueue.items.add(comp), om = rq.outputModule(1), h = Math.round(width * comp.height / comp.width / 2) * 2;
        rq.applyTemplate("Best Settings");
        // Half resolution, then AE resizes (High). Standard factors only: AE crashed once (13:35, access violation in
        // AfterFXLib.dll) while rendering with the custom factor 3 used before; see docs/research/m-host-v3-templates-previews.md.
        rq.setSettings({ "Resolution": comp.width >= width * 2 ? [2, 2] : [1, 1] });
        rq.timeSpanStart = start; rq.timeSpanDuration = frames * comp.frameDuration;
        om.applyTemplate("TIFF Sequence with Alpha");
        om.setSettings({ "Resize": true, "Resize to": [width, h], "Resize Quality": "High", "Use Comp Frame Number": false, "Starting #": 0 });
        om.file = new File(dir + "/f_[###].tif");
        return rq;
    }
    function renderOnly(mine) { // other queued items (none in this fresh project) would render too: switch them off for the call
        var q = app.project.renderQueue, off = [], i, k, ours;
        for (i = 1; i <= q.numItems; i++) { ours = false; for (k = 0; k < mine.length; k++) if (mine[k] === q.item(i)) ours = true; if (!ours && q.item(i).status === RQItemStatus.QUEUED) { q.item(i).render = false; off.push(q.item(i)); } }
        try { q.render(); } finally { for (i = 0; i < off.length; i++) off[i].render = true; }
    }
    function byName(comp, n) { for (var j = 1; j <= comp.numLayers; j++) if (comp.layer(j).name === n) return comp.layer(j); return null; } // comp.layer("name") misbehaves here
    function shape(comp, name) { var l = comp.layers.addShape(); l.name = name; return l; }
    function pos(l) { return l.property("ADBE Transform Group").property("ADBE Position"); }
    function grp(l, name) { var gg = l.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); gg.name = name; return gg; }
    function ell(l, name, w, h, col) { var gg = grp(l, name), c = gg.property("ADBE Vectors Group"); c.addProperty("ADBE Vector Shape - Ellipse").property("ADBE Vector Ellipse Size").setValue([w, h]); c.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(col); return l.property("ADBE Root Vectors Group").property(name); }
    function rect(l, name, w, h, rr, col) { var gg = grp(l, name), c = gg.property("ADBE Vectors Group"), s = c.addProperty("ADBE Vector Shape - Rect"); s.property("ADBE Vector Rect Size").setValue([w, h]); s.property("ADBE Vector Rect Roundness").setValue(rr); c.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(col); return l.property("ADBE Root Vectors Group").property(name); }
});
