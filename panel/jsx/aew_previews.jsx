// Real rendered previews of looks and recipes (docs/research/m-host-v3-templates-previews.md).
// Shared by the panel command previews.renderLook and the batch builder in harness/tools/previews_build.jsx.
(function () {
    var PV = AEW.previews = {};
    function has(a, x) { for (var i = 0; i < (a || []).length; i++) if (a[i] === x) return true; return false; }

    // Which layer a look goes on, following requires.layerTypes the way the panel's precondition does:
    // adjustment looks get their own adjustment layer above everything, title looks go on a text (or shape) layer,
    // footage looks on the footage/precomp layer, solid-only looks on a new full-frame solid.
    PV.targetKind = function (types) {
        types = types || [];
        if (!types.length || has(types, "adjustment")) return "adjustment";
        if (has(types, "text")) return "text";
        if (has(types, "shape")) return "shape";
        if (has(types, "footage") || has(types, "precomp")) return "footage";
        if (has(types, "solid")) return "solid";
        return "adjustment";
    };
    // Short looks (hits, transitions: fits.shotLength up to 1 s) are trimmed to that length at the start of the window,
    // so the loop shows the look and then the clean frame, as it would sit on a cut.
    PV.windowFor = function (fits, span) {
        var m = fits && fits.shotLength ? fits.shotLength[1] : 0;
        return (m > 0 && m <= 1) ? Math.min(span, Math.max(0.4, Math.min(0.8, m))) : 0;
    };
    PV.missingEffects = function (steps) {
        var miss = [], i, m, av = {}, e = app.effects;
        for (i = 0; i < e.length; i++) av[e[i].matchName] = 1;
        for (i = 0; i < (steps || []).length; i++) { m = steps[i].args && steps[i].args.matchName; if (steps[i].cmd === "effect.add" && m && !av[m]) miss.push(steps[i].args.displayName || m); }
        return miss;
    };
    // Applies a look to `comp` (must be the active comp). pick(kind) returns an existing layer for text/shape/footage or null.
    // Returns the layer the look went on. Steps run through recipe.run's own code (same validation as the panel).
    PV.applyLook = function (comp, a, pick, start, span) {
        var kind = PV.targetKind(a.layerTypes), L = null, w = PV.windowFor(a.fits, span);
        if (kind !== "adjustment" && kind !== "solid") L = pick(kind) || (kind === "shape" ? pick("text") : null) || (kind === "text" ? pick("shape") : null);
        if (!L && kind !== "solid") {
            if (!has(a.layerTypes, "adjustment") && (a.layerTypes || []).length) AEW.fail("This look needs a " + a.layerTypes.join(" / ") + " layer and the comp has none", "Select such a layer in the comp first");
            kind = "adjustment";
        }
        AEW.touch();
        if (kind === "adjustment") {
            L = comp.layers.addSolid([1, 1, 1], "AEW look (preview)", comp.width, comp.height, comp.pixelAspect, comp.duration);
            L.adjustmentLayer = true; L.moveToBeginning();
            if (w) { L.inPoint = start; L.outPoint = start + w; }
        } else if (kind === "solid") {
            L = comp.layers.addSolid([0, 0, 0], "AEW scrim (preview)", comp.width, comp.height, comp.pixelAspect, comp.duration); L.moveToBeginning();
        }
        if (L.locked) L.locked = false;
        AEW.selectOnly(comp, L);
        AEW.commands["recipe.run"].run({ steps: a.steps });
        return L;
    };
    PV.cacheDir = function () { return Folder.myDocuments.fsName.replace(/\\/g, "/") + "/AEWorkbench/cache/previews"; };

    function outDir(a, id) {
        var dir = new Folder(a.outDir || (PV.cacheDir() + "/" + id)), old, i;
        if (!dir.exists && !dir.create()) AEW.fail("Cannot create folder " + dir.fsName);
        old = dir.getFiles("f_*.png"); for (i = 0; i < old.length; i++) old[i].remove();
        return dir;
    }
    // Renders frames of `comp` from a temporary duplicate; the comp itself is never changed. Everything (the duplicate,
    // prep(dup) e.g. a look, its removal) happens in one undo group that is undone again at the end, so the editor's own
    // last step stays on top of Edit > Undo (a Redo entry "AEW: Render preview" is left; it changes nothing).
    // Frames: comp.saveFrameToPng at a reduced resolution factor, one frame at a time, each waited for (17.5 cannot set a PNG
    // output module by script, and the render queue would also render the editor's own queued items).
    PV.renderDup = function (comp, dir, times, width, prep) {
        if (!AEW.saveFrame) AEW.fail("aew_comps.jsx is not loaded");
        var size = null, saved = 0, used = null, i, f = 1, pending = null;
        if (comp.width / width >= 2) f = 2; // standard factors only (Full/Half/Quarter): see the doc on the 13:35 crash
        if (comp.width / width >= 4) f = 4;
        app.beginUndoGroup("AEW: Render preview");
        try {
            AEW.touch();
            var dup = comp.duplicate();
            try {
                dup.name = "AEW preview (temporary)";
                dup.openInViewer();
                for (i = 1; i <= dup.numLayers; i++) dup.layer(i).selected = false;
                if (prep) used = prep(dup);
                dup.resolutionFactor = [f, f];
                for (i = 0; i < times.length; i++) {
                    var file = new File(dir.fsName + "/f_" + ("00" + i).slice(-3) + ".png"), sz = AEW.saveFrame(dup, file, times[i]);
                    if (!sz && file.exists && file.length > 0) sz = size || [0, 0]; // written, header not readable yet
                    if (!sz) { pending = file; break; } // still rendering after 15 s: stop here, keep what is written
                    size = sz; saved++;
                }
                // Never remove the comp while a frame save is still pending (17.5 then fails with "no current context").
                for (i = 0; pending && i < 600 && !(pending.exists && pending.length > 0); i++) $.sleep(100);
            } finally {
                try { dup.remove(); } catch (e2) {}
                try { comp.openInViewer(); } catch (e3) {}
            }
        } finally {
            app.endUndoGroup();
            if (AEW._mutated) try { app.executeCommand(16); } catch (e4) {} // pop our own (net no-op) group off the undo history
            AEW._mutated = false;
        }
        if (!saved) throw new Error("After Effects rendered no frames");
        return { dir: dir.fsName.replace(/\\/g, "/"), frames: saved, pattern: "f_%03d.png", width: size ? size[0] : null, height: size ? size[1] : null, appliedTo: used,
                 undo: "own group undone; a Redo entry remains" };
    };
    function checkSize(frames, width, maxF) {
        if (!(frames >= 1 && frames <= maxF)) AEW.fail("frames must be 1-" + maxF);
        if (!(width >= 64 && width <= 960)) AEW.fail("width must be 64-960");
    }
    function compArg(a) {
        var comp = null; try { comp = a.compId ? app.project.itemByID(a.compId) : AEW.needComp(); } catch (e) { comp = null; }
        if (!comp || !(comp instanceof CompItem)) AEW.fail("No such composition", "Open a comp in the timeline first");
        return comp;
    }

    // {id, steps, layerTypes, fits?, compId?, frames:24, width:384, outDir?}: the look on a copy of the comp, frames from the playhead.
    AEW.def("previews.renderLook", { label: "Render look preview", noRecipe: true, run: function (a) {
        if (!a.steps || !a.steps.length) AEW.fail("The look has no steps");
        var id = String(a.id || "look").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60), frames = Math.round(a.frames || 24), width = Math.round(a.width || 384), i;
        checkSize(frames, width, 96);
        var comp = compArg(a), miss = PV.missingEffects(a.steps);
        if (miss.length) AEW.fail("Effect not installed: " + miss.join(", "), "Install it or pick another look");
        var dir = outDir(a, id), fd = comp.frameDuration, span = frames * fd, start = Math.max(0, Math.min(comp.time, comp.duration - span));
        var selIdx = [], sl = AEW.sel(comp), times = [];
        for (i = 0; i < sl.length; i++) selIdx.push(sl[i].index);
        for (i = 0; i < frames; i++) times.push(start + i * fd);
        var r = PV.renderDup(comp, dir, times, width, function (dup) {
            var L = PV.applyLook(dup, a, function (kind) {
                var j, l; // the editor's selection first, then the topmost layer of that kind
                for (j = 0; j < selIdx.length; j++) { l = dup.layer(selIdx[j]); if (AEW.layerType(l) === kind || (kind === "footage" && AEW.layerType(l) === "precomp")) return l; }
                for (j = 1; j <= dup.numLayers; j++) { l = dup.layer(j); if (AEW.layerType(l) === kind || (kind === "footage" && AEW.layerType(l) === "precomp")) return l; }
                return null;
            }, start, span);
            return L.adjustmentLayer ? "adjustment layer" : L.name;
        });
        r.fps = comp.frameRate; r.start = start;
        return r;
    } });

    // {compId?, frames:48, width:384, outDir}: a preview of a whole comp (an outro). Frames are spread over the comp:
    // at its frame rate (max 15 fps) when it is short, sampled evenly when it is long; `fps` says how to play them back.
    AEW.def("previews.renderComp", { label: "Render comp preview", noRecipe: true, run: function (a) {
        var frames = Math.round(a.frames || 48), width = Math.round(a.width || 384), i;
        checkSize(frames, width, 120);
        if (!a.outDir) AEW.fail("outDir is required");
        var comp = compArg(a), step = Math.max(1 / Math.min(15, comp.frameRate), comp.duration / frames), times = [];
        for (i = 0; i < frames && i * step < comp.duration - comp.frameDuration / 2; i++) times.push(i * step);
        var r = PV.renderDup(comp, outDir(a, "comp"), times, width, null);
        r.fps = Math.round(1 / step * 100) / 100; r.step = step; r.compId = comp.id; r.name = comp.name; r.duration = comp.duration;
        r.compWidth = comp.width; r.compHeight = comp.height; r.compFps = comp.frameRate;
        return r;
    } });
})();
