// Retime comparison, cadence-derived layers, matte attach, guided native roto, and small proven conveniences.
(function () {
    function one(comp, needSource) {
        var sl = AEW.sel(comp);
        if (sl.length !== 1) AEW.fail("Select exactly one layer");
        if (needSource && !(sl[0].source && sl[0].hasVideo)) AEW.fail("Select a footage or precomp layer with video");
        return sl[0];
    }
    var BLEND = { none: FrameBlendingType.NO_FRAME_BLEND, frameMix: FrameBlendingType.FRAME_MIX, pixelMotion: FrameBlendingType.PIXEL_MOTION };

    AEW.def("retime.set", { label: "Set frame interpolation", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, n = 0;
        if (!BLEND.hasOwnProperty(a.mode)) AEW.fail("mode must be none, frameMix or pixelMotion");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) if (sl[i].locked) AEW.fail("Layer '" + sl[i].name + "' is locked");
        for (i = 0; i < sl.length; i++) if (sl[i].source && sl[i].hasVideo) { AEW.touch(); sl[i].frameBlendingType = BLEND[a.mode]; n++; }
        if (a.mode !== "none") comp.frameBlending = true;
        return { layers: n, mode: a.mode, note: "Per-shot choice. 'none' keeps the original frames exactly." };
    } });

    // Side-by-side disposable comp: the same shot with each interpolation method, labelled, looping around the playhead.
    AEW.def("retime.compare", { label: "Compare retime methods", mutates: true, run: function (a) {
        var comp = AEW.needComp(), L = one(comp, true), modes = [["Original (no interpolation)", "none"], ["Frame Mix", "frameMix"], ["Pixel Motion", "pixelMotion"]], i;
        var tw = null, par = L.property("ADBE Effect Parade");
        if (a.twixtor !== false) { if (par.canAddProperty("Twixtor 45")) tw = "Twixtor 45"; else if (par.canAddProperty("Twixtor 45 Lite")) tw = "Twixtor 45 Lite"; }
        if (tw) modes.push(["Twixtor (default settings)", "twixtor"]);
        AEW.touch();
        var cc = app.project.items.addComp(AEW.uniqueItemName("Retime compare - " + L.name), comp.width, comp.height, comp.pixelAspect, comp.duration, comp.frameRate);
        var cols = 2, rows = Math.ceil(modes.length / 2), out = [];
        for (i = 0; i < modes.length; i++) {
            L.copyToComp(cc);
            var c = cc.layer(1), cx = (i % cols + 0.5) * comp.width / cols, cy = (Math.floor(i / cols) + 0.5) * comp.height / rows;
            c.name = modes[i][0]; c.parent = null; c.audioEnabled = (i === 0);
            var tg = c.property("ADBE Transform Group");
            if (tg.property("ADBE Position").numKeys === 0 && !tg.property("ADBE Position").expressionEnabled) {
                tg.property("ADBE Position").setValue([cx, cy]);
                var s = tg.property("ADBE Scale"); if (s.numKeys === 0) s.setValue([s.value[0] / cols, s.value[1] / cols, 100]);
            }
            var note = "";
            if (modes[i][1] === "twixtor") {
                c.frameBlendingType = FrameBlendingType.NO_FRAME_BLEND;
                try { c.property("ADBE Effect Parade").addProperty(tw); note = "Twixtor reads its own Speed %; set it in the effect and keep layer stretch at 100% for a fair comparison"; }
                catch (e) { note = "Twixtor could not be added: " + e.message; }
            } else c.frameBlendingType = BLEND[modes[i][1]];
            var t = cc.layers.addText(modes[i][0]); t.property("ADBE Transform Group").property("ADBE Position").setValue([cx - comp.width / cols / 2 + 24, cy - comp.height / rows / 2 + 48]);
            out.push({ label: modes[i][0], note: note });
        }
        cc.frameBlending = true;
        var loop = Math.min(a.loopSeconds || 2, cc.duration), st = Math.max(0, Math.min(comp.time - loop / 2, cc.duration - loop));
        cc.workAreaStart = st; cc.workAreaDuration = loop; cc.time = st;
        cc.openInViewer();
        return { comp: cc.name, compId: cc.id, variants: out, loop: [st, st + loop], note: "Disposable preview comp. Delete it when done; the original layer was not changed." };
    } });

    // Even-cadence copy of a layer whose source repeats frames: a duplicate with hold time-remap keys.
    // The original layer (and its audio) stays; only its video switch is turned off.
    AEW.def("cadence.apply", { label: "Create even-cadence copy", mutates: true, run: function (a) {
        var comp = AEW.needComp(), L = a.layerIndex ? comp.layer(a.layerIndex) : one(comp, true), keep = a.keepFrames || [], fps = a.sourceFps;
        if (!keep.length || !fps) AEW.fail("No frame mapping supplied");
        if (!L.canSetTimeRemapEnabled) AEW.fail("This layer cannot be time-remapped");
        if (L.timeRemapEnabled || L.stretch !== 100) AEW.fail("Layer is already retimed", "Run cadence repair on the untouched source layer");
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked");
        AEW.touch();
        var D = L.duplicate(); D.name = L.name + " (even cadence)"; D.audioEnabled = false;
        D.timeRemapEnabled = true;
        var tr = D.property("ADBE Time Remapping"), i, srcDur = L.source.duration, step = srcDur / keep.length, t0 = L.startTime;
        for (i = 0; i < keep.length; i++) tr.setValueAtTime(t0 + i * step, keep[i] / fps);
        while (tr.numKeys > keep.length) tr.removeKey(tr.numKeys); // drop the default end key
        for (i = 1; i <= tr.numKeys; i++) tr.setInterpolationTypeAtKey(i, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
        L.enabled = false;
        AEW.selectOnly(comp, D);
        return { layer: D.name, uniqueFrames: keep.length, heldFor: step, duration: srcDur, original: "kept, video switched off, audio untouched" };
    } });

    // Attach a rendered matte sequence (alpha channel carries the matte) as an alpha track matte: non-destructive.
    AEW.def("matte.attach", { label: "Attach matte", mutates: true, run: function (a) {
        var comp = AEW.needComp(), L = null, f = new File(a.firstFile), i;
        function srcPath(l) { if (l.source instanceof CompItem) return "comp:" + l.source.id; try { return l.source.mainSource.file.fsName; } catch (e) { return null; } }
        if (a.layerIndex && a.layerIndex <= comp.numLayers) L = comp.layer(a.layerIndex);
        if (a.expectSource && (!L || srcPath(L) !== a.expectSource)) { // the job may have run for minutes: re-find the layer by its source file
            var hits = []; for (i = 1; i <= comp.numLayers; i++) if (srcPath(comp.layer(i)) === a.expectSource) hits.push(comp.layer(i));
            if (hits.length !== 1) AEW.fail("The layer this matte was made for is no longer found in this comp", "Open its comp, select the layer and attach again");
            L = hits[0];
        }
        if (!L) L = one(comp, true);
        if (!f.exists) AEW.fail("Matte file is missing: " + a.firstFile);
        if (L.timeRemapEnabled) AEW.fail("The layer is time-remapped", "Precompose it first; the matte follows the source frames");
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked");
        if (L.index > 1 && L.trackMatteType !== TrackMatteType.NO_TRACK_MATTE) AEW.fail("The layer already has a track matte", "Remove it or precompose first");
        AEW.touch();
        var io = new ImportOptions(f); io.sequence = true; io.forceAlphabetical = true;
        var item = app.project.importFile(io);
        item.mainSource.conformFrameRate = a.fps;
        item.mainSource.alphaMode = AlphaMode.STRAIGHT;
        item.name = "Matte - " + L.name + (a.label ? " (" + a.label + ")" : "");
        var M = comp.layers.add(item);
        M.moveBefore(L);
        M.startTime = L.startTime + (a.sourceStart || 0) * (L.stretch / 100);
        M.stretch = L.stretch;
        var tg = L.property("ADBE Transform Group"), mg = M.property("ADBE Transform Group"), names = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z"], i;
        M.parent = L; // follow the layer's transform without copying keyframes
        for (i = 0; i < names.length; i++) { try { if (names[i] === "ADBE Position") mg.property(names[i]).setValue(tg.property("ADBE Anchor Point").value); else if (names[i] === "ADBE Anchor Point") mg.property(names[i]).setValue([item.width / 2, item.height / 2]); } catch (e) {} }
        if (item.width !== L.source.width) mg.property("ADBE Scale").setValue([100 * L.source.width / item.width, 100 * L.source.height / item.height, 100]);
        mg.property("ADBE Position").setValue([L.source.width / 2, L.source.height / 2]);
        L.trackMatteType = TrackMatteType.ALPHA;
        AEW.selectOnly(comp, L);
        return { matteLayer: M.name, item: item.name, frames: Math.round(item.duration * a.fps), fps: a.fps, alpha: "straight", attachedTo: L.name };
    } });

    // A precomp has no video file for the matte worker: render its frames to PNG, a few per call so AE stays responsive and
    // the panel can show progress and stop. Without from/to it only reports the precomp. Read-only: nothing in the project changes.
    AEW.def("matte.renderPrecomp", { label: "Render precomp frames", run: function (a) {
        var comp = AEW.needComp(), L = a.layerIndex && a.layerIndex <= comp.numLayers ? comp.layer(a.layerIndex) : one(comp, false);
        if (!(L.source instanceof CompItem)) AEW.fail("'" + L.name + "' is not a precomp layer");
        if (L.timeRemapEnabled) AEW.fail("The layer is time-remapped", "Precompose it, or run the matte inside the precomp");
        var pc = L.source, fd = pc.frameDuration, total = Math.round(pc.duration / fd);
        var info = { compId: pc.id, name: pc.name, fps: pc.frameRate, width: pc.width, height: pc.height, total: total };
        if (a.from === undefined) return info;
        var dir = new Folder(a.dir); if (!dir.exists && !dir.create()) AEW.fail("Cannot create " + a.dir);
        // saveFrameToPng writes after the script returns (17.5), so this only starts the saves; the panel waits for the files.
        var from = Math.max(0, Math.floor(a.from)), to = Math.min(total - 1, Math.floor(a.to), from + 5), f, files = [];
        for (f = from; f <= to; f++) {
            var file = new File(dir.fsName + "/f_" + ("00000" + f).slice(-6) + ".png");
            files.push(file.fsName);
            if (file.exists && file.length > 0) continue; // kept from a stopped run
            pc.saveFrameToPng((f + 0.001) * fd, file);
        }
        info.from = from; info.to = to; info.files = files; return info;
    } });

    // Native path: strokes, propagation and freeze are not scriptable in 17.5, so this only prepares the layer.
    AEW.def("roto.guided", { label: "Set up Roto Brush (guided)", mutates: true, run: function () {
        var comp = AEW.needComp(), L = one(comp, true), par = L.property("ADBE Effect Parade"), added = false;
        if (par.canAddProperty("ADBE Samurai")) { var has = false, i; for (i = 1; i <= par.numProperties; i++) if (par.property(i).matchName === "ADBE Samurai") has = true; if (!has) { AEW.touch(); par.addProperty("ADBE Samurai"); added = true; } }
        return { layer: L.name, effectAdded: added, assisted: true, steps: ["Double-click the layer to open it in the Layer panel", "Pick the Roto Brush tool (Alt+W) and paint over the subject on the first frame", "Alt-drag to remove spill; press Space to propagate", "Fix drift where it appears, then click Freeze in the Layer panel", "Use Refine Edge for hair, then return to the comp"] };
    } });

    AEW.def("layers.rename", { label: "Batch rename", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, plan = [];
        if (!sl.length) AEW.fail("Select the layers to rename");
        for (i = 0; i < sl.length; i++) {
            var n = sl[i].name, nn = n;
            if (a.find) nn = nn.split(a.find).join(a.replace || "");
            if (a.base) nn = a.base + (a.number === false ? "" : " " + ((a.start || 1) + i < 10 ? "0" : "") + ((a.start || 1) + i));
            nn = (a.prefix || "") + nn + (a.suffix || "");
            plan.push({ index: sl[i].index, from: n, to: nn, locked: sl[i].locked });
        }
        if (!a.preview) for (i = 0; i < sl.length; i++) if (!sl[i].locked && plan[i].to !== plan[i].from) { AEW.touch(); sl[i].name = plan[i].to; }
        return { preview: !!a.preview, changes: plan };
    } });

    // Move the anchor to one of nine points of the layer's bounds without moving the layer on screen.
    AEW.def("anchor.move", { label: "Move anchor (keep appearance)", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, done = [], skipped = [];
        if (!sl.length) AEW.fail("Select at least one layer");
        var fx = { left: 0, center: 0.5, right: 1 }[a.x || "center"], fy = { top: 0, center: 0.5, bottom: 1 }[a.y || "center"];
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], tg = L.property("ADBE Transform Group"), ap = tg.property("ADBE Anchor Point"), pos = tg.property("ADBE Position"), why = "";
            if (L.locked) why = "locked"; else if (L instanceof CameraLayer || L instanceof LightLayer) why = "no anchor"; else if (!L.hasVideo) why = "no picture (audio only)";
            else if (ap.numKeys || pos.numKeys || ap.expressionEnabled || pos.expressionEnabled || pos.dimensionsSeparated) why = "anchor or position is animated, separated or driven by an expression";
            else if (L.threeDLayer) why = "3D layer (rotation on X/Y makes the correction view-dependent)";
            if (why) { skipped.push({ layer: L.name, why: why }); continue; }
            var r = L.sourceRectAtTime(comp.time, false), na = [r.left + r.width * fx, r.top + r.height * fy], oa = ap.value, sc = tg.property("ADBE Scale").value, rot = tg.property("ADBE Rotate Z").value * Math.PI / 180;
            var dx = (na[0] - oa[0]) * sc[0] / 100, dy = (na[1] - oa[1]) * sc[1] / 100, p = pos.value;
            AEW.touch();
            ap.setValue([na[0], na[1], oa.length > 2 ? oa[2] : 0]);
            pos.setValue([p[0] + dx * Math.cos(rot) - dy * Math.sin(rot), p[1] + dx * Math.sin(rot) + dy * Math.cos(rot), p.length > 2 ? p[2] : 0]);
            done.push(L.name);
        }
        return { moved: done, skipped: skipped };
    } });

    AEW.def("audit.project", { label: "Audit missing media and effects", run: function () {
        var missing = [], fonts = {}, fx = {}, i, li, installed = {}, e = app.effects, comps = 0;
        for (i = 0; i < e.length; i++) installed[e[i].matchName] = 1;
        for (i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof FootageItem && it.footageMissing) missing.push({ name: it.name, path: it.mainSource.file ? it.mainSource.file.fsName : null });
            if (it instanceof CompItem) { comps++; for (li = 1; li <= it.numLayers; li++) {
                var l = it.layer(li), par = l.property("ADBE Effect Parade"), k;
                if (l instanceof TextLayer) { try { fonts[l.property("ADBE Text Properties").property("ADBE Text Document").value.font] = 1; } catch (er) {} }
                if (par) for (k = 1; k <= par.numProperties; k++) if (!installed[par.property(k).matchName]) fx[par.property(k).name + " [" + par.property(k).matchName + "]"] = (fx[par.property(k).name + " [" + par.property(k).matchName + "]"] || 0) + 1;
            } }
        }
        var f = [], m = [], k2; for (k2 in fonts) if (fonts.hasOwnProperty(k2)) f.push(k2); for (k2 in fx) if (fx.hasOwnProperty(k2)) m.push({ effect: k2, uses: fx[k2] });
        return { comps: comps, missingFootage: missing, missingEffects: m, fontsUsed: f, fontNote: "AE 17.5 scripting cannot list installed fonts; these are the fonts the project asks for." };
    } });

    // Facts that explain choppy PLAYBACK (as opposed to choppy footage or animation). Read-only.
    AEW.def("preview.diagnose", { label: "Preview diagnosis", run: function () {
        var comp = AEW.needComp(), facts = [], flags = [], i, rf = comp.resolutionFactor, mb = 0, fb = 0, fx = 0, mismatch = [];
        facts.push("Comp " + comp.width + "x" + comp.height + " at " + (Math.round(comp.frameRate * 1000) / 1000) + " fps, preview resolution 1/" + rf[0]);
        for (i = 1; i <= comp.numLayers; i++) {
            var l = comp.layer(i); if (!l.enabled) continue;
            if (l.motionBlur) mb++;
            try { if (l.frameBlendingType !== FrameBlendingType.NO_FRAME_BLEND) fb++; } catch (e) {}
            var par = l.property("ADBE Effect Parade"); if (par) fx += par.numProperties;
            try { if (l.source && l.source.mainSource && l.source.mainSource.file && l.hasVideo && !l.source.mainSource.isStill) { var sf = l.source.mainSource.conformFrameRate || l.source.mainSource.nativeFrameRate; if (sf && Math.abs(sf - comp.frameRate) > 0.01 && l.stretch === 100 && !l.timeRemapEnabled) mismatch.push(l.name + " is " + (Math.round(sf * 1000) / 1000) + " fps in a " + (Math.round(comp.frameRate * 1000) / 1000) + " fps comp"); } } catch (e2) {}
        }
        facts.push(comp.numLayers + " layers, " + fx + " effects, motion blur on " + mb + " layer(s)" + (comp.motionBlur ? " (enabled for the comp)" : " (comp switch off)") + ", frame blending on " + fb + " layer(s)" + (comp.frameBlending ? " (enabled)" : " (comp switch off)"));
        if (rf[0] === 1 && (comp.width * comp.height > 1920 * 1080 || fx > 20)) flags.push("Full-resolution preview of a heavy comp: try Half or Third for playback");
        if (comp.motionBlur && mb) flags.push("Motion blur is being computed during preview");
        if (comp.frameBlending && fb) flags.push("Frame blending / Pixel Motion is being computed during preview");
        for (i = 0; i < mismatch.length; i++) flags.push("Frame-rate mismatch (this is judder in the footage timing, not preview speed): " + mismatch[i]);
        return { comp: comp.name, facts: facts, flags: flags };
    } });

    // Shot context for the offline recommender: what kind of moment is the playhead in?
    AEW.def("context.shot", { label: "Shot context", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, caption = false, text = 0, t = comp.time, beat = null, mp = comp.markerProperty;
        for (i = 1; i <= comp.numLayers; i++) {
            var l = comp.layer(i);
            if (l instanceof TextLayer && l.enabled && l.inPoint <= t && l.outPoint > t) {
                text++;
                try { var r = l.sourceRectAtTime(t, false), pos = l.property("ADBE Transform Group").property("ADBE Position").valueAtTime(t, false); if (pos[1] + r.top > comp.height * 0.6) caption = true; } catch (e) {}
            }
        }
        for (i = 1; i <= mp.numKeys; i++) { var p = null; try { p = mp.keyValue(i).getParameters(); } catch (e2) {} if (p && p.aew) { var d = (mp.keyTime(i) - t) * 1000; if (beat === null || Math.abs(d) < Math.abs(beat)) beat = d; } }
        var len = sl.length ? (AEW.range(comp, sl).end - AEW.range(comp, sl).start) : comp.workAreaDuration;
        return { shotLength: len, captionArea: caption, textLayersAtPlayhead: text, nearBeatMs: beat === null ? null : Math.abs(beat), aspect: comp.width / comp.height };
    } });

    // ---- additions promoted from the reference videos' task list (original implementations)
    // Toggle effects off for faster previews; a second press re-enables exactly the ones this command turned off.
    AEW._fxOff = AEW._fxOff || {};
    AEW.def("fx.toggle", { label: "Toggle effects (preview speed)", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), layers = [], i, k, key = String(comp.id), mem = AEW._fxOff[key];
        if (a.scope === "selection" && sl.length) layers = sl; else for (i = 1; i <= comp.numLayers; i++) layers.push(comp.layer(i));
        if (mem && mem.length) { // only a restore if those effects are in fact still off (the editor may have pressed Ctrl+Z)
            var stillOff = 0;
            for (i = 0; i < mem.length; i++) { try { var Lc = comp.layer(mem[i].layer), fc = Lc.property("ADBE Effect Parade").property(mem[i].fx); if (fc && fc.name === mem[i].name && !fc.enabled) stillOff++; } catch (e0) {} }
            if (!stillOff) { AEW._fxOff[key] = null; mem = null; }
        }
        if (mem && mem.length) { // restore
            var back = 0;
            for (i = 0; i < mem.length; i++) { try { var L = comp.layer(mem[i].layer), fx = L.property("ADBE Effect Parade").property(mem[i].fx); if (fx && fx.name === mem[i].name && !fx.enabled) { AEW.touch(); fx.enabled = true; back++; } } catch (e) {} }
            AEW._fxOff[key] = null;
            return { state: "restored", effects: back };
        }
        var off = [];
        for (i = 0; i < layers.length; i++) { var par = layers[i].property("ADBE Effect Parade"); if (!par || layers[i].locked) continue; for (k = 1; k <= par.numProperties; k++) if (par.property(k).enabled) { AEW.touch(); par.property(k).enabled = false; off.push({ layer: layers[i].index, fx: k, name: par.property(k).name }); } }
        if (!off.length) AEW.fail("No enabled effects to turn off");
        AEW._fxOff[key] = off;
        return { state: "disabled", effects: off.length, note: "Press again to turn the same effects back on. Final renders use whatever is enabled at render time." };
    } });

    // Easing presets for the selected keyframes (temporal ease only; values and key times are untouched).
    AEW.def("ease.apply", { label: "Ease selected keyframes", mutates: true, run: function (a) {
        var comp = AEW.needComp(), props = comp.selectedProperties, presets = { smooth: [33, 33], snappy: [10, 85], soft: [60, 60], inOnly: [75, 0.1], outOnly: [0.1, 75] }, pr = presets[a.preset || "smooth"], n = 0, i, k, d;
        if (!pr) AEW.fail("Unknown easing preset");
        for (i = 0; i < props.length; i++) {
            var p = props[i]; if (p.propertyType !== PropertyType.PROPERTY || !p.selectedKeys || !p.selectedKeys.length) continue;
            var dims = (p.propertyValueType === PropertyValueType.TwoD || p.propertyValueType === PropertyValueType.ThreeD) ? (p.propertyValueType === PropertyValueType.TwoD ? 2 : 3) : 1, keys = p.selectedKeys;
            for (k = 0; k < keys.length; k++) {
                var ein = [], eout = []; for (d = 0; d < dims; d++) { ein.push(new KeyframeEase(0, pr[1])); eout.push(new KeyframeEase(0, pr[0])); } // out-influence then in-influence of the next key
                AEW.touch(); p.setInterpolationTypeAtKey(keys[k], KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER); p.setTemporalEaseAtKey(keys[k], ein, eout); n++;
            }
        }
        if (!n) AEW.fail("No keyframes selected", "Select keyframes in the timeline first");
        return { keys: n, preset: a.preset || "smooth", outInfluence: pr[0], inInfluence: pr[1] };
    } });

    // Align selected layers to the comp frame or to the title/action-safe area, by their visible bounds.
    AEW.def("align.to", { label: "Align to frame or safe area", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), m = a.safe === "title" ? 0.1 : (a.safe === "action" ? 0.05 : 0), done = [], skipped = [], i;
        if (!sl.length) AEW.fail("Select at least one layer");
        var box = { l: comp.width * m, r: comp.width * (1 - m), t: comp.height * m, b: comp.height * (1 - m) };
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], tg = L.property("ADBE Transform Group"), why = "";
            if (L.locked) why = "locked"; else if (!L.hasVideo) why = "no picture (audio only)"; else if (L.parent) why = "parented"; else if (L.threeDLayer || L instanceof CameraLayer || L instanceof LightLayer) why = "3D";
            else if (tg.property("ADBE Position").numKeys || tg.property("ADBE Position").expressionEnabled || tg.property("ADBE Position").dimensionsSeparated) why = "position is animated or separated";
            else if (Math.abs(tg.property("ADBE Rotate Z").value % 360) > 0.001) why = "rotated";
            if (why) { skipped.push({ layer: L.name, why: why }); continue; }
            var r = L.sourceRectAtTime(comp.time, false), ap = tg.property("ADBE Anchor Point").value, sc = tg.property("ADBE Scale").value, pos = tg.property("ADBE Position").value;
            var left = pos[0] + (r.left - ap[0]) * sc[0] / 100, top = pos[1] + (r.top - ap[1]) * sc[1] / 100, w = r.width * sc[0] / 100, h = r.height * sc[1] / 100, dx = 0, dy = 0;
            if (w < 0) { left += w; w = -w; } if (h < 0) { top += h; h = -h; }
            if (a.x === "left") dx = box.l - left; else if (a.x === "center") dx = (box.l + box.r) / 2 - (left + w / 2); else if (a.x === "right") dx = box.r - (left + w);
            if (a.y === "top") dy = box.t - top; else if (a.y === "center") dy = (box.t + box.b) / 2 - (top + h / 2); else if (a.y === "bottom") dy = box.b - (top + h);
            AEW.touch(); tg.property("ADBE Position").setValue([pos[0] + dx, pos[1] + dy, pos.length > 2 ? pos[2] : 0]); done.push(L.name);
        }
        return { aligned: done, skipped: skipped, area: a.safe || "frame" };
    } });
})();