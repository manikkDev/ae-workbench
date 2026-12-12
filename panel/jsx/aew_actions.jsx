// One-click layer actions: null, adjustment layer, precompose, parent-to-null.
// Shared rules: no selection -> full comp duration at top of stack; with selection -> spans the
// selected range and sits directly above the topmost selected layer. The new layer ends up selected.
(function () {
    function place(comp, layer, sl, r) {
        layer.startTime = r.start;
        layer.inPoint = r.start;
        layer.outPoint = r.end;
        if (sl.length) layer.moveBefore(sl[0]);
        AEW.selectOnly(comp, layer);
    }
    function any3D(sl) { for (var i = 0; i < sl.length; i++) if (sl[i].threeDLayer) return true; return false; }

    AEW.def("layer.null", { label: "Null", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl);
        var name = a.name || AEW.uniqueLayerName(comp, "Null");
        AEW.touch();
        var n = comp.layers.addNull(comp.duration);
        n.name = name;
        if (a.threeD === true || (a.threeD !== false && any3D(sl))) n.threeDLayer = true;
        place(comp, n, sl, r);
        var parented = [], skipped = [], i;
        if (a.parent) { // explicit only: never re-parent silently
            for (i = 0; i < sl.length; i++) {
                if (sl[i].locked) { skipped.push({ index: sl[i].index, name: sl[i].name, why: "locked" }); continue; }
                if (sl[i].parent) { skipped.push({ index: sl[i].index, name: sl[i].name, why: "already has a parent" }); continue; }
                sl[i].parent = n; parented.push(sl[i].name);
            }
        }
        return { layer: n.name, index: n.index, inPoint: n.inPoint, outPoint: n.outPoint, is3D: n.threeDLayer, parented: parented, skipped: skipped };
    } });

    AEW.def("layer.adjustment", { label: "Adjustment Layer", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), r = AEW.range(comp, sl);
        var name = a.name || AEW.uniqueLayerName(comp, "Adjustment");
        AEW.touch();
        var s = comp.layers.addSolid([1, 1, 1], name, comp.width, comp.height, comp.pixelAspect, comp.duration);
        s.adjustmentLayer = true;
        s.name = name;
        place(comp, s, sl, r);
        return { layer: s.name, index: s.index, inPoint: s.inPoint, outPoint: s.outPoint, width: comp.width, height: comp.height };
    } });

    AEW.def("layer.precompose", { label: "Precompose", mutates: true, run: function (a) {
        var comp = AEW.needComp(), sl = AEW.sel(comp), i, l;
        if (!sl.length) AEW.fail("Nothing selected", "Select one or more layers to precompose");
        var want = {}, added = [], warnings = [], locked = [];
        for (i = 0; i < sl.length; i++) want[sl[i].index] = true;
        if (a.includeMattes !== false) { // keep track-matte pairs together
            for (i = 0; i < sl.length; i++) {
                l = sl[i];
                if (l.trackMatteType && l.trackMatteType !== TrackMatteType.NO_TRACK_MATTE && l.index > 1 && !want[l.index - 1]) {
                    want[l.index - 1] = true; added.push(comp.layer(l.index - 1).name + " (matte of " + l.name + ")");
                }
                if (l.isTrackMatte && l.index < comp.numLayers && !want[l.index + 1]) {
                    want[l.index + 1] = true; added.push(comp.layer(l.index + 1).name + " (uses " + l.name + " as matte)");
                }
            }
        }
        var idx = [], layers = [];
        for (i = 1; i <= comp.numLayers; i++) if (want[i]) { idx.push(i); layers.push(comp.layer(i)); if (comp.layer(i).locked) locked.push(comp.layer(i).name); }
        if (locked.length) AEW.fail("Locked layers cannot be precomposed: " + locked.join(", "), "Unlock them or deselect them");
        for (i = 0; i < layers.length; i++) {
            l = layers[i];
            if (l.parent && !want[l.parent.index]) warnings.push(l.name + " is parented to " + l.parent.name + " outside the selection; the link is dropped and it may shift");
        }
        for (i = 1; i <= comp.numLayers; i++) {
            l = comp.layer(i);
            if (!want[i] && l.parent && want[l.parent.index]) warnings.push(l.name + " (not selected) is parented to " + l.parent.name + ", which moves into the precomp");
        }
        for (i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) { warnings.push("Selection is not contiguous; stacking order against the layers in between changes"); break; }
        var leave = !!a.leaveAttributes;
        if (leave) { // host rule: only one layer, and it needs a source
            var ok = idx.length === 1 && layers[0].source && !(layers[0] instanceof TextLayer) && !(layers[0] instanceof ShapeLayer);
            if (!ok) AEW.fail("Leave attributes needs exactly one footage, solid or precomp layer", "Use move-all-attributes for this selection");
        }
        var r = AEW.range(comp, layers);
        var name = AEW.uniqueItemName(a.name || (layers.length === 1 ? layers[0].name + " Comp" : "Pre-comp"));
        AEW.touch();
        var nc = comp.layers.precompose(idx, name, !leave);
        var outer = null;
        for (i = 1; i <= comp.numLayers; i++) if (comp.layer(i).source === nc) { outer = comp.layer(i); break; }
        if (a.trim && !leave && r.end > r.start) { // precomp only as long as its contents
            for (i = 1; i <= nc.numLayers; i++) nc.layer(i).startTime -= r.start;
            nc.duration = r.end - r.start;
            if (outer) { outer.startTime = r.start; }
        }
        if (outer) AEW.selectOnly(comp, outer);
        return { comp: nc.name, compId: nc.id, width: nc.width, height: nc.height, duration: nc.duration, layerIndex: outer ? outer.index : null,
                 moved: idx.length, added: added, warnings: warnings, leaveAttributes: leave, trimmed: !!(a.trim && !leave) };
    } });
})();
