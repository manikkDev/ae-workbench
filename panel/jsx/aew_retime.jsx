// Version 3 retiming: duplicate-frame remover (Time Remap hold keys on the layer itself, undoable with "Remove KF"),
// smooth slow motion (Twixtor if installed, else AE Pixel Motion) and eased speed-ramp presets.
(function () {
    var TAG = "[AEW dedupe] ";
    function one(comp, a) {
        var L;
        if (a.layerIndex) { if (a.layerIndex < 1 || a.layerIndex > comp.numLayers) AEW.fail("No layer " + a.layerIndex + " in this comp"); L = comp.layer(a.layerIndex); }
        else { var sl = AEW.sel(comp); if (sl.length !== 1) AEW.fail("Select exactly one footage layer"); L = sl[0]; }
        if (!(L.source && L.hasVideo) || (L.source.mainSource && L.source.mainSource.isStill)) AEW.fail("'" + L.name + "' is not a video or precomp layer");
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked");
        return L;
    }
    function readTag(L) {
        var c = L.comment || "", k = c.lastIndexOf(TAG), o;
        if (k < 0) return null;
        try { o = JSON.parse(c.slice(k + TAG.length)); } catch (e) { return null; }
        o.original = c.slice(0, k).replace(/\n$/, "");
        return o;
    }
    function holdAll(tr) { for (var k = 1; k <= tr.numKeys; k++) tr.setInterpolationTypeAtKey(k, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD); }
    // Keys at `times` must already exist; every other key goes. Removing them all would switch remapping off (17.5).
    function keepOnly(tr, times) {
        for (var k = tr.numKeys; k >= 1; k--) {
            var t = tr.keyTime(k), mine = false, i;
            for (i = 0; i < times.length; i++) if (Math.abs(times[i] - t) < 1e-6) { mine = true; break; }
            if (!mine) tr.removeKey(k);
        }
    }

    // ================= duplicate-frame remover
    AEW.def("frames.dedupe", { label: "Remove duplicate frames", mutates: true, run: function (a) {
        var comp = AEW.needComp(), L = one(comp, a), keep = a.keepFrames, mode = a.mode || "remove", i;
        if (mode !== "remove" && mode !== "even") AEW.fail("mode must be remove or even");
        if (!(keep instanceof Array) || !keep.length) AEW.fail("No frame list supplied", "Run the analysis first");
        for (i = 0; i < keep.length; i++) if (typeof keep[i] !== "number" || keep[i] < 0 || Math.floor(keep[i]) !== keep[i] || (i && keep[i] <= keep[i - 1])) AEW.fail("keepFrames must be increasing whole frame numbers");
        if (readTag(L)) AEW.fail("Duplicate frames were already removed from '" + L.name + "'", "Use Remove KF first to restore it");
        if (L.timeRemapEnabled || L.stretch !== 100) AEW.fail("'" + L.name + "' is already retimed (time remap or stretch)", "Use it on an untouched footage layer");
        if (!L.canSetTimeRemapEnabled) AEW.fail("This layer cannot be time-remapped");
        var fps = L.source.frameRate, srcFrames = Math.round(L.source.duration * fps);
        if (!(a.sourceFps > 0) || Math.abs(a.sourceFps - fps) > fps * 0.01) AEW.fail("The analysis read " + a.sourceFps + " fps but After Effects plays this footage at " + fps.toFixed(3) + " fps", "Interpret the footage at its native rate or re-run the analysis");
        if (keep[keep.length - 1] >= srcFrames + 1) AEW.fail("The frame list does not belong to this footage (frame " + keep[keep.length - 1] + " of " + srcFrames + ")");
        // frames shown in the visible span, each mapped to the last kept frame at or before it
        var f0 = Math.round((L.inPoint - L.startTime) * fps), f1 = Math.min(srcFrames, Math.ceil((L.outPoint - L.startTime) * fps - 1e-6)), uniq = [], p = 0, f;
        for (f = f0; f < f1; f++) {
            while (p + 1 < keep.length && keep[p + 1] <= f) p++;
            var rep = keep[p] <= f ? keep[p] : f;
            if (!uniq.length || uniq[uniq.length - 1] !== rep) uniq.push(rep);
        }
        var n = uniq.length, shown = f1 - f0;
        if (!n || n === shown) AEW.fail("No duplicate frames in the visible part of '" + L.name + "'");
        var cfd = comp.frameDuration, tin = L.inPoint, tout = L.outPoint, times = [], vals = [];
        var span = Math.round((tout - tin) / cfd);
        for (i = 0; i < n; i++) {
            times.push(mode === "remove" ? tin + i * cfd : (n <= span ? tin + Math.round(i * span / n) * cfd : tin + i * (tout - tin) / n));
            vals.push(uniq[i] / fps);
        }
        var newOut = mode === "remove" ? tin + n * cfd : tout;
        var undo = { v: 1, startTime: L.startTime, inPoint: tin, outPoint: tout, mode: mode, unique: n, shown: shown };
        AEW.touch();
        L.timeRemapEnabled = true;
        var tr = L.property("ADBE Time Remapping");
        tr.setValuesAtTimes(times, vals); // new keys first, then drop the default ones
        keepOnly(tr, times);
        holdAll(tr);
        L.inPoint = tin; L.outPoint = newOut; // 17.5: in point first, out point after
        L.comment = (L.comment ? L.comment + "\n" : "") + TAG + JSON.stringify(undo);
        return { layer: L.name, index: L.index, mode: mode, sourceFrames: shown, uniqueFrames: n, duplicatesRemoved: shown - n,
                 before: { inPoint: tin, outPoint: tout, duration: tout - tin }, after: { inPoint: L.inPoint, outPoint: L.outPoint, duration: L.outPoint - L.inPoint }, keys: tr.numKeys };
    } });

    AEW.def("frames.dedupeUndo", { label: "Remove KF (restore duplicate frames)", mutates: true, run: function (a) {
        var comp = AEW.needComp(), L = one(comp, a), u = readTag(L);
        if (!u) AEW.fail("'" + L.name + "' has no duplicate-frame removal to undo");
        AEW.touch();
        L.timeRemapEnabled = false;
        L.startTime = u.startTime; L.inPoint = u.inPoint; L.outPoint = u.outPoint;
        L.comment = u.original;
        return { layer: L.name, index: L.index, inPoint: L.inPoint, outPoint: L.outPoint, restored: true };
    } });

    // ================= engines
    // Probed live on this PC (17.5): Twixtor Pro "Twixtor 45" and Twixtor "Twixtor 45 Lite", param "Speed %" = <matchName>-0005.
    // "Twixtor 4 Vectors In" is a different tool (external vectors) and is not a retimer by itself.
    var KNOWN = { "Twixtor 45": "Twixtor 45-0005", "Twixtor 45 Lite": "Twixtor 45 Lite-0005" };
    function engines() {
        var e = app.effects, out = [], i;
        for (i = 0; i < e.length; i++) if (/twixtor/i.test(e[i].displayName) && !/vectors in/i.test(e[i].displayName))
            out.push({ name: e[i].displayName, matchName: e[i].matchName, speedParam: KNOWN[e[i].matchName] ? { name: "Speed %", matchName: KNOWN[e[i].matchName] } : null });
        out.sort(function (x, y) { return (y.matchName === "Twixtor 45") - (x.matchName === "Twixtor 45"); }); // Pro first
        return out;
    }
    // Unknown Twixtor builds: find the speed parameter by its name at run time.
    function speedParam(fx) {
        if (KNOWN[fx.matchName]) { try { return fx.property(KNOWN[fx.matchName]); } catch (e) {} }
        for (var k = 1; k <= fx.numProperties; k++) if (/^speed\s*%?$/i.test(fx.property(k).name)) return fx.property(k);
        return null;
    }

    // Ramp presets. keys: [u (0..1 of the ramp length), speed] where speed is a number (1 = 100 %), "m" (minSpeed) or
    // "f" (maxSpeed). anchor = the u that lands on the playhead. After the last key the clip keeps the last speed.
    // avg: per segment average speed override (reverse segment); otherwise the average of its two end speeds, which
    // with 33.3 % influence makes the speed change linearly between keys (AE's bezier is then a cubic Hermite).
    var PRESETS = [
        { id: "slowHit", label: "Slow-mo hit", tip: "100% into slow motion, hold, back to 100%", anchor: 0.5, len: 24, keys: [[0, 1], [0.3, "m"], [0.7, "m"], [1, 1]] },
        { id: "rampIn", label: "Ramp in", tip: "Speeds up, then ramps down into slow motion and stays slow", anchor: 0.5, len: 24, keys: [[0, 1], [0.3, "f"], [1, "m"]] },
        { id: "rampOut", label: "Ramp out", tip: "Slow motion, then accelerates fast and settles at 100%", anchor: 0.5, len: 24, keys: [[0, 1], [0.2, "m"], [0.55, "m"], [0.85, "f"], [1, 1]] },
        { id: "flash", label: "Flash ramp", tip: "Very short fast-slow-fast punch", anchor: 0.5, len: 10, keys: [[0, 1], [0.3, "f"], [0.5, "m"], [0.7, "f"], [1, 1]] },
        { id: "velocity", label: "Velocity edit", tip: "Quick speed-up into the beat at the playhead, hard slow-down after", anchor: 0.35, len: 30, keys: [[0, 1], [0.35, "f"], [0.42, "m"], [0.85, "m"], [1, 1]] },
        { id: "smoothStop", label: "Smooth stop", tip: "Eases down to a freeze at the playhead", anchor: 1, len: 18, keys: [[0, 1], [1, 0]] },
        { id: "reverseBounce", label: "Reverse bounce", tip: "Stops, plays backwards, then forwards again", anchor: 0.5, len: 24, keys: [[0, 1], [0.3, 0], [0.7, 0], [1, 1]], avg: { 1: -1 } }
    ];
    AEW.retimePresets = PRESETS;

    AEW.def("retime.engines", { label: "Retiming engines", run: function () {
        var list = engines();
        return { engines: list, twixtor: list[0] || null, auto: list.length ? "twixtor" : "pixelMotion", presets: PRESETS };
    } });

    AEW.def("retime.smooth", { label: "Smooth slow motion", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), speed = Number(a.speed), want = a.engine || "auto", list = engines(), i;
        if (!(speed >= 5 && speed <= 400)) AEW.fail("Speed must be 5 to 400 %");
        if (want !== "auto" && want !== "twixtor" && want !== "pixelMotion" && want !== "frameMix") AEW.fail("engine must be auto, twixtor, pixelMotion or frameMix");
        if (want === "twixtor" && !list.length) AEW.fail("Twixtor is not installed", "Use Pixel Motion");
        var eng = want === "auto" ? (list.length ? "twixtor" : "pixelMotion") : want, out = [], skipped = [], todo = [];
        if (!sl.length) AEW.fail("Select one or more footage layers");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], why = null;
            if (!(L.source && L.hasVideo) || (L.source.mainSource && L.source.mainSource.isStill)) why = "not a video or precomp layer";
            else if (L.locked) why = "locked";
            else if (L.stretch < 0) why = "reversed (negative stretch)";
            else if (eng === "twixtor" && L.stretch !== 100) why = "Twixtor needs layer stretch 100%";
            else if (eng === "twixtor" && !L.timeRemapEnabled && !L.canSetTimeRemapEnabled) why = "cannot be time-remapped";
            else if (eng !== "twixtor" && L.timeRemapEnabled) why = "already time-remapped (speed comes from its keys; use a ramp or turn remapping off)";
            if (why) skipped.push({ layer: L.name, index: L.index, why: why }); else todo.push(L);
        }
        if (!todo.length) AEW.fail("Nothing to retime: " + skipped[0].layer + " is " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var L2 = todo[i], tin = L2.inPoint, span = L2.outPoint - L2.inPoint, r = { layer: L2.name, index: L2.index };
            if (eng === "twixtor") {
                var par = L2.property("ADBE Effect Parade"), fx = null, k;
                for (k = 1; k <= par.numProperties; k++) if (par.property(k).matchName === list[0].matchName) { fx = par.property(k); break; }
                var reused = !!fx;
                if (!fx) fx = par.addProperty(list[0].matchName);
                var sp = speedParam(fx);
                if (!sp) throw new Error("Twixtor's speed parameter was not found on '" + fx.name + "'");
                if (reused && sp.numKeys === 0 && sp.value > 0) span = span * sp.value / 100; // back to the 100 % length before re-timing
                sp.setValue(speed);
                L2.frameBlendingType = FrameBlendingType.NO_FRAME_BLEND; // Twixtor makes the in-between frames itself
                if (!L2.timeRemapEnabled) L2.timeRemapEnabled = true; // lets the layer run past the source end (last frame holds)
                L2.inPoint = tin; L2.outPoint = tin + span * 100 / speed;
                r.method = "twixtor"; r.effect = fx.name; r.speedParam = sp.matchName;
            } else {
                var oldS = L2.stretch, srcIn = (tin - L2.startTime) * 100 / oldS, newS = 10000 / speed;
                L2.stretch = newS;
                L2.startTime = tin - srcIn * newS / 100;
                L2.inPoint = tin; L2.outPoint = Math.min(tin + span * newS / oldS, L2.startTime + L2.source.duration * newS / 100); // never past the source end
                L2.frameBlendingType = eng === "frameMix" ? FrameBlendingType.FRAME_MIX : FrameBlendingType.PIXEL_MOTION;
                r.method = "stretch"; r.stretch = L2.stretch;
            }
            r.inPoint = L2.inPoint; r.outPoint = L2.outPoint; out.push(r);
        }
        if (eng !== "twixtor") comp.frameBlending = true;
        return { engine: eng, speed: speed, layers: out, skipped: skipped,
                 note: eng === "twixtor" ? "Twixtor Speed % set; time remapping is on only so the layer can run longer than its source" : "Pixel Motion needs the comp's frame-blending switch, which is now on" };
    } });

    // ================= speed ramps
    function hermiteSpeed(a, b, c, u) { return a * (1 - 4 * u + 3 * u * u) + b * (3 * u * u - 2 * u) + 6 * c * (u - u * u); }
    AEW.retimeHermiteSpeed = hermiteSpeed; // tests and the panel drawing use the same formula

    AEW.def("retime.ramp", { label: "Speed ramp", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), pre = null, i;
        for (i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === a.preset) pre = PRESETS[i];
        if (!pre) AEW.fail("Unknown ramp preset: " + a.preset);
        if (sl.length !== 1) AEW.fail("Select exactly one footage layer");
        var L = sl[0];
        if (!(L.source && L.hasVideo) || (L.source.mainSource && L.source.mainSource.isStill)) AEW.fail("'" + L.name + "' is not a video or precomp layer");
        if (L.locked) AEW.fail("Layer '" + L.name + "' is locked");
        if (L.stretch !== 100) AEW.fail("'" + L.name + "' is stretched (" + L.stretch + "%)", "Set its stretch back to 100% first");
        if (!L.timeRemapEnabled && !L.canSetTimeRemapEnabled) AEW.fail("This layer cannot be time-remapped");
        if (readTag(L)) AEW.fail("'" + L.name + "' has duplicate frames removed", "Use Remove KF first");
        var len = Math.round(a.lengthFrames || pre.len), m = (a.minSpeed === undefined ? 25 : Number(a.minSpeed)) / 100, f = (a.maxSpeed === undefined ? 300 : Number(a.maxSpeed)) / 100;
        if (!(len >= 2 * (pre.keys.length - 1) && len <= 600)) AEW.fail("Length must be " + 2 * (pre.keys.length - 1) + " to 600 frames for " + pre.label);
        if (!(m >= 0.05 && m <= 1)) AEW.fail("Min speed must be 5 to 100 %");
        if (!(f >= 1 && f <= 8)) AEW.fail("Max speed must be 100 to 800 %");
        if (a.at && a.at !== "playhead") AEW.fail("at must be playhead");
        var blend = a.blend || "pixelMotion";
        if (blend !== "pixelMotion" && blend !== "frameMix" && blend !== "none") AEW.fail("blend must be pixelMotion, frameMix or none");
        var cfd = comp.frameDuration, tr = L.property("ADBE Time Remapping"), had = L.timeRemapEnabled;
        var sv = function (t) { return had ? tr.valueAtTime(t, false) : t - L.startTime; };
        var t0 = Math.round((comp.time - pre.anchor * len * cfd) / cfd) * cfd, times = [], sp = [], vals = [], srcDur = L.source.duration;
        for (i = 0; i < pre.keys.length; i++) {
            var v = pre.keys[i][1];
            times.push(t0 + Math.round(pre.keys[i][0] * len) * cfd);
            sp.push(v === "m" ? m : (v === "f" ? f : v));
            if (i && times[i] - times[i - 1] < cfd / 2) AEW.fail("Ramp too short for " + pre.label + ": make it longer");
        }
        var tN = times[times.length - 1], vt = sp[sp.length - 1], origIn = L.inPoint, origOut = L.outPoint;
        if (t0 < origIn - 1e-6) AEW.fail("The ramp would start before the layer (" + (origIn - t0).toFixed(2) + " s too early)", "Move the playhead later or shorten the ramp");
        if (tN > origOut + 1e-6 && vt > 0) AEW.fail("The ramp would run past the layer's end", "Move the playhead earlier or shorten the ramp");
        vals.push(sv(t0));
        for (i = 1; i < times.length; i++) {
            var avg = pre.avg && pre.avg[i - 1] !== undefined ? pre.avg[i - 1] : (sp[i - 1] + sp[i]) / 2;
            vals.push(vals[i - 1] + (times[i] - times[i - 1]) * avg);
        }
        for (i = 0; i < vals.length; i++) if (vals[i] < -1e-6 || vals[i] > srcDur + 1e-6) AEW.fail("The ramp needs source time " + vals[i].toFixed(2) + " s but the clip has 0 to " + srcDur.toFixed(2) + " s", "Lower the max speed, shorten the ramp or move the playhead earlier");
        var head = had ? (tr.valueAtTime(t0 + cfd / 4, false) - tr.valueAtTime(t0 - cfd / 4, false)) / (cfd / 2) : 1;
        var newOut, tailT = null, sOut = sv(origOut);
        if (vt > 0) {
            if (sOut < vals[vals.length - 1] - 1e-6) AEW.fail("The ramp runs past the layer's out point", "Move the playhead earlier or shorten the ramp");
            newOut = tN + (sOut - vals[vals.length - 1]) / vt;            // keeps the original trim at the end
            tailT = tN + (srcDur - vals[vals.length - 1]) / vt;           // source end, at the tail speed
            if (tailT - tN < cfd / 2) tailT = null;
        } else newOut = Math.max(origOut, tN + cfd);                      // speed 0: holds the last frame to the old end
        AEW.touch();
        if (!had) L.timeRemapEnabled = true;
        var all = times.slice(), allV = vals.slice();
        if (tailT !== null) { all.push(tailT); allV.push(srcDur); }
        tr.setValuesAtTimes(all, allV);
        var keepT = all.slice();
        for (i = 1; i <= tr.numKeys; i++) if (tr.keyTime(i) < t0 - 1e-6) keepT.push(tr.keyTime(i)); // keys before the ramp stay
        keepOnly(tr, keepT);
        var ease = 100 / 3, out = [];
        for (i = 0; i < all.length; i++) {
            var k = tr.nearestKeyIndex(all[i]), sIn = i === 0 ? head : (i < sp.length ? sp[i] : vt), sOutK = i < sp.length ? sp[i] : vt;
            tr.setInterpolationTypeAtKey(k, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
            tr.setTemporalEaseAtKey(k, [new KeyframeEase(sIn, ease)], [new KeyframeEase(sOutK, ease)]);
            out.push({ time: all[i], value: allV[i], speed: sOutK });
        }
        L.inPoint = origIn; L.outPoint = newOut;
        if (blend !== "none") { L.frameBlendingType = blend === "frameMix" ? FrameBlendingType.FRAME_MIX : FrameBlendingType.PIXEL_MOTION; comp.frameBlending = true; }
        return { preset: pre.id, label: pre.label, layer: L.name, index: L.index, window: [t0, tN], keys: out, minSpeed: m * 100, maxSpeed: f * 100,
                 tailSpeed: vt * 100, inPoint: L.inPoint, outPoint: L.outPoint, blend: blend };
    } });
})();
