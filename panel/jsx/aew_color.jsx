// v2 colour tools: apply a colour to fills/strokes/solids/text, read the selection's colours, gradient ramp from layer bounds.
(function () {
    var FILL = "ADBE Vector Graphic - Fill", STROKE = "ADBE Vector Graphic - Stroke";
    function vecPaints(L, mn) { // colour properties of every shape fill (or stroke) on a shape layer
        var out = [], col = mn === FILL ? "ADBE Vector Fill Color" : "ADBE Vector Stroke Color";
        (function walk(g) { var i, p; for (i = 1; i <= g.numProperties; i++) { p = g.property(i); if (p.matchName === mn) out.push(p.property(col)); else if (p.propertyType !== PropertyType.PROPERTY) walk(p); } })(L.property("ADBE Root Vectors Group"));
        return out;
    }
    function fillFx(L) { var par = L.property("ADBE Effect Parade"), i; for (i = 1; i <= par.numProperties; i++) if (par.property(i).matchName === "ADBE Fill") return par.property(i); return null; }
    function isSolid(L) { return !!(L.source && L.source.mainSource instanceof SolidSource) && !L.nullLayer && !L.adjustmentLayer; }
    function docP(L) { return L.property("ADBE Text Properties").property("ADBE Text Document"); }
    function setCol(p, c, t) { var v = [c[0], c[1], c[2], 1]; if (p.numKeys) p.setValueAtTime(t, v); else p.setValue(v); }

    // What target means for one layer: [{kind, props?}] or a reason string.
    function plan(L, target) {
        var isText = L instanceof TextLayer, isShape = L instanceof ShapeLayer, fx;
        if (L.locked) return "locked";
        if (L instanceof CameraLayer || L instanceof LightLayer || !L.hasVideo) return "no picture";
        if (target === "auto") target = isText ? "text" : (isShape ? (vecPaints(L, FILL).length ? "fill" : "stroke") : (isSolid(L) ? "solid" : ""));
        if (!target) return "footage/precomp: use target effect";
        if (target === "fill" || target === "stroke") {
            if (isText) {
                var d = docP(L);
                if (d.numKeys || d.expressionEnabled) return "source text is keyframed or has an expression";
                if (target === "stroke" && !d.value.applyStroke) return "text has no stroke";
                return [{ kind: "text" + target }];
            }
            if (!isShape) return "not a shape or text layer";
            var ps = vecPaints(L, target === "fill" ? FILL : STROKE), ok = [], i;
            for (i = 0; i < ps.length; i++) if (!ps[i].expressionEnabled) ok.push(ps[i]);
            return ok.length ? [{ kind: target, props: ok }] : "no " + target + " found";
        }
        if (target === "text") { if (!isText) return "not a text layer"; var dp = docP(L); return (dp.numKeys || dp.expressionEnabled) ? "source text is keyframed or has an expression" : [{ kind: "textfill" }]; }
        if (target === "solid" && !isSolid(L)) return "not a solid";
        if (target === "solid" || target === "effect") {
            fx = fillFx(L);
            if (fx && fx.property("ADBE Fill-0002").expressionEnabled) return "the Fill effect's colour has an expression";
            if (!fx && !L.property("ADBE Effect Parade").canAddProperty("ADBE Fill")) return "cannot take effects";
            return [{ kind: "effect", fx: fx }];
        }
        return "unknown target";
    }
    AEW.colorPlan = plan; // shared with color.randomize (aew_rigs.jsx)
    AEW.colorDo = function (L, what, c, time) {
        var w = what[0], k;
        if (w.kind === "textfill" || w.kind === "textstroke") {
            var dp = docP(L), d = dp.value;
            if (w.kind === "textfill") { d.applyFill = true; d.fillColor = c; } else d.strokeColor = c;
            dp.setValue(d); return w.kind === "textfill" ? "text fill" : "text stroke";
        }
        if (w.kind === "fill" || w.kind === "stroke") { for (k = 0; k < w.props.length; k++) setCol(w.props[k], c, time); return w.props.length + " shape " + w.kind + (w.props.length > 1 ? "s" : ""); }
        var fx = w.fx || L.property("ADBE Effect Parade").addProperty("ADBE Fill"); setCol(fx.property("ADBE Fill-0002"), c, time);
        return w.fx ? "Fill effect (existing)" : "Fill effect (added)";
    };
    AEW.def("color.apply", { label: "Apply colour", mutates: true, run: function (a) {
        var comp = AEW.needComp(), c = AEW.rgb(a.color), target = a.target || "auto", sl = AEW.sel(comp), jobs = [], skipped = [], i;
        if (!{ auto: 1, fill: 1, stroke: 1, solid: 1, text: 1, effect: 1 }[target]) AEW.fail("target must be auto, fill, stroke, solid, text or effect");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) { var p = plan(sl[i], target); if (typeof p === "string") AEW.skip(skipped, sl[i], p); else jobs.push({ L: sl[i], what: p }); }
        if (!jobs.length) AEW.fail("Nothing to colour: " + skipped[0].why);
        AEW.touch();
        var out = [];
        for (i = 0; i < jobs.length; i++) out.push({ layer: jobs[i].L.name, colored: AEW.colorDo(jobs[i].L, jobs[i].what, c, comp.time) });
        return { colored: out, color: c, target: target, skipped: skipped };
    } });

    function hex(c) { var s = "#", i, h; for (i = 0; i < 3; i++) { h = Math.round(Math.max(0, Math.min(1, c[i])) * 255).toString(16); s += h.length < 2 ? "0" + h : h; } return s; }
    AEW.def("color.read", { label: "Read colours", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), map = {}, list = [], i, k;
        if (!sl.length) AEW.fail("Select at least one layer");
        function add(c, src) { if (!c || c.length < 3) return; var h = hex(c); if (!map[h]) { map[h] = { color: [c[0], c[1], c[2]], hex: h, sources: [] }; list.push(map[h]); } map[h].sources.push(src); }
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], t = comp.time;
            if (L instanceof TextLayer) { var d = docP(L).valueAtTime(t, false); if (d.applyFill) add(d.fillColor, L.name + ": text fill"); if (d.applyStroke) add(d.strokeColor, L.name + ": text stroke"); }
            if (L instanceof ShapeLayer) { var f = vecPaints(L, FILL), s = vecPaints(L, STROKE); for (k = 0; k < f.length; k++) add(f[k].valueAtTime(t, false), L.name + ": fill"); for (k = 0; k < s.length; k++) add(s[k].valueAtTime(t, false), L.name + ": stroke"); }
            if (isSolid(L)) add(L.source.mainSource.color, L.name + ": solid");
            var par = L.property("ADBE Effect Parade");
            if (par) AEW.walkProps(par, function (p) { try { if (p.propertyValueType === PropertyValueType.COLOR) add(p.valueAtTime(t, false), L.name + ": " + p.propertyGroup(1).name + " > " + p.name); } catch (e) {} });
        }
        return { colors: list };
    } });

    AEW.def("gradient.apply", { label: "Gradient", mutates: true, run: function (a) {
        var comp = AEW.needComp(), ty = a.type || "linear", cols = a.colors, ang = a.angle === undefined ? 180 : a.angle, sl = AEW.sel(comp), todo = [], skipped = [], i;
        if (ty !== "linear" && ty !== "radial") AEW.fail("type must be linear or radial");
        if (!(cols instanceof Array) || cols.length < 2) AEW.fail("colors must hold two or more [r,g,b]");
        for (i = 0; i < cols.length; i++) AEW.rgb(cols[i], "colors[" + i + "]");
        if (typeof ang !== "number" || isNaN(ang)) AEW.fail("angle must be a number of degrees");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], w = L.locked ? "locked" : ((L instanceof CameraLayer || L instanceof LightLayer || !L.hasVideo) ? "no picture" : "");
            if (!w) { var r = L.sourceRectAtTime(comp.time, false); if (!(r.width > 0 && r.height > 0)) w = "empty bounds"; }
            if (w) AEW.skip(skipped, L, w); else todo.push(L);
        }
        if (!todo.length) AEW.fail("Nothing to fill: " + skipped[0].why);
        var c0 = cols[0], c1 = cols[cols.length - 1], th = ang * Math.PI / 180, out = [];
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var M = todo[i], rc = M.sourceRectAtTime(comp.time, false), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2, s, e;
            if (ty === "linear") { // CSS convention: 0deg points up, 90deg right; the line spans the box like linear-gradient()
                var dx = Math.sin(th), dy = -Math.cos(th), half = (Math.abs(rc.width * dx) + Math.abs(rc.height * dy)) / 2;
                s = [cx - dx * half, cy - dy * half]; e = [cx + dx * half, cy + dy * half];
            } else { s = [cx, cy]; e = [rc.left + rc.width, rc.top + rc.height]; } // radius to the farthest corner
            var par = M.property("ADBE Effect Parade"), fx = null, k;
            for (k = 1; k <= par.numProperties; k++) if (par.property(k).matchName === "ADBE Ramp" && par.property(k).name === "AEW Gradient") fx = par.property(k);
            var reused = !!fx;
            if (!fx) { fx = par.addProperty("ADBE Ramp"); fx.name = "AEW Gradient"; }
            var sp = fx.property("ADBE Ramp-0001"), ep = fx.property("ADBE Ramp-0003");
            sp.expression = ""; ep.expression = "";
            sp.setValue(s); ep.setValue(e);
            if (a.lock) { // points follow the layer's bounds every frame
                var head = "var r = thisLayer.sourceRectAtTime(time, false); var cx = r.left + r.width / 2, cy = r.top + r.height / 2;\n";
                if (ty === "linear") {
                    head += "var a = " + ang + " * Math.PI / 180, dx = Math.sin(a), dy = -Math.cos(a), h = (Math.abs(r.width * dx) + Math.abs(r.height * dy)) / 2;\n";
                    sp.expression = head + "[cx - dx * h, cy - dy * h]"; ep.expression = head + "[cx + dx * h, cy + dy * h]";
                } else { sp.expression = head + "[cx, cy]"; ep.expression = head + "[r.left + r.width, r.top + r.height]"; }
            }
            fx.property("ADBE Ramp-0002").setValue([c0[0], c0[1], c0[2], 1]); fx.property("ADBE Ramp-0004").setValue([c1[0], c1[1], c1[2], 1]);
            fx.property("ADBE Ramp-0005").setValue(ty === "linear" ? 1 : 2);
            out.push({ layer: M.name, start: s, end: e, reused: reused, locked: !!a.lock });
        }
        return { applied: out, type: ty, angle: ang, note: cols.length > 2 ? "Gradient Ramp has two colours: the first and last were used" : "", skipped: skipped };
    } });
})();
