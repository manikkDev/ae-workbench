// Tagged markers (beats etc.). Times are comp seconds; snapped to comp frames here, once.
// Re-applying a tag replaces only markers carrying that tag; every other marker and its metadata survives.
(function () {
    AEW.MAX_MARKERS = 1500;
    function target(comp, a) {
        if (a.target === "layer") {
            var l = a.layerIndex ? comp.layer(a.layerIndex) : (AEW.sel(comp)[0] || null);
            if (!l) AEW.fail("No target layer", "Select the music layer or pass layerIndex");
            if (l.locked) AEW.fail("Layer '" + l.name + "' is locked", "Unlock it or commit to the comp instead");
            return { prop: l.property("ADBE Marker"), label: "layer " + l.name };
        }
        return { prop: comp.markerProperty, label: "comp " + comp.name };
    }
    function tagOf(mv) { try { var p = mv.getParameters(); return p && p.aew ? String(p.aew) : ""; } catch (e) { return ""; } }

    function plan(comp, a) {
        var tg = target(comp, a), prop = tg.prop, fd = comp.frameDuration, tag = a.tag || "beat";
        var lo = (a.rangeStart === undefined) ? -1e9 : a.rangeStart - fd / 2, hi = (a.rangeEnd === undefined) ? 1e9 : a.rangeEnd + fd / 2;
        var i, t, k, remove = [], foreign = [], add = [], skip = [], merge = [], seen = {};
        for (i = 1; i <= prop.numKeys; i++) {
            t = prop.keyTime(i);
            if (tagOf(prop.keyValue(i)) === tag) { if (t >= lo && t <= hi && a.replaceTagged !== false) remove.push(t); }
            else foreign.push(t);
        }
        var times = a.times || [];
        // AE 17.5 slows down sharply and uses gigabytes of memory when a script adds thousands of markers in one go
        // (seen: 5,000 markers drove AfterFX past 12 GB). Refuse early with a way forward instead of freezing the editor.
        if (times.length > AEW.MAX_MARKERS) AEW.fail(times.length + " markers in one commit is more than After Effects handles well (limit " + AEW.MAX_MARKERS + ")", "Commit a shorter range, or use beats instead of a fine subdivision");
        for (i = 0; i < times.length; i++) {
            var f = Math.round(times[i] / fd);
            t = f * fd;
            if (t < 0 || t > comp.duration - fd / 2 || t < lo || t > hi || seen[f]) continue; // off-comp, out of range, or two beats on one frame
            seen[f] = true;
            var clash = false;
            for (k = 0; k < foreign.length; k++) if (Math.abs(foreign[k] - t) < fd / 2) { clash = true; break; }
            if (clash) { if (a.policy === "merge") merge.push(t); else skip.push(t); } else add.push(t);
        }
        return { tg: tg, tag: tag, remove: remove, add: add, skip: skip, merge: merge, foreignKept: foreign.length };
    }
    function summary(p) {
        return { target: p.tg.label, tag: p.tag, willAdd: p.add.length, willReplace: p.remove.length, skippedExisting: p.skip.length,
                 mergedIntoExisting: p.merge.length, otherMarkersKept: p.foreignKept, times: p.add };
    }

    AEW.def("markers.plan", { label: "Preview markers", run: function (a) { return summary(plan(AEW.needComp(), a)); } });

    AEW.def("markers.apply", { label: "Markers", mutates: true, run: function (a) {
        var comp = AEW.needComp(), p = plan(comp, a), prop = p.tg.prop, i, mv, pr;
        if (!p.add.length && !p.remove.length && !p.merge.length) return summary(p);
        AEW.touch();
        for (i = p.remove.length - 1; i >= 0; i--) prop.removeKey(prop.nearestKeyIndex(p.remove[i]));
        for (i = 0; i < p.add.length; i++) {
            mv = new MarkerValue(a.comment === undefined ? "" : String(a.comment));
            mv.setParameters({ aew: p.tag });
            if (a.label !== undefined) { try { mv.label = a.label; } catch (e) {} }
            prop.setValueAtTime(p.add[i], mv);
        }
        for (i = 0; i < p.merge.length; i++) { // keep the existing marker's comment/duration/params, only add our tag
            var ki = prop.nearestKeyIndex(p.merge[i]);
            mv = prop.keyValue(ki); pr = mv.getParameters() || {}; pr.aewAlso = p.tag; mv.setParameters(pr);
            prop.setValueAtKey(ki, mv);
        }
        return summary(p);
    } });

    AEW.def("markers.clear", { label: "Clear tagged markers", mutates: true, run: function (a) {
        var comp = AEW.needComp(), tg = target(comp, a), prop = tg.prop, n = 0, i;
        var untagged = 0, mv, pr;
        for (i = prop.numKeys; i >= 1; i--) {
            mv = prop.keyValue(i);
            if (tagOf(mv) === (a.tag || "beat")) { AEW.touch(); prop.removeKey(i); n++; continue; }
            pr = null; try { pr = mv.getParameters(); } catch (e) {}
            if (pr && pr.aewAlso === (a.tag || "beat")) { delete pr.aewAlso; AEW.touch(); mv.setParameters(pr); prop.setValueAtKey(i, mv); untagged++; } // your own marker stays; only our merge tag goes
        }
        return { target: tg.label, removed: n, mergeTagsCleared: untagged };
    } });

    AEW.def("markers.list", { run: function (a) {
        var comp = AEW.needComp(), tg = target(comp, a), prop = tg.prop, out = [], i, mv;
        for (i = 1; i <= prop.numKeys; i++) { mv = prop.keyValue(i); out.push({ time: prop.keyTime(i), comment: mv.comment, tag: tagOf(mv) }); }
        return { target: tg.label, markers: out };
    } });

    // Stagger selected layers so each starts on the next tagged marker (end-to-end beat-sync helper).
    AEW.def("layers.staggerToMarkers", { label: "Stagger to markers", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), prop = comp.markerProperty, times = [], i, tag = a.tag || "beat";
        if (!sl.length) AEW.fail("Nothing selected", "Select the layers to stagger");
        for (i = 1; i <= prop.numKeys; i++) if ((!a.tag && !a.anyMarker) ? tagOf(prop.keyValue(i)) === tag : (a.anyMarker || tagOf(prop.keyValue(i)) === tag)) if (prop.keyTime(i) >= comp.time - comp.frameDuration / 2) times.push(prop.keyTime(i));
        if (!times.length) AEW.fail("No '" + tag + "' markers at or after the playhead", "Commit beat markers to the comp first");
        var step = Math.max(1, a.every || 1), moved = [];
        for (i = 0; i < sl.length; i++) if (sl[i].locked) AEW.fail("Layer '" + sl[i].name + "' is locked");
        var order = a.bottomFirst === false ? sl : sl.slice(0).reverse();
        for (i = 0; i < order.length; i++) {
            var k = i * step; if (k >= times.length) break;
            AEW.touch();
            order[i].startTime += times[k] - order[i].inPoint;
            moved.push({ layer: order[i].name, inPoint: times[k] });
        }
        return { moved: moved, markersAvailable: times.length };
    } });
})();
