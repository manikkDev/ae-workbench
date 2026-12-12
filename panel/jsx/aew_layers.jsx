// v2 layer tools: create (solid, background, text, camera, light, shape), un-precompose, parent tools, switches, select, label.
(function () {
    // Shared placement rule of layer.null / layer.adjustment: spans the selection (or the comp) and sits above the topmost selected layer.
    AEW.place = function (comp, layer, sl, r) {
        layer.startTime = r.start; layer.inPoint = r.start; layer.outPoint = r.end;
        if (sl.length) layer.moveBefore(sl[0]);
        AEW.selectOnly(comp, layer);
    };
    // [r,g,b] in 0..1, validated at the trust boundary.
    AEW.rgb = function (c, what) {
        var i;
        if (!(c instanceof Array) || c.length < 3) AEW.fail((what || "color") + " must be [r,g,b] with values 0..1");
        for (i = 0; i < 3; i++) if (typeof c[i] !== "number" || isNaN(c[i]) || c[i] < 0 || c[i] > 1) AEW.fail((what || "color") + " must be [r,g,b] with values 0..1");
        return [c[0], c[1], c[2]];
    };
    AEW.skip = function (list, L, why) { list.push({ layer: L.name, index: L.index, why: why }); };
    function isCL(L) { return L instanceof CameraLayer || L instanceof LightLayer; }

    AEW.def("layer.solid", { label: "Solid", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), col = AEW.rgb(a.color || [0.5, 0.5, 0.5]);
        var name = a.name || AEW.uniqueLayerName(comp, "Solid");
        AEW.touch();
        var s = comp.layers.addSolid(col, name, comp.width, comp.height, comp.pixelAspect, comp.duration);
        AEW.place(comp, s, sl, r);
        return { layer: s.name, index: s.index, inPoint: s.inPoint, outPoint: s.outPoint, width: comp.width, height: comp.height, color: col };
    } });

    AEW.def("layer.background", { label: "Background", mutates: true, run: function (a) {
        var comp = AEW.needComp(), col = AEW.rgb(a.color || [0, 0, 0]);
        AEW.touch();
        var s = comp.layers.addSolid(col, "Background", comp.width, comp.height, comp.pixelAspect, comp.duration);
        s.moveToEnd(); s.startTime = 0; s.inPoint = 0; s.outPoint = comp.duration; s.locked = false;
        AEW.selectOnly(comp, s);
        return { layer: s.name, index: s.index, color: col };
    } });

    var JUST = { center: "CENTER_JUSTIFY", left: "LEFT_JUSTIFY", right: "RIGHT_JUSTIFY" };
    AEW.def("layer.text", { label: "Text", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), txt = a.text === undefined ? "Text" : String(a.text), j = a.justify || "center";
        if (!JUST[j]) AEW.fail("justify must be center, left or right");
        if (a.size !== undefined && (typeof a.size !== "number" || a.size < 1 || a.size > 1296)) AEW.fail("size must be 1..1296 px");
        var col = a.color ? AEW.rgb(a.color) : null;
        if (!txt.length) AEW.fail("Text is empty");
        AEW.touch();
        var t = comp.layers.addText(txt), sp = t.property("ADBE Text Properties").property("ADBE Text Document"), d = sp.value;
        if (a.size) d.fontSize = a.size;
        if (col) { d.applyFill = true; d.fillColor = col; }
        d.justification = ParagraphJustification[JUST[j]];
        sp.setValue(d);
        AEW.place(comp, t, sl, r);
        var rc = t.sourceRectAtTime(t.inPoint, false), tg = t.property("ADBE Transform Group");
        tg.property("ADBE Anchor Point").setValue([rc.left + rc.width / 2, rc.top + rc.height / 2, 0]);
        tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2, 0]);
        return { layer: t.name, index: t.index, inPoint: t.inPoint, outPoint: t.outPoint, font: sp.value.font, size: sp.value.fontSize };
    } });

    AEW.def("layer.camera", { label: "Camera", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), pr = a.preset || "50mm";
        var focal = { "35mm": 35, "50mm": 50, twoNode: 50 }[pr];
        if (!focal) AEW.fail("preset must be 35mm, 50mm or twoNode");
        var zoom = comp.width * focal / 36; // AE's own presets assume a 36 mm film width
        AEW.touch();
        var k = comp.layers.addCamera(AEW.uniqueLayerName(comp, "Camera " + (pr === "twoNode" ? "2-node" : pr)), [comp.width / 2, comp.height / 2]);
        var tg = k.property("ADBE Transform Group"), op = k.property("ADBE Camera Options Group");
        k.autoOrient = pr === "twoNode" ? AutoOrientType.CAMERA_OR_POINT_OF_INTEREST : AutoOrientType.NO_AUTO_ORIENT;
        op.property("ADBE Camera Zoom").setValue(zoom); op.property("ADBE Camera Focus Distance").setValue(zoom);
        tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2, -zoom]);
        if (pr === "twoNode") tg.property("ADBE Anchor Point").setValue([comp.width / 2, comp.height / 2, 0]);
        AEW.place(comp, k, sl, r);
        return { layer: k.name, index: k.index, zoom: zoom, focalLength: focal, twoNode: pr === "twoNode" };
    } });

    AEW.def("layer.light", { label: "Light", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), ty = a.type || "point";
        var lt = { point: "POINT", spot: "SPOT", ambient: "AMBIENT", parallel: "PARALLEL" }[ty];
        if (!lt) AEW.fail("type must be point, spot, ambient or parallel");
        AEW.touch();
        var k = comp.layers.addLight(AEW.uniqueLayerName(comp, ty.charAt(0).toUpperCase() + ty.substring(1) + " Light"), [comp.width / 2, comp.height / 2]);
        k.lightType = LightType[lt];
        AEW.place(comp, k, sl, r);
        return { layer: k.name, index: k.index, type: ty };
    } });

    AEW.def("layer.shape", { label: "Shape", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl), kind = a.kind || "rect";
        var shapeMN = { rect: "ADBE Vector Shape - Rect", ellipse: "ADBE Vector Shape - Ellipse", polygon: "ADBE Vector Shape - Star", star: "ADBE Vector Shape - Star", line: "ADBE Vector Shape - Group" }[kind];
        if (!shapeMN) AEW.fail("kind must be rect, ellipse, polygon, star or line");
        var size = a.size || [200, 200];
        if (!(size instanceof Array) || size.length < 2 || !(size[0] > 0) || !(size[1] > 0) || size[0] > 30000 || size[1] > 30000) AEW.fail("size must be [w,h] in px, both > 0");
        var fill = a.fill === undefined ? (kind === "line" ? null : [1, 1, 1]) : (a.fill === null ? null : AEW.rgb(a.fill, "fill"));
        var stroke = a.stroke === undefined || a.stroke === null ? null : AEW.rgb(a.stroke, "stroke");
        if (kind === "line" && !stroke) stroke = fill || [1, 1, 1]; // a line is only visible as a stroke
        if (kind === "line") fill = null;
        if (!fill && !stroke) AEW.fail("Give a fill or a stroke colour");
        var sw = a.strokeWidth === undefined ? 4 : a.strokeWidth, rnd = a.roundness || 0, pts = a.points || (kind === "star" ? 5 : 6);
        if (typeof sw !== "number" || sw < 0 || sw > 1000) AEW.fail("strokeWidth must be 0..1000");
        if (typeof pts !== "number" || pts < 3 || pts > 100) AEW.fail("points must be 3..100");
        AEW.touch();
        var L = comp.layers.addShape();
        L.name = AEW.uniqueLayerName(comp, kind.charAt(0).toUpperCase() + kind.substring(1));
        var grp = L.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); grp.name = kind;
        var vec = grp.property("ADBE Vectors Group"), sh = vec.addProperty(shapeMN), rad = Math.min(size[0], size[1]) / 2;
        if (kind === "rect") { sh.property("ADBE Vector Rect Size").setValue([size[0], size[1]]); sh.property("ADBE Vector Rect Roundness").setValue(rnd); }
        else if (kind === "ellipse") sh.property("ADBE Vector Ellipse Size").setValue([size[0], size[1]]);
        else if (kind === "line") { var s = new Shape(); s.vertices = [[-size[0] / 2, 0], [size[0] / 2, 0]]; s.closed = false; sh.property("ADBE Vector Shape").setValue(s); }
        else {
            sh.property("ADBE Vector Star Type").setValue(kind === "star" ? 1 : 2);
            sh.property("ADBE Vector Star Points").setValue(pts);
            sh.property("ADBE Vector Star Outer Radius").setValue(rad);
            if (kind === "star") sh.property("ADBE Vector Star Inner Radius").setValue(rad / 2);
            sh.property("ADBE Vector Star Outer Roundess").setValue(rnd);
        }
        if (stroke) { var st = vec.addProperty("ADBE Vector Graphic - Stroke"); st.property("ADBE Vector Stroke Color").setValue([stroke[0], stroke[1], stroke[2], 1]); st.property("ADBE Vector Stroke Width").setValue(sw); }
        if (fill) vec.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue([fill[0], fill[1], fill[2], 1]);
        var tg = L.property("ADBE Transform Group");
        tg.property("ADBE Anchor Point").setValue([0, 0, 0]); tg.property("ADBE Position").setValue([comp.width / 2, comp.height / 2, 0]);
        AEW.place(comp, L, sl, r);
        return { layer: L.name, index: L.index, kind: kind, size: [size[0], size[1]], fill: fill, stroke: stroke };
    } });

    // Copy the precomp's layers back into this comp at the same comp times, then remove the precomp layer (the item stays).
    AEW.def("layer.unprecompose", { label: "Un-precompose", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, why = [];
        if (sl.length !== 1 || !(sl[0].source instanceof CompItem)) AEW.fail("Select exactly one precomp layer");
        var P = sl[0], inner = P.source, tg = P.property("ADBE Transform Group");
        if (P.locked) AEW.fail("Layer '" + P.name + "' is locked");
        if (!inner.numLayers) AEW.fail("The precomp is empty");
        var pos = tg.property("ADBE Position").value, ap = tg.property("ADBE Anchor Point").value, sc = tg.property("ADBE Scale").value;
        if (Math.abs(pos[0] - ap[0]) > 0.001 || Math.abs(pos[1] - ap[1]) > 0.001) why.push("position offset");
        if (Math.abs(sc[0] - 100) > 0.001 || Math.abs(sc[1] - 100) > 0.001) why.push("scale");
        if (Math.abs(tg.property("ADBE Rotate Z").value) > 0.001) why.push("rotation");
        if (Math.abs(tg.property("ADBE Opacity").value - 100) > 0.001) why.push("opacity");
        for (i = 1; i <= tg.numProperties; i++) { var tp = tg.property(i); try { if (tp.numKeys || tp.expressionEnabled) { why.push("animated " + tp.name); } } catch (e) {} }
        if (P.property("ADBE Effect Parade").numProperties) why.push("effects");
        if (P.property("ADBE Mask Parade").numProperties) why.push("masks");
        if (P.threeDLayer) why.push("3D");
        if (P.timeRemapEnabled) why.push("time remap");
        if (P.stretch !== 100) why.push("time stretch");
        if (P.blendingMode !== BlendingMode.NORMAL) why.push("blending mode");
        if (P.trackMatteType !== TrackMatteType.NO_TRACK_MATTE || P.isTrackMatte) why.push("track matte");
        if (P.parent) why.push("parent");
        if (why.length) AEW.fail("The precomp layer has settings that cannot be carried over: " + why.join(", "), "Reset or remove them first, or keep the precomp");
        var off = P.startTime, pin = Math.min(P.inPoint, P.outPoint), pout = Math.max(P.inPoint, P.outPoint), made = [], map = {}, notes = [];
        var par = {}, j;
        for (i = 1; i <= inner.numLayers; i++) par[i] = inner.layer(i).parent ? inner.layer(i).parent.index : 0;
        AEW.touch();
        // 17.5 refuses copyToComp of a parented layer while an undo group is open: unlink inside the precomp
        // without compensation (values stay), copy, then link back the same way. Net change to the precomp: none.
        for (i = 1; i <= inner.numLayers; i++) if (par[i]) { var il = inner.layer(i), ilk = il.locked; if (ilk) il.locked = false; il.setParentWithJump(null); if (ilk) il.locked = true; }
        AEW.selectOnly(comp, P); // copyToComp inserts directly above the selected layer (seen in 17.5)
        for (i = 1; i <= inner.numLayers; i++) { // top first: each copy lands just above P, below the previous copies
            var src = inner.layer(i), lk = src.locked;
            try { src.copyToComp(comp); } catch (ce) { throw new Error("After Effects cannot copy '" + src.name + "' by script (" + (ce.message || ce) + "); nothing was changed"); }
            var c = comp.layer(P.index - 1);
            if (!c || c.name !== src.name) throw new Error("Could not find the copy of '" + src.name + "'; nothing was changed");
            if (lk) c.locked = false;
            c.startTime = src.startTime + off;
            var ni = Math.max(Math.min(src.inPoint, src.outPoint) + off, pin), no = Math.min(Math.max(src.inPoint, src.outPoint) + off, pout);
            if (no - ni < comp.frameDuration / 2) { c.remove(); notes.push(src.name + " is never visible through the precomp layer; not copied"); continue; }
            c.inPoint = ni; c.outPoint = no;
            map[i] = c; made.push({ layer: c, src: src, locked: lk });
        }
        for (i = 1; i <= inner.numLayers; i++) if (par[i]) { var jl = inner.layer(i), jlk = jl.locked; if (jlk) jl.locked = false; jl.setParentWithJump(inner.layer(par[i])); if (jlk) jl.locked = true; }
        for (j in map) if (map.hasOwnProperty(j) && par[j] && map[par[j]]) { // the copy kept its local values: re-link without compensation
            var ml = map[j], mlk = ml.locked; if (mlk) ml.locked = false; ml.setParentWithJump(map[par[j]]); if (mlk) ml.locked = true;
        }
        var names = [];
        for (i = 0; i < made.length; i++) { if (made[i].locked) made[i].layer.locked = true; names.push(made[i].layer.name); }
        var pname = P.name; P.remove();
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < made.length; i++) if (!made[i].layer.locked) made[i].layer.selected = true;
        return { moved: made.length, layers: names, removedLayer: pname, precompKept: inner.name, notes: notes };
    } });

    AEW.def("layer.parentToNull", { label: "Parent to new null", mutates: true, run: function (a) {
        return AEW.commands["layer.null"].run({ parent: true, name: a.name, threeD: a.threeD });
    } });

    AEW.def("layer.unparent", { label: "Unparent", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), keep = a.keepTransform !== false, done = [], skipped = [], todo = [], i;
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            if (sl[i].locked) AEW.skip(skipped, sl[i], "locked"); else if (!sl[i].parent) AEW.skip(skipped, sl[i], "no parent"); else todo.push(sl[i]);
        }
        if (!todo.length) AEW.fail("None of the selected layers can be unparented: " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) { if (keep) todo[i].parent = null; else todo[i].setParentWithJump(null); done.push(todo[i].name); }
        return { unparented: done, keepTransform: keep, skipped: skipped };
    } });

    // prop -> [layer attribute, applies(L) -> "" or why not]
    var SW = {
        motionBlur: ["motionBlur", function (L) { return isCL(L) ? "camera/light" : (!L.hasVideo ? "no picture" : ""); }],
        threeD: ["threeDLayer", function (L) { return isCL(L) ? "camera/light" : (!L.hasVideo ? "no picture" : ""); }],
        shy: ["shy", function () { return ""; }],
        solo: ["solo", function (L) { return isCL(L) ? "camera/light" : ""; }],
        guide: ["guideLayer", function () { return ""; }],
        collapse: ["collapseTransformation", function (L) { return ((L.source instanceof CompItem || L instanceof ShapeLayer) && L.canSetCollapseTransformation) ? "" : "only precomp and shape layers can collapse"; }],
        adjustment: ["adjustmentLayer", function (L) { return isCL(L) ? "camera/light" : (!L.hasVideo ? "no picture" : ""); }],
        lock: ["locked", function () { return ""; }],
        visible: ["enabled", function (L) { return (!isCL(L) && !L.hasVideo) ? "no video switch (audio only)" : ""; }],
        audio: ["audioEnabled", function (L) { return (!isCL(L) && L.hasAudio) ? "" : "no audio"; }]
    };
    AEW.def("layer.switch", { label: "Layer switch", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), sw = SW[a.prop], v = a.value === undefined ? "toggle" : a.value, todo = [], skipped = [], out = [], i;
        if (!sw) AEW.fail("prop must be motionBlur, threeD, shy, solo, guide, collapse, adjustment, lock, visible or audio");
        if (v !== true && v !== false && v !== "toggle") AEW.fail("value must be true, false or \"toggle\"");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) {
            var w = (sl[i].locked && a.prop !== "lock") ? "locked" : sw[1](sl[i]);
            if (w) AEW.skip(skipped, sl[i], w); else todo.push(sl[i]);
        }
        if (!todo.length) AEW.fail("None of the selected layers take this switch: " + skipped[0].why);
        AEW.touch();
        for (i = 0; i < todo.length; i++) {
            var nv = v === "toggle" ? !todo[i][sw[0]] : v;
            todo[i][sw[0]] = nv; out.push({ layer: todo[i].name, value: nv });
        }
        return { prop: a.prop, changed: out, skipped: skipped };
    } });

    // Selection is not part of AE's undo history, so this command is not an undo step.
    AEW.def("layer.select", { label: "Select layers", run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), mode = a.mode, pick = {}, i, j, n = comp.numLayers, L;
        if (!{ all: 1, none: 1, invert: 1, sameLabel: 1, sameType: 1, children: 1, above: 1, below: 1 }[mode]) AEW.fail("mode must be all, none, invert, sameLabel, sameType, children, above or below");
        if (mode !== "all" && mode !== "none" && mode !== "invert" && !sl.length) AEW.fail("Select at least one layer first");
        var labels = {}, types = {}, selIdx = {}, top = sl.length ? sl[0].index : 0, bottom = sl.length ? sl[sl.length - 1].index : 0;
        for (i = 0; i < sl.length; i++) { labels[sl[i].label] = 1; types[AEW.layerType(sl[i])] = 1; selIdx[sl[i].index] = 1; }
        for (i = 1; i <= n; i++) {
            L = comp.layer(i);
            if (mode === "all") pick[i] = 1;
            else if (mode === "invert") { if (!selIdx[i]) pick[i] = 1; }
            else if (mode === "sameLabel") { if (labels[L.label]) pick[i] = 1; }
            else if (mode === "sameType") { if (types[AEW.layerType(L)]) pick[i] = 1; }
            else if (mode === "above") { if (i < top) pick[i] = 1; }
            else if (mode === "below") { if (i > bottom) pick[i] = 1; }
            else if (mode === "children") { for (j = L.parent; j; j = j.parent) if (selIdx[j.index]) { pick[i] = 1; break; } }
        }
        var names = [], lockedSkipped = 0;
        for (i = 1; i <= n; i++) {
            L = comp.layer(i);
            var want = !!pick[i];
            if (want && L.locked) { lockedSkipped++; want = false; } // locked layers cannot be selected in the timeline either
            if (L.selected !== want) L.selected = want;
            if (want) names.push(L.name);
        }
        return { mode: mode, selected: names.length, layers: names, lockedSkipped: lockedSkipped };
    } });

    AEW.def("layer.label", { label: "Label colour", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), lb = a.label, todo = [], skipped = [], done = [], i;
        if (typeof lb !== "number" || lb < 0 || lb > 16 || Math.floor(lb) !== lb) AEW.fail("label must be an integer 0..16");
        if (!sl.length) AEW.fail("Select at least one layer");
        for (i = 0; i < sl.length; i++) if (sl[i].locked) AEW.skip(skipped, sl[i], "locked"); else todo.push(sl[i]);
        if (!todo.length) AEW.fail("All selected layers are locked");
        AEW.touch();
        for (i = 0; i < todo.length; i++) { todo[i].label = lb; done.push(todo[i].name); }
        return { label: lb, changed: done, skipped: skipped };
    } });

    // ---- section 9: precompose each selected layer on its own (move all attributes), stack order kept
    AEW.def("layer.precomposeEach", { label: "Precompose each", mutates: true, run: function () {
        var comp = AEW.needComp(), sl = AEW.sel(comp), todo = [], skipped = [], out = [], i;
        if (!sl.length) AEW.fail("Select the layers to precompose");
        for (i = 0; i < sl.length; i++) if (sl[i].locked) AEW.skip(skipped, sl[i], "locked"); else todo.push(sl[i]);
        if (!todo.length) AEW.fail("All selected layers are locked");
        var names = [];
        for (i = 0; i < todo.length; i++) names.push({ idx: todo[i].index, name: todo[i].name });
        AEW.touch();
        for (i = 0; i < names.length; i++) { // the precomp layer takes the same index, so the others' indices do not move
            var nc = comp.layers.precompose([names[i].idx], AEW.uniqueItemName(names[i].name + " Comp"), true);
            out.push({ layer: names[i].name, comp: nc.name, compId: nc.id, index: names[i].idx });
        }
        for (i = 1; i <= comp.numLayers; i++) comp.layer(i).selected = false;
        for (i = 0; i < out.length; i++) comp.layer(out[i].index).selected = true;
        return { precomposed: out, skipped: skipped };
    } });
})();
