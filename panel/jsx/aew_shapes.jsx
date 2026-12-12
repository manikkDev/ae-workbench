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
})();
