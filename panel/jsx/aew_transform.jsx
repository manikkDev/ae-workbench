// v2 transform tools: align (frame, safe areas, selection), distribute, fit to comp, flip, reset, centre, scale nudge.
// Bounds are the layer's visible source rect at the playhead, scaled; rotated, parented, 3D and animated-position layers are skipped.
(function () {
    function tgOf(L) { return L.property("ADBE Transform Group"); }
    // "" when the layer can be moved by its 2D bounds, else the reason (same rules as the v1 align.to).
    AEW.boundsWhy = function (L) {
        var tg = tgOf(L), pos;
        if (L.locked) return "locked";
        if (L instanceof CameraLayer || L instanceof LightLayer) return "3D";
        if (!L.hasVideo) return "no picture (audio only)";
        if (L.parent) return "parented";
        if (L.threeDLayer) return "3D";
        pos = tg.property("ADBE Position");
        if (pos.numKeys || pos.expressionEnabled || pos.dimensionsSeparated) return "position is animated or separated";
        if (Math.abs(tg.property("ADBE Rotate Z").value % 360) > 0.001) return "rotated";
        return "";
    };
    // Visible bounds in comp pixels: {l, t, w, h} (no rotation: callers skip rotated layers).
    AEW.bounds = function (L, time) {
        var tg = tgOf(L), r = L.sourceRectAtTime(time, false), ap = tg.property("ADBE Anchor Point").value, sc = tg.property("ADBE Scale").value, pos = tg.property("ADBE Position").value;
        var left = pos[0] + (r.left - ap[0]) * sc[0] / 100, top = pos[1] + (r.top - ap[1]) * sc[1] / 100, w = r.width * sc[0] / 100, h = r.height * sc[1] / 100;
        if (w < 0) { left += w; w = -w; } if (h < 0) { top += h; h = -h; }
        return { l: left, t: top, w: w, h: h };
    };
    function nudge(L, dx, dy) { var p = tgOf(L).property("ADBE Position"), v = p.value; p.setValue([v[0] + dx, v[1] + dy, v.length > 2 ? v[2] : 0]); }
    function usable(sl, extra) { // -> {ok:[{L,b}], skipped}
        var ok = [], skipped = [], i, why;
        for (i = 0; i < sl.length; i++) {
            why = AEW.boundsWhy(sl[i]) || (extra ? extra(sl[i]) : "");
            if (why) AEW.skip(skipped, sl[i], why); else ok.push({ L: sl[i] });
        }
        return { ok: ok, skipped: skipped };
    }
    function alignRun(a, label) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), to = a.to || "frame", done = [], i;
        if (to !== "frame" && to !== "selection") AEW.fail("to must be frame or selection");
        if (a.x !== undefined && a.x !== "left" && a.x !== "center" && a.x !== "right") AEW.fail("x must be left, center or right");
        if (a.y !== undefined && a.y !== "top" && a.y !== "center" && a.y !== "bottom") AEW.fail("y must be top, center or bottom");
        if (!sl.length) AEW.fail("Select at least one layer");
        var u = usable(sl), box;
        for (i = 0; i < u.ok.length; i++) u.ok[i].b = AEW.bounds(u.ok[i].L, comp.time);
        if (to === "selection") {
            if (u.ok.length < 2) AEW.fail("Aligning to the selection needs two or more movable layers" + (u.skipped.length ? " (" + u.skipped.length + " skipped: " + u.skipped[0].why + ")" : ""));
            box = { l: 1e12, r: -1e12, t: 1e12, b: -1e12 };
            for (i = 0; i < u.ok.length; i++) { var b = u.ok[i].b; box.l = Math.min(box.l, b.l); box.r = Math.max(box.r, b.l + b.w); box.t = Math.min(box.t, b.t); box.b = Math.max(box.b, b.t + b.h); }
        } else {
            var m = a.safe === "title" ? 0.1 : (a.safe === "action" ? 0.05 : 0);
            box = { l: comp.width * m, r: comp.width * (1 - m), t: comp.height * m, b: comp.height * (1 - m) };
        }
        for (i = 0; i < u.ok.length; i++) {
            var L = u.ok[i].L, bb = u.ok[i].b, dx = 0, dy = 0;
            if (a.x === "left") dx = box.l - bb.l; else if (a.x === "center") dx = (box.l + box.r) / 2 - (bb.l + bb.w / 2); else if (a.x === "right") dx = box.r - (bb.l + bb.w);
            if (a.y === "top") dy = box.t - bb.t; else if (a.y === "center") dy = (box.t + box.b) / 2 - (bb.t + bb.h / 2); else if (a.y === "bottom") dy = box.b - (bb.t + bb.h);
            AEW.touch(); nudge(L, dx, dy); done.push(L.name);
        }
        return { aligned: done, skipped: u.skipped, area: to === "selection" ? "selection" : (a.safe || "frame") };
    }
    // Redefines the v1 command (aew_extras.jsx) with the same frame/safe behaviour plus to:"selection".
    AEW.def("align.to", { label: "Align to frame, safe area or selection", mutates: true, run: function (a) { return alignRun(a); } });

    AEW.def("transform.center", { label: "Centre in comp", mutates: true, run: function (a) {
        var ax = a.axis || "both";
        if (ax !== "both" && ax !== "x" && ax !== "y") AEW.fail("axis must be both, x or y");
        var r = alignRun({ x: ax === "y" ? undefined : "center", y: ax === "x" ? undefined : "center" });
        return { centered: r.aligned, axis: ax, skipped: r.skipped };
    } });

    AEW.def("distribute", { label: "Distribute", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), ax = a.axis || "x", by = a.by || "centers", i;
        if (ax !== "x" && ax !== "y") AEW.fail("axis must be x or y");
        if (by !== "centers" && by !== "gaps") AEW.fail("by must be centers or gaps");
        var u = usable(sl), it = u.ok;
        if (it.length < 3) AEW.fail("Distribute needs three or more movable layers" + (u.skipped.length ? " (" + u.skipped.length + " skipped: " + u.skipped[0].why + ")" : ""));
        for (i = 0; i < it.length; i++) { var b = AEW.bounds(it[i].L, comp.time); it[i].lo = ax === "x" ? b.l : b.t; it[i].size = ax === "x" ? b.w : b.h; it[i].c = it[i].lo + it[i].size / 2; }
        it.sort(function (p, q) { return p.c - q.c; });
        var n = it.length, moved = [];
        if (by === "centers") { for (i = 0; i < n; i++) it[i].target = it[0].c + i * (it[n - 1].c - it[0].c) / (n - 1) - it[i].size / 2; }
        else {
            var sum = 0, cur = it[0].lo; for (i = 0; i < n; i++) sum += it[i].size;
            var gap = (it[n - 1].lo + it[n - 1].size - it[0].lo - sum) / (n - 1);
            for (i = 0; i < n; i++) { it[i].target = cur; cur += it[i].size + gap; }
        }
        AEW.touch();
        for (i = 0; i < n; i++) { var d = it[i].target - it[i].lo; nudge(it[i].L, ax === "x" ? d : 0, ax === "y" ? d : 0); moved.push(it[i].L.name); }
        return { distributed: moved, axis: ax, by: by, skipped: u.skipped };
    } });

    AEW.def("fit.toComp", { label: "Fit to comp", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), mode = a.mode || "fit", done = [], i;
        if (!{ width: 1, height: 1, fill: 1, fit: 1, stretch: 1 }[mode]) AEW.fail("mode must be width, height, fill, fit or stretch");
        if (!sl.length) AEW.fail("Select at least one layer");
        var u = usable(sl, function (L) {
            var s = tgOf(L).property("ADBE Scale"), r = L.sourceRectAtTime(comp.time, false);
            if (s.numKeys || s.expressionEnabled) return "scale is animated or driven by an expression";
            if (!(r.width > 0) || !(r.height > 0)) return "empty bounds";
            return "";
        });
        if (!u.ok.length) AEW.fail("None of the selected layers can be fitted: " + u.skipped[0].why);
        for (i = 0; i < u.ok.length; i++) {
            var L = u.ok[i].L, tg = tgOf(L), r = L.sourceRectAtTime(comp.time, false), sc = tg.property("ADBE Scale").value, ap = tg.property("ADBE Anchor Point").value;
            var sx = 100 * comp.width / r.width, sy = 100 * comp.height / r.height, nx, ny;
            if (mode === "width") nx = ny = sx; else if (mode === "height") nx = ny = sy; else if (mode === "fill") nx = ny = Math.max(sx, sy); else if (mode === "fit") nx = ny = Math.min(sx, sy); else { nx = sx; ny = sy; }
            if (sc[0] < 0) nx = -nx; if (sc[1] < 0) ny = -ny; // keep flips
            var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            AEW.touch();
            tg.property("ADBE Scale").setValue([nx, ny, sc.length > 2 ? sc[2] : 100]);
            tg.property("ADBE Position").setValue([comp.width / 2 - (cx - ap[0]) * nx / 100, comp.height / 2 - (cy - ap[1]) * ny / 100, 0]);
            done.push({ layer: L.name, scale: [nx, ny] });
        }
        return { fitted: done, mode: mode, skipped: u.skipped };
    } });

    function scaleWhy(L) {
        var s;
        if (L.locked) return "locked";
        if (L instanceof CameraLayer || L instanceof LightLayer) return "camera/light";
        if (!L.hasVideo) return "no picture (audio only)";
        s = tgOf(L).property("ADBE Scale");
        if (s.expressionEnabled) return "scale is driven by an expression";
        return "";
    }
    AEW.def("flip", { label: "Flip", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), ax = a.axis === "v" ? 1 : 0, todo = [], skipped = [], done = [], i;
        if (a.axis !== "h" && a.axis !== "v") AEW.fail("axis must be h or v");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) { var w = scaleWhy(sl[i]) || (tgOf(sl[i]).property("ADBE Scale").numKeys ? "scale is animated" : ""); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("None of the selected layers can be flipped: " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) { var p = tgOf(todo[i]).property("ADBE Scale"), v = p.value; v[ax] = -v[ax]; p.setValue(v); done.push({ layer: todo[i].name, scale: [v[0], v[1]] }); }
        return { flipped: done, axis: a.axis, skipped: skipped };
    } });

    AEW.def("transform.nudgeScale", { label: "Nudge scale", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), pc = a.percent, todo = [], skipped = [], done = [], i;
        if (typeof pc !== "number" || pc === 0 || pc <= -100 || pc > 1000) AEW.fail("percent must be a non-zero number above -100 (e.g. 10 or -10)");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) { var w = scaleWhy(sl[i]); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("None of the selected layers can be scaled: " + skipped[0].why);
        var f = 1 + pc / 100;
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var p = tgOf(todo[i]).property("ADBE Scale"), v = p.valueAtTime(comp.time, false), z = todo[i].threeDLayer ? v[2] * f : v[2], nv = [v[0] * f, v[1] * f, z];
            if (p.numKeys) p.setValueAtTime(comp.time, nv); else p.setValue(nv); // keyed: a key at the playhead, as AE does
            done.push({ layer: todo[i].name, scale: [nv[0], nv[1]], keyed: p.numKeys > 0 });
        }
        return { scaled: done, factor: f, skipped: skipped };
    } });

    var RESET = { position: "ADBE Position", scale: "ADBE Scale", rotation: "ADBE Rotate Z", opacity: "ADBE Opacity", anchor: "ADBE Anchor Point" };
    AEW.def("transform.reset", { label: "Reset transform", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), props = a.props || ["position", "scale", "rotation", "opacity", "anchor"], rk = !!a.removeKeys, plan = [], skipped = [], out = [], i, k;
        if (!(props instanceof Array) || !props.length) AEW.fail("props must be a list of position, scale, rotation, opacity, anchor");
        for (k = 0; k < props.length; k++) if (!RESET[props[k]]) AEW.fail("Unknown property '" + props[k] + "'");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], tg = tgOf(L), jobs = [];
            if (L.locked) { AEW.skip(skipped, L, "locked"); continue; }
            if (L instanceof CameraLayer || L instanceof LightLayer) { AEW.skip(skipped, L, "camera/light"); continue; }
            if (!L.hasVideo) { AEW.skip(skipped, L, "no picture (audio only)"); continue; }
            for (k = 0; k < props.length; k++) {
                var nm = props[k], targets = [], val;
                if (nm === "position") {
                    val = [comp.width / 2, comp.height / 2, 0];
                    if (tg.property("ADBE Position").dimensionsSeparated) { targets.push([tg.property("ADBE Position_0"), val[0]]); targets.push([tg.property("ADBE Position_1"), val[1]]); if (L.threeDLayer) targets.push([tg.property("ADBE Position_2"), 0]); }
                    else targets.push([tg.property("ADBE Position"), val]);
                } else if (nm === "anchor") targets.push([tg.property("ADBE Anchor Point"), L.source ? [L.source.width / 2, L.source.height / 2, 0] : [0, 0, 0]]);
                else if (nm === "scale") targets.push([tg.property("ADBE Scale"), [100, 100, 100]]);
                else if (nm === "opacity") targets.push([tg.property("ADBE Opacity"), 100]);
                else { targets.push([tg.property("ADBE Rotate Z"), 0]); if (L.threeDLayer) { targets.push([tg.property("ADBE Rotate X"), 0]); targets.push([tg.property("ADBE Rotate Y"), 0]); targets.push([tg.property("ADBE Orientation"), [0, 0, 0]]); } }
                var why = "";
                for (var t = 0; t < targets.length; t++) { if (targets[t][0].expressionEnabled) why = "driven by an expression"; else if (targets[t][0].numKeys && !rk) why = "animated (pass removeKeys:true)"; }
                if (why) skipped.push({ layer: L.name, index: L.index, why: nm + ": " + why }); else jobs.push({ name: nm, targets: targets });
            }
            if (jobs.length) plan.push({ L: L, jobs: jobs });
        }
        if (!plan.length) AEW.fail("Nothing to reset" + (skipped.length ? ": " + skipped[0].why : ""));
        AEW.touch();
        for (i = 0; i < plan.length; i++) {
            var names = [];
            for (k = 0; k < plan[i].jobs.length; k++) {
                var jb = plan[i].jobs[k];
                for (var q = 0; q < jb.targets.length; q++) { var p = jb.targets[q][0]; while (p.numKeys) p.removeKey(p.numKeys); p.setValue(jb.targets[q][1]); }
                names.push(jb.name);
            }
            out.push({ layer: plan[i].L.name, props: names });
        }
        return { reset: out, removeKeys: rk, skipped: skipped };
    } });

    // ---- section 9: Transform inspector and direct set
    var TP = { position: "ADBE Position", scale: "ADBE Scale", rotation: "ADBE Rotate Z", opacity: "ADBE Opacity", anchor: "ADBE Anchor Point" };
    AEW.def("inspect.transform", { label: "Inspect transform", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), t = comp.time;
        if (!sl.length) return { layer: null, count: 0 };
        var L = sl[0], tg = tgOf(L), o = { layer: L.name, index: L.index, count: sl.length, is3D: !!L.threeDLayer, hasKeys: {}, size: null }, k;
        for (k in TP) if (TP.hasOwnProperty(k)) {
            var p = tg.property(TP[k]), v = null, keyed = false;
            try { if (p) { v = p.valueAtTime(t, false); keyed = k === "position" && p.dimensionsSeparated ? (tg.property("ADBE Position_0").numKeys + tg.property("ADBE Position_1").numKeys) > 0 : p.numKeys > 0; } } catch (e) { v = null; }
            if (v !== null && k === "scale") v = [v[0], v[1]].concat(L.threeDLayer ? [v[2]] : []);
            if (v !== null && (k === "position" || k === "anchor") && !L.threeDLayer) v = [v[0], v[1]];
            o[k] = v; o.hasKeys[k] = keyed;
        }
        if (!(L instanceof CameraLayer || L instanceof LightLayer) && L.hasVideo) { var r = L.sourceRectAtTime(t, false); o.size = [r.width, r.height]; }
        return o;
    } });
    function vecOk(v, n) { var i; if (!(v instanceof Array) || v.length < n) return false; for (i = 0; i < v.length; i++) if (typeof v[i] !== "number" || isNaN(v[i])) return false; return true; }
    AEW.def("transform.set", { label: "Set transform", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), rel = !!a.relative, plan = [], skipped = [], out = [], i, k;
        if (a.position !== undefined && !vecOk(a.position, 2)) AEW.fail("position must be [x, y] or [x, y, z]");
        if (a.scale !== undefined && !vecOk(a.scale, 2)) AEW.fail("scale must be [x, y]");
        if (a.anchor !== undefined && !vecOk(a.anchor, 2)) AEW.fail("anchor must be [x, y]");
        if (a.rotation !== undefined && (typeof a.rotation !== "number" || isNaN(a.rotation))) AEW.fail("rotation must be degrees");
        if (a.opacity !== undefined && (typeof a.opacity !== "number" || (!rel && (a.opacity < 0 || a.opacity > 100)))) AEW.fail("opacity must be 0..100");
        var given = []; for (k in TP) if (TP.hasOwnProperty(k) && a[k] !== undefined) given.push(k);
        if (!given.length) AEW.fail("Give position, scale, rotation, opacity or anchor");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], tg = tgOf(L), jobs = [];
            if (L.locked) { AEW.skip(skipped, L, "locked"); continue; }
            if (!(L instanceof CameraLayer || L instanceof LightLayer) && !L.hasVideo) { AEW.skip(skipped, L, "no picture (audio only)"); continue; }
            for (k = 0; k < given.length; k++) {
                var nm = given[k], p = tg.property(TP[nm]);
                if (!p) { skipped.push({ layer: L.name, index: L.index, why: nm + ": not on this layer" }); continue; }
                if (nm === "position" && p.dimensionsSeparated) {
                    var sx = tg.property("ADBE Position_0"), sy = tg.property("ADBE Position_1");
                    if (sx.expressionEnabled || sy.expressionEnabled) { skipped.push({ layer: L.name, index: L.index, why: "position: driven by an expression" }); continue; }
                    jobs.push({ nm: nm, sep: [sx, sy, L.threeDLayer ? tg.property("ADBE Position_2") : null] }); continue;
                }
                if (p.expressionEnabled) { skipped.push({ layer: L.name, index: L.index, why: nm + ": driven by an expression" }); continue; }
                jobs.push({ nm: nm, p: p });
            }
            if (jobs.length) plan.push({ L: L, jobs: jobs });
        }
        if (!plan.length) AEW.fail("Nothing to set" + (skipped.length ? ": " + skipped[0].why : ""));
        function put(p, v) { if (p.numKeys) p.setValueAtTime(comp.time, v); else p.setValue(v); }
        AEW.touch();
        for (i = 0; i < plan.length; i++) {
            var names = [];
            for (k = 0; k < plan[i].jobs.length; k++) {
                var J = plan[i].jobs[k], want = a[J.nm];
                if (J.sep) { for (var d = 0; d < 3; d++) if (J.sep[d] && want.length > d) put(J.sep[d], rel ? J.sep[d].valueAtTime(comp.time, false) + want[d] : want[d]); }
                else {
                    var cur = J.p.valueAtTime(comp.time, false), nv;
                    if (typeof cur === "number") nv = rel ? cur + want : want;
                    else { nv = cur.slice(0); for (var q = 0; q < want.length && q < nv.length; q++) nv[q] = rel ? cur[q] + want[q] : want[q]; }
                    if (J.nm === "opacity") nv = Math.max(0, Math.min(100, nv));
                    put(J.p, nv);
                }
                names.push(J.nm);
            }
            out.push({ layer: plan[i].L.name, props: names });
        }
        return { set: out, relative: rel, skipped: skipped };
    } });
})();
