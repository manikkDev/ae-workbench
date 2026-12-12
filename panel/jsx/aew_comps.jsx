// v2 comp tools: navigator tree and list, open, new from preset, settings, trim to work area, crop to selection, frames to PNG, duplicate.
(function () {
    function num(x) { return typeof x === "number" && !isNaN(x); }
    function info(c) { return { id: c.id, name: c.name }; }
    function usersOf(c) { // comps that contain a layer whose source is c
        var out = [], seen = {}, u = c.usedIn, i;
        for (i = 0; i < u.length; i++) if (!seen[u[i].id]) { seen[u[i].id] = 1; out.push(u[i]); }
        return out;
    }
    function childrenOf(c) { var out = [], seen = {}, i, s; for (i = 1; i <= c.numLayers; i++) { s = c.layer(i).source; if (s instanceof CompItem && !seen[s.id]) { seen[s.id] = 1; out.push(s); } } return out; }
    function tree(c, depth, next, key) {
        var o = info(c), kids = next(c), i;
        o[key] = [];
        if (depth < 4) for (i = 0; i < kids.length; i++) o[key].push(tree(kids[i], depth + 1, next, key));
        else if (kids.length) o.more = kids.length;
        return o;
    }
    AEW.def("comp.tree", { label: "Comp navigator", run: function () {
        var c = AEW.needComp();
        return { comp: { id: c.id, name: c.name }, parents: tree(c, 0, usersOf, "parents").parents, children: tree(c, 0, childrenOf, "children").children };
    } });
    AEW.def("comp.open", { label: "Open comp", run: function (a) {
        var it = null; try { it = app.project.itemByID(a.id); } catch (e) {}
        if (!(it instanceof CompItem)) AEW.fail("No comp with id " + a.id);
        it.openInViewer(); AEW._lastCompId = it.id;
        return { id: it.id, name: it.name };
    } });
    AEW.def("comp.list", { label: "List comps", run: function (a) {
        var f = a.filter ? String(a.filter).toLowerCase() : "", out = [], i, it;
        for (i = 1; i <= app.project.numItems; i++) {
            it = app.project.item(i);
            if (!(it instanceof CompItem) || (f && it.name.toLowerCase().indexOf(f) < 0)) continue;
            out.push({ id: it.id, name: it.name, width: it.width, height: it.height, fps: it.frameRate, duration: it.duration, layers: it.numLayers, usedIn: usersOf(it).length, folder: it.parentFolder === app.project.rootFolder ? "" : it.parentFolder.name });
        }
        return { comps: out };
    } });

    var PRESETS = { "1080p30": [1920, 1080, 30], "1080p60": [1920, 1080, 60], "4k30": [3840, 2160, 30], vertical1080: [1080, 1920, 30], square1080: [1080, 1080, 30] };
    function checkSize(w, h) { if (!num(w) || !num(h) || w < 4 || h < 4 || w > 30000 || h > 30000 || Math.floor(w) !== w || Math.floor(h) !== h) AEW.fail("width and height must be whole numbers 4..30000"); }
    function checkFps(f) { if (!num(f) || f < 1 || f > 999) AEW.fail("fps must be 1..999"); }
    function checkDur(d) { if (!num(d) || d <= 0 || d > 10800) AEW.fail("duration must be above 0 and at most 10800 s"); }
    AEW.def("comp.new", { label: "New comp", mutates: true, run: function (a) {
        var pr = a.preset || "1080p30", p = PRESETS[pr], dur = a.duration === undefined ? 10 : a.duration;
        if (pr === "custom") p = [a.width, a.height, a.fps];
        else if (!p) AEW.fail("preset must be 1080p30, 1080p60, 4k30, vertical1080, square1080 or custom");
        checkSize(p[0], p[1]); checkFps(p[2]); checkDur(dur);
        var name = a.name ? String(a.name) : AEW.uniqueItemName("Comp " + (pr === "custom" ? p[0] + "x" + p[1] : pr));
        AEW.touch();
        var c = app.project.items.addComp(name, p[0], p[1], 1, dur, p[2]);
        c.openInViewer(); AEW._lastCompId = c.id;
        return { id: c.id, name: c.name, width: c.width, height: c.height, fps: c.frameRate, duration: c.duration };
    } });

    // Move a top-level layer's position (and a camera/light's point of interest) by dx, dy, keys included.
    function shiftProp(p, d) {
        var k, v, i;
        if (p.numKeys) for (k = 1; k <= p.numKeys; k++) { v = p.keyValue(k); if (typeof v === "number") v += d[0]; else for (i = 0; i < d.length && i < v.length; i++) v[i] += d[i]; p.setValueAtKey(k, v); }
        else { v = p.value; if (typeof v === "number") v += d[0]; else for (i = 0; i < d.length && i < v.length; i++) v[i] += d[i]; p.setValue(v); }
    }
    function shiftLayer(L, dx, dy, notes) {
        var tg = L.property("ADBE Transform Group"), pos = tg.property("ADBE Position"), lk = L.locked;
        if (lk) L.locked = false; // the comp's own geometry changes: locked layers must follow (relocked below)
        if (pos.dimensionsSeparated) { shiftProp(tg.property("ADBE Position_0"), [dx]); shiftProp(tg.property("ADBE Position_1"), [dy]); }
        else shiftProp(pos, [dx, dy]);
        if ((L instanceof CameraLayer || L instanceof LightLayer) && tg.property("ADBE Anchor Point")) shiftProp(tg.property("ADBE Anchor Point"), [dx, dy]);
        if (pos.expressionEnabled) notes.push(L.name + ": position has an expression, its result may not follow");
        if (lk) L.locked = true;
    }
    function shiftAll(comp, dx, dy, notes) { var i, n = 0; for (i = 1; i <= comp.numLayers; i++) if (!comp.layer(i).parent) { shiftLayer(comp.layer(i), dx, dy, notes); n++; } return n; }

    AEW.def("comp.settings", { label: "Comp settings", mutates: true, run: function (a) {
        var c = AEW.needComp(), w = a.width === undefined ? c.width : a.width, h = a.height === undefined ? c.height : a.height, notes = [];
        if (a.width === undefined && a.height === undefined && a.fps === undefined && a.duration === undefined) AEW.fail("Give width, height, fps or duration");
        checkSize(w, h);
        if (a.fps !== undefined) checkFps(a.fps);
        if (a.duration !== undefined) checkDur(a.duration);
        var ow = c.width, oh = c.height, moved = 0;
        AEW.touch();
        if (a.fps !== undefined) c.frameRate = a.fps;
        if (a.duration !== undefined) c.duration = a.duration;
        if (w !== ow || h !== oh) {
            c.width = w; c.height = h;
            if (a.recenter) moved = shiftAll(c, (w - ow) / 2, (h - oh) / 2, notes);
        }
        return { width: c.width, height: c.height, fps: c.frameRate, duration: c.duration, recentered: moved, notes: notes };
    } });

    AEW.def("comp.trimToWorkArea", { label: "Trim comp to work area", mutates: true, run: function () {
        var c = AEW.needComp(), ws = c.workAreaStart, wd = c.workAreaDuration, i, mk = c.markerProperty, keep = [], dropped = 0;
        if (ws < c.frameDuration / 2 && Math.abs(wd - c.duration) < c.frameDuration / 2) AEW.fail("The work area already covers the whole comp");
        for (i = 1; i <= mk.numKeys; i++) { var t = mk.keyTime(i) - ws; if (t >= 0 && t <= wd) keep.push([t, mk.keyValue(i)]); else dropped++; }
        AEW.touch();
        for (i = 1; i <= c.numLayers; i++) { var L = c.layer(i), lk = L.locked; if (lk) L.locked = false; L.startTime -= ws; if (lk) L.locked = true; }
        while (mk.numKeys) mk.removeKey(mk.numKeys);
        for (i = 0; i < keep.length; i++) mk.setValueAtTime(keep[i][0], keep[i][1]);
        c.workAreaStart = 0; c.duration = wd; c.workAreaDuration = wd;
        c.time = Math.max(0, Math.min(c.time - ws, wd - c.frameDuration));
        return { duration: c.duration, shiftedBy: -ws, layers: c.numLayers, compMarkersKept: keep.length, compMarkersDropped: dropped };
    } });

    AEW.def("comp.cropToSelection", { label: "Crop comp to selection", mutates: true, run: function (a) {
        var c = AEW.needComp(), sl = AEW.sel(c), m = a.margin === undefined ? 0 : a.margin, skipped = [], used = [], i, k, notes = [];
        if (!num(m) || m < 0 || m > 10000) AEW.fail("margin must be 0..10000 px");
        if (!sl.length) AEW.fail("Select the layers to crop to");
        var bx = { l: 1e12, t: 1e12, r: -1e12, b: -1e12 };
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], w = (L instanceof CameraLayer || L instanceof LightLayer || L.threeDLayer) ? "3D" : (!L.hasVideo ? "no picture" : (L.parent ? "parented" : ""));
            if (w) { AEW.skip(skipped, L, w); continue; }
            var tg = L.property("ADBE Transform Group"), r = L.sourceRectAtTime(c.time, false), ap = tg.property("ADBE Anchor Point").valueAtTime(c.time, false), sc = tg.property("ADBE Scale").valueAtTime(c.time, false), p = tg.property("ADBE Position").valueAtTime(c.time, false), ro = tg.property("ADBE Rotate Z").valueAtTime(c.time, false) * Math.PI / 180;
            var cs = [[r.left, r.top], [r.left + r.width, r.top], [r.left, r.top + r.height], [r.left + r.width, r.top + r.height]];
            for (k = 0; k < 4; k++) { var x = (cs[k][0] - ap[0]) * sc[0] / 100, y = (cs[k][1] - ap[1]) * sc[1] / 100, X = p[0] + x * Math.cos(ro) - y * Math.sin(ro), Y = p[1] + x * Math.sin(ro) + y * Math.cos(ro); bx.l = Math.min(bx.l, X); bx.r = Math.max(bx.r, X); bx.t = Math.min(bx.t, Y); bx.b = Math.max(bx.b, Y); }
            used.push(L.name);
        }
        if (!used.length) AEW.fail("None of the selected layers has 2D bounds: " + skipped[0].why);
        var l = Math.floor(bx.l - m), t = Math.floor(bx.t - m), w2 = Math.ceil(bx.r + m) - l, h2 = Math.ceil(bx.b + m) - t;
        if (w2 < 4 || h2 < 4 || w2 > 30000 || h2 > 30000) AEW.fail("The cropped size " + w2 + "x" + h2 + " is outside 4..30000 px");
        AEW.touch();
        var n = shiftAll(c, -l, -t, notes);
        c.width = w2; c.height = h2;
        return { width: w2, height: h2, offset: [-l, -t], boundsOf: used, layersMoved: n, notes: notes, skipped: skipped };
    } });

    AEW.def("comp.duplicate", { label: "Duplicate comp", mutates: true, run: function () {
        var c = AEW.needComp();
        AEW.touch();
        var d = c.duplicate();
        return { id: d.id, name: d.name, from: c.name };
    } });

    // ---- frames to PNG (saveFrameToPng returns before the file is written in 17.5: wait for a stable file)
    function dataDir(sub) { var f = new Folder(Folder.myDocuments.fsName + "/AEWorkbench/cache/" + sub); if (!f.exists) f.create(); return f; }
    function pngSize(f) {
        var s, be = function (o) { return ((s.charCodeAt(o) << 24) >>> 0) + (s.charCodeAt(o + 1) << 16) + (s.charCodeAt(o + 2) << 8) + s.charCodeAt(o + 3); };
        try { f.encoding = "BINARY"; f.open("r"); s = f.read(24); f.close(); return [be(16), be(20)]; } catch (e) { try { f.close(); } catch (e2) {} return null; }
    }
    AEW.saveFrame = function (c, f, time) {
        if (f.exists) f.remove();
        c.saveFrameToPng(time, f);
        var waited = 0, last = -1;
        while (waited < 15000) { if (f.exists && f.length > 0 && f.length === last) break; last = f.exists ? f.length : -1; $.sleep(100); waited += 100; }
        // Still rendering after 15 s: report it instead of failing, the file lands when After Effects finishes.
        if (!f.exists || !(f.length > 0)) return null;
        return pngSize(f);
    };
    function pngPath(a, def) {
        if (!a.path) return def;
        var f = new File(a.path);
        if (!/\.png$/i.test(f.name)) AEW.fail("path must end in .png");
        if (!f.parent.exists) AEW.fail("Folder does not exist: " + f.parent.fsName);
        return f;
    }
    AEW.def("comp.saveFrame", { label: "Save frame as PNG", run: function (a) {
        var c = AEW.needComp(), fr = Math.round(c.time / c.frameDuration), safe = c.name.replace(/[\\\/:*?"<>|]/g, "_");
        var def = app.project.file ? new File(app.project.file.parent.fsName + "/" + app.project.file.name.replace(/\.aep$/i, "") + "_" + safe + "_f" + fr + ".png") : new File(dataDir("frames").fsName + "/" + safe + "_f" + fr + ".png");
        var f = pngPath(a, def), sz = AEW.saveFrame(c, f, c.time);
        return { path: f.fsName, frame: fr, time: c.time, width: sz ? sz[0] : null, height: sz ? sz[1] : null };
    } });
    // Full comp resolution: changing the comp's resolution factor to render smaller would add undo steps, so the panel scales the image.
    AEW.def("context.frame", { label: "Use my frame", run: function (a) {
        var c = AEW.needComp(), mw = a.maxWidth || 480;
        if (!num(mw) || mw < 16 || mw > 8000) AEW.fail("maxWidth must be 16..8000");
        var f = pngPath(a, new File(dataDir("preview").fsName + "/frame.png")), sz = AEW.saveFrame(c, f, c.time);
        return { path: f.fsName, time: c.time, width: sz ? sz[0] : null, height: sz ? sz[1] : null, compWidth: c.width, compHeight: c.height, displayWidth: Math.min(mw, c.width) };
    } });
})();
