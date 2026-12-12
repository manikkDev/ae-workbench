// AI frame interpolation (worker/interp): read the selected footage layer's source range, place the interpolated result.
// The worker is a separate process; these two commands only describe the source and import the finished ProRes file.
(function () {
    var IMAGE = /\.(png|jpe?g|tiff?|exr|dpx|tga|bmp|psd|gif|webp|cin|hdr|sgi|iff|pct|pic|pxr|ai|eps|pdf|svg)$/i;
    function srcPath(l) { try { return l.source.mainSource.file.fsName; } catch (e) { return null; } }
    function srcFps(it) { return it.mainSource.conformFrameRate || it.frameRate; }
    // Shared by both commands: a footage layer whose source frames map 1:1 onto comp time.
    function check(L) {
        if (!(L instanceof AVLayer) || !L.source) AEW.fail("Select a footage layer (a video file)");
        if (L.source instanceof CompItem) AEW.fail("This is a precomp", "Pre-render it (Composition > Pre-render) and run this on the rendered file");
        var ms = L.source.mainSource;
        if (ms instanceof SolidSource) AEW.fail("Solids have no motion to interpolate");
        if (!(ms instanceof FileSource) || !ms.file) AEW.fail("This layer's source is not a file");
        if (L.source.footageMissing) AEW.fail("The source file is missing: " + ms.file.fsName, "Relink it first");
        if (ms.isStill || !L.hasVideo) AEW.fail(ms.isStill ? "Still images have no motion to interpolate" : "This layer has no video");
        if (IMAGE.test(ms.file.name)) AEW.fail("Image sequences are not supported", "Render the sequence to a movie file (ProRes or H.264) and use that");
        if (L.timeRemapEnabled) AEW.fail("The layer is time-remapped", "Run this on an untouched copy of the footage; interpolate first, then remap the result");
        if (Math.abs(L.stretch - 100) > 1e-6) AEW.fail("The layer is time-stretched (" + L.stretch + "%)", "Set Stretch back to 100%: the slow motion comes from the interpolation itself");
    }
    function find(comp, a) {
        var L = null, i, hits = [];
        if (a.layerIndex && a.layerIndex <= comp.numLayers) L = comp.layer(a.layerIndex);
        if (a.expectSource && (!L || srcPath(L) !== a.expectSource)) { // the job may have run for minutes: re-find the layer by its source file
            for (i = 1; i <= comp.numLayers; i++) if (srcPath(comp.layer(i)) === a.expectSource) hits.push(comp.layer(i));
            if (hits.length !== 1) AEW.fail("The layer this result was made for is no longer found in this comp", "Open its comp, select the layer and press Place again");
            L = hits[0];
        }
        if (!L) { var sl = AEW.sel(comp); if (sl.length !== 1) AEW.fail("Select exactly one footage layer"); L = sl[0]; }
        return L;
    }

    AEW.def("interp.source", { label: "Read slow-motion source", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp);
        if (sl.length !== 1) AEW.fail("Select exactly one footage layer");
        var L = sl[0]; check(L);
        var it = L.source, fps = srcFps(it), nat = it.mainSource.nativeFrameRate || fps;
        var sIn = Math.max(0, Math.min(L.inPoint, L.outPoint) - L.startTime), sOut = Math.min(it.duration, Math.max(L.inPoint, L.outPoint) - L.startTime);
        var first = Math.round(sIn * fps), end = Math.round(sOut * fps), notes = [];
        if (Math.abs(fps - nat) > 1e-3) notes.push("The footage is interpreted at " + fps.toFixed(3) + " fps (file: " + nat.toFixed(3) + " fps); frames are matched one to one.");
        return { layerIndex: L.index, layerName: L.name, path: it.mainSource.file.fsName, fps: fps, nativeFps: nat, width: it.width, height: it.height,
                 firstFrame: first, frames: end - first, srcIn: sIn, srcOut: sOut, fileIn: first / nat, fileOut: end / nat,
                 startTime: L.startTime, inPoint: L.inPoint, outPoint: L.outPoint, locked: L.locked, hasAudio: !!L.hasAudio,
                 compFps: comp.frameRate, compDuration: comp.duration, notes: notes };
    } });

    // One undo group. Footage import is fine inside it (the "Undo group mismatch" quirk is project .aep import only;
    // verified by harness/tests/v3_interp.jsx: one Ctrl+Z removes layer and item and turns the source back on).
    AEW.def("interp.place", { label: "Place AI slow motion", mutates: true, run: function (a) {
        var comp = AEW.needComp(), f = new File(a.path || ""), factor = Number(a.factor), mode = a.mode || "slowmo";
        if (!a.path || !f.exists) AEW.fail("Result file not found: " + a.path);
        if (!(factor >= 2 && factor <= 16 && factor === Math.round(factor))) AEW.fail("factor must be a whole number from 2 to 16");
        if (mode !== "slowmo" && mode !== "smooth") AEW.fail("mode must be slowmo or smooth");
        var io = new ImportOptions(f);
        if (!io.canImportAs(ImportAsType.FOOTAGE)) AEW.fail("After Effects cannot import the result: " + f.name);
        var L = find(comp, a); check(L);
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked", "Unlock it: its video is switched off when the result is placed");
        var fps = srcFps(L.source), first = a.firstFrame !== undefined ? Number(a.firstFrame) : Math.round((Math.min(L.inPoint, L.outPoint) - L.startTime) * fps);
        AEW.touch();
        var item = app.project.importFile(io);
        item.mainSource.conformFrameRate = mode === "slowmo" ? fps : fps * factor; // slowmo: every new frame lasts a source frame
        item.name = AEW.uniqueItemName(L.source.name + " - AI " + factor + "x " + (mode === "slowmo" ? "slow motion" : "smooth"));
        try { item.parentFolder = L.source.parentFolder; } catch (e) {}
        // Duplicate + replace keeps transform, effects, masks, parenting, blending mode and 3D exactly as on the source.
        var D = L.duplicate(); D.replaceSource(item, false);
        D.name = L.name + " (AI " + factor + "x " + (mode === "slowmo" ? "slow motion)" : "smooth)");
        D.enabled = true;
        try { D.frameBlendingType = FrameBlendingType.NO_FRAME_BLEND; } catch (e1) {} // the new frames are real: AE must not blend them again
        try { if (D.hasAudio) D.audioEnabled = false; } catch (e2) {}
        var t0 = L.startTime + first / fps;
        D.startTime = t0; D.inPoint = t0; D.outPoint = t0 + item.duration; // out after in (17.5 can slide the out point)
        L.enabled = false; // video off, audio untouched
        AEW.selectOnly(comp, D);
        var itemFps = srcFps(item), notes = [];
        if (mode === "slowmo") {
            notes.push("Plays " + factor + "x slower. The original layer keeps its audio at normal speed; its video is switched off.");
            if (D.outPoint > comp.duration + 1e-6) notes.push("The slow-motion layer runs " + (D.outPoint - comp.duration).toFixed(2) + " s past the end of the comp; lengthen the comp to see all of it.");
        } else if (comp.frameRate < itemFps - 1e-3) {
            var k = itemFps / comp.frameRate;
            notes.push("The comp runs at " + comp.frameRate.toFixed(3) + " fps, so it shows " + (Math.abs(k - Math.round(k)) < 1e-3 ? "every " + Math.round(k) + (Math.round(k) === 2 ? "nd" : "th") + " new frame" : "the nearest new frame at each comp frame") +
                       ". This tool never changes the comp frame rate; set it to " + itemFps.toFixed(3) + " fps in Composition Settings to see every frame.");
        }
        return { layer: D.name, index: D.index, item: item.name, mode: mode, factor: factor, fps: itemFps, frames: Math.round(item.duration * itemFps),
                 inPoint: D.inPoint, outPoint: D.outPoint, sourceLayer: L.name, sourceVideoOff: true, extendsPastComp: D.outPoint > comp.duration + 1e-6, notes: notes };
    } });
})();
