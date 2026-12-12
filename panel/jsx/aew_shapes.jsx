// v2 shape tools: add operators/paint to shape layers, shapes from text (AE menu command), shapes from masks (scripted copy).
(function () {
    function num(x) { return typeof x === "number" && !isNaN(x); }
    function rgba(c) { return [c[0], c[1], c[2], 1]; }
    // op -> [matchName, display, setter(group, params)]
    var OPS = {
        trimPaths: ["ADBE Vector Filter - Trim", "Trim Paths", function (g, p) { if (num(p.start)) g.property("ADBE Vector Trim Start").setValue(p.start); if (num(p.end)) g.property("ADBE Vector Trim End").setValue(p.end); if (num(p.offset)) g.property("ADBE Vector Trim Offset").setValue(p.offset); }],
        repeater: ["ADBE Vector Filter - Repeater", "Repeater", function (g, p) {
            g.property("ADBE Vector Repeater Copies").setValue(num(p.copies) ? p.copies : 3);
            if (num(p.offset)) g.property("ADBE Vector Repeater Offset").setValue(p.offset);
            var xf = g.property("ADBE Vector Repeater Transform");
            if (p.position) xf.property("ADBE Vector Repeater Position").setValue([p.position[0], p.position[1]]);
            if (num(p.rotation)) xf.property("ADBE Vector Repeater Rotation").setValue(p.rotation);
            if (num(p.scale)) xf.property("ADBE Vector Repeater Scale").setValue([p.scale, p.scale]);
        }],
        roundCorners: ["ADBE Vector Filter - RC", "Round Corners", function (g, p) { g.property("ADBE Vector RoundCorner Radius").setValue(num(p.radius) ? p.radius : 10); }],
        wiggle: ["ADBE Vector Filter - Roughen", "Wiggle Paths", function (g, p) { if (num(p.size)) g.property("ADBE Vector Roughen Size").setValue(p.size); if (num(p.detail)) g.property("ADBE Vector Roughen Detail").setValue(p.detail); if (num(p.wigglesPerSecond)) g.property("ADBE Vector Temporal Freq").setValue(p.wigglesPerSecond); }],
        offset: ["ADBE Vector Filter - Offset", "Offset Paths", function (g, p) { g.property("ADBE Vector Offset Amount").setValue(num(p.amount) ? p.amount : 10); }],
        stroke: ["ADBE Vector Graphic - Stroke", "Stroke", function (g, p) { g.property("ADBE Vector Stroke Color").setValue(rgba(p.color || [1, 1, 1])); g.property("ADBE Vector Stroke Width").setValue(num(p.width) ? p.width : 4); }],
        fill: ["ADBE Vector Graphic - Fill", "Fill", function (g, p) { g.property("ADBE Vector Fill Color").setValue(rgba(p.color || [1, 1, 1])); }]
    };
    AEW.def("shape.add", { label: "Add to shape layer", mutates: true, run: function (a) {
        var comp = AEW.needComp(), op = OPS[a.op], p = a.params || {}, sl = AEW.sel(comp), todo = [], skipped = [], out = [], i;
        if (!op) AEW.fail("op must be trimPaths, repeater, roundCorners, wiggle, offset, stroke or fill");
        if (p.color) AEW.rgb(p.color);
        if (p.position && !(p.position instanceof Array && p.position.length >= 2 && num(p.position[0]) && num(p.position[1]))) AEW.fail("params.position must be [x, y]");
        if (p.copies !== undefined && (!num(p.copies) || p.copies < 0 || p.copies > 1000)) AEW.fail("params.copies must be 0..1000");
        if (!sl.length) AEW.fail("Select one or more shape layers");
        for (i = 0; i < sl.length; i++) { var w = !(sl[i] instanceof ShapeLayer) ? "not a shape layer" : (sl[i].locked ? "locked" : ""); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("None of the selected layers is an unlocked shape layer");
        AEW.touch();
        for (i = 0; i < todo.length; i++) { var g = todo[i].property("ADBE Root Vectors Group").addProperty(op[0]); op[2](g, p); out.push({ layer: todo[i].name, op: a.op, name: g.name }); }
        return { added: out, skipped: skipped, note: "Added at the end of the layer's root contents, so it acts on every group above it." };
    } });

    // AE's own "Create Shapes from Text" (menu, no dialog). It acts on the selected text layers of the active timeline.
    AEW.def("shape.fromText", { label: "Shapes from text", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], i;
        for (i = 0; i < sl.length; i++) { var w = !(sl[i] instanceof TextLayer) ? "not a text layer" : (sl[i].locked ? "locked" : ""); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("Select one or more unlocked text layers");
        var id = app.findMenuCommandId("Create Shapes from Text");
        if (!id) AEW.fail("This After Effects version has no 'Create Shapes from Text' command");
        if (!(app.project.activeItem instanceof CompItem) || app.project.activeItem.id !== comp.id) AEW.fail("Click the comp's timeline once, then run this again", "AE's command acts on the active timeline");
        var n0 = comp.numLayers;
        for (i = 0; i < sl.length; i++) sl[i].selected = false;
        for (i = 0; i < todo.length; i++) todo[i].selected = true;
        AEW.touch();
        app.executeCommand(id);
        var made = [];
        for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).selected && comp.layer(i) instanceof ShapeLayer) made.push(comp.layer(i).name);
        if (comp.numLayers - n0 < todo.length) throw new Error("After Effects did not create the shape layers; nothing was kept");
        return { created: made, from: todo.length, skipped: skipped, note: "AE hides the original text layers." };
    } });

    // No menu command exists for masks in 17.5: the mask paths are copied into a new shape layer with the same transform.
    AEW.def("shape.fromMask", { label: "Shapes from masks", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], out = [], i, k;
        if (!sl.length) AEW.fail("Select layers that have masks");
        for (i = 0; i < sl.length; i++) {
            var L = sl[i], mp = L.property("ADBE Mask Parade"), tg = L.property("ADBE Transform Group"), w = "";
            if (L.locked) w = "locked"; else if (!mp || !mp.numProperties) w = "no masks";
            else if (L.parent || L.threeDLayer) w = "parented or 3D";
            else { var nm = ["ADBE Anchor Point", "ADBE Position", "ADBE Scale", "ADBE Rotate Z"]; for (k = 0; k < nm.length; k++) { var tp = tg.property(nm[k]); if (tp.numKeys || tp.expressionEnabled || (nm[k] === "ADBE Position" && tp.dimensionsSeparated)) w = "transform is animated or separated"; } }
            if (w) AEW.skip(skipped, L, w); else todo.push(L);
        }
        if (!todo.length) AEW.fail("Nothing to convert: " + skipped[0].why);
        AEW.touch();
        var made = [];
        for (i = 0; i < todo.length; i++) {
            var S = todo[i], masks = S.property("ADBE Mask Parade"), st = S.property("ADBE Transform Group"), N = comp.layers.addShape(), nt = N.property("ADBE Transform Group"), root = N.property("ADBE Root Vectors Group"), keyed = 0;
            N.name = S.name + " shapes";
            for (k = 1; k <= masks.numProperties; k++) {
                var m = masks.property(k), path = m.property("ADBE Mask Shape"), g = root.addProperty("ADBE Vector Group");
                g.name = m.name;
                if (path.numKeys) keyed++;
                g.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Group").property("ADBE Vector Shape").setValue(path.valueAtTime(comp.time, false));
                g.property("ADBE Vectors Group").addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(rgba(m.color));
            }
            nt.property("ADBE Anchor Point").setValue(st.property("ADBE Anchor Point").value);
            nt.property("ADBE Position").setValue(st.property("ADBE Position").value);
            nt.property("ADBE Scale").setValue(st.property("ADBE Scale").value);
            nt.property("ADBE Rotate Z").setValue(st.property("ADBE Rotate Z").value);
            N.startTime = S.startTime; N.inPoint = Math.min(S.inPoint, S.outPoint); N.outPoint = Math.max(S.inPoint, S.outPoint);
            N.moveBefore(S); made.push(N);
            out.push({ layer: S.name, shapeLayer: N.name, paths: masks.numProperties, animatedPathsCopiedAtPlayhead: keyed });
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < made.length; i++) made[i].selected = true;
        return { created: out, skipped: skipped, note: "Mask feather, expansion, mode and inversion are not carried; animated mask paths are copied as they are at the playhead." };
    } });

    // ---- section 9: shape inspector / setter
    function findAll(L, mn) { var out = []; (function walk(g) { var i, p; for (i = 1; i <= g.numProperties; i++) { p = g.property(i); if (p.matchName === mn) out.push(p); else if (p.propertyType !== PropertyType.PROPERTY) walk(p); } })(L.property("ADBE Root Vectors Group")); return out; }
    var CAP = { butt: 1, round: 2, projecting: 3 }, JOIN = { miter: 1, round: 2, bevel: 3 }, CAPN = ["", "butt", "round", "projecting"], JOINN = ["", "miter", "round", "bevel"];
    function dashesOf(st) { var g = st.property("ADBE Vector Stroke Dashes"), d = null, gp = null; if (!g) return null; d = g.property("ADBE Vector Stroke Dash 1"); gp = g.property("ADBE Vector Stroke Gap 1"); return d ? [d.value, gp ? gp.value : d.value] : null; }
    AEW.def("shape.inspect", { label: "Inspect shape", run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), out = [], i, t = comp.time;
        for (i = 0; i < sl.length; i++) {
            if (!(sl[i] instanceof ShapeLayer)) continue;
            var L = sl[i], st = findAll(L, "ADBE Vector Graphic - Stroke"), fl = findAll(L, "ADBE Vector Graphic - Fill"), tr = findAll(L, "ADBE Vector Filter - Trim"), o = { layer: L.name, index: L.index, strokes: st.length, fills: fl.length, trims: tr.length, stroke: null, fill: null, trim: null };
            if (st.length) { var s = st[0]; o.stroke = { enabled: s.enabled, color: s.property("ADBE Vector Stroke Color").valueAtTime(t, false).slice(0, 3), width: s.property("ADBE Vector Stroke Width").valueAtTime(t, false), opacity: s.property("ADBE Vector Stroke Opacity").valueAtTime(t, false), cap: CAPN[s.property("ADBE Vector Stroke Line Cap").value], join: JOINN[s.property("ADBE Vector Stroke Line Join").value], dashes: dashesOf(s) }; }
            if (fl.length) { var f = fl[0]; o.fill = { enabled: f.enabled, color: f.property("ADBE Vector Fill Color").valueAtTime(t, false).slice(0, 3), opacity: f.property("ADBE Vector Fill Opacity").valueAtTime(t, false) }; }
            if (tr.length) { var r = tr[0]; o.trim = { start: r.property("ADBE Vector Trim Start").valueAtTime(t, false), end: r.property("ADBE Vector Trim End").valueAtTime(t, false), offset: r.property("ADBE Vector Trim Offset").valueAtTime(t, false) }; }
            out.push(o);
        }
        return { layers: out, count: out.length };
    } });
    AEW.def("shape.set", { label: "Set shape stroke/fill/trim", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], out = [], i, k, t = comp.time;
        function n(x, lo, hi, nm) { if (x !== undefined && (typeof x !== "number" || isNaN(x) || x < lo || x > hi)) AEW.fail(nm + " must be " + lo + ".." + hi); }
        n(a.strokeWidth, 0, 10000, "strokeWidth"); n(a.opacity, 0, 100, "opacity"); n(a.trimStart, 0, 100, "trimStart"); n(a.trimEnd, 0, 100, "trimEnd"); n(a.trimOffset, -1e6, 1e6, "trimOffset");
        if (a.strokeColor) AEW.rgb(a.strokeColor, "strokeColor"); if (a.fillColor) AEW.rgb(a.fillColor, "fillColor");
        if (a.cap !== undefined && !CAP[a.cap]) AEW.fail("cap must be butt, round or projecting");
        if (a.join !== undefined && !JOIN[a.join]) AEW.fail("join must be miter, round or bevel");
        if (a.dashes !== undefined && a.dashes !== null && !(a.dashes instanceof Array && a.dashes.length === 2 && a.dashes[0] >= 0 && a.dashes[1] >= 0)) AEW.fail("dashes must be [dash, gap] or null");
        var wantS = a.stroke === true || a.strokeWidth !== undefined || a.strokeColor || a.cap || a.join || a.dashes, wantF = a.fill === true || a.fillColor, wantT = a.trimStart !== undefined || a.trimEnd !== undefined || a.trimOffset !== undefined;
        if (!wantS && !wantF && !wantT && a.stroke === undefined && a.fill === undefined && a.opacity === undefined) AEW.fail("Nothing to set");
        if (!sl.length) AEW.fail("Select one or more shape layers");
        for (i = 0; i < sl.length; i++) { var w = !(sl[i] instanceof ShapeLayer) ? "not a shape layer" : (sl[i].locked ? "locked" : ""); if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]); }
        if (!todo.length) AEW.fail("None of the selected layers is an unlocked shape layer");
        function put(p, v) { if (p.numKeys) p.setValueAtTime(t, v); else p.setValue(v); }
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var L = todo[i], root = L.property("ADBE Root Vectors Group"), did = [], st = findAll(L, "ADBE Vector Graphic - Stroke"), fl = findAll(L, "ADBE Vector Graphic - Fill"), tr = findAll(L, "ADBE Vector Filter - Trim");
            if (!st.length && wantS && a.stroke !== false) { root.addProperty("ADBE Vector Graphic - Stroke"); did.push("stroke added"); }
            if (!fl.length && wantF && a.fill !== false) { root.addProperty("ADBE Vector Graphic - Fill"); did.push("fill added"); }
            if (!tr.length && wantT) { root.addProperty("ADBE Vector Filter - Trim"); did.push("trim added"); }
            if (did.length) { st = findAll(L, "ADBE Vector Graphic - Stroke"); fl = findAll(L, "ADBE Vector Graphic - Fill"); tr = findAll(L, "ADBE Vector Filter - Trim"); } // adding to a group invalidates references into it
            for (k = 0; k < st.length; k++) {
                var s = st[k];
                if (a.stroke !== undefined) s.enabled = !!a.stroke;
                if (a.strokeWidth !== undefined) put(s.property("ADBE Vector Stroke Width"), a.strokeWidth);
                if (a.strokeColor) put(s.property("ADBE Vector Stroke Color"), [a.strokeColor[0], a.strokeColor[1], a.strokeColor[2], 1]);
                if (a.opacity !== undefined) put(s.property("ADBE Vector Stroke Opacity"), a.opacity);
                if (a.cap) s.property("ADBE Vector Stroke Line Cap").setValue(CAP[a.cap]);
                if (a.join) s.property("ADBE Vector Stroke Line Join").setValue(JOIN[a.join]);
                if (a.dashes !== undefined) {
                    var dg = s.property("ADBE Vector Stroke Dashes");
                    for (var q = dg.numProperties; q >= 1; q--) if (dg.property(q).matchName !== "ADBE Vector Stroke Offset") dg.property(q).remove();
                    if (a.dashes) { dg.addProperty("ADBE Vector Stroke Dash 1").setValue(a.dashes[0]); dg.addProperty("ADBE Vector Stroke Gap 1").setValue(a.dashes[1]); }
                }
            }
            for (k = 0; k < fl.length; k++) {
                if (a.fill !== undefined) fl[k].enabled = !!a.fill;
                if (a.fillColor) put(fl[k].property("ADBE Vector Fill Color"), [a.fillColor[0], a.fillColor[1], a.fillColor[2], 1]);
                if (a.opacity !== undefined) put(fl[k].property("ADBE Vector Fill Opacity"), a.opacity);
            }
            for (k = 0; k < tr.length; k++) {
                if (a.trimStart !== undefined) put(tr[k].property("ADBE Vector Trim Start"), a.trimStart);
                if (a.trimEnd !== undefined) put(tr[k].property("ADBE Vector Trim End"), a.trimEnd);
                if (a.trimOffset !== undefined) put(tr[k].property("ADBE Vector Trim Offset"), a.trimOffset);
            }
            out.push({ layer: L.name, strokes: st.length, fills: fl.length, trims: tr.length, created: did });
        }
        return { changed: out, skipped: skipped };
    } });
})();
