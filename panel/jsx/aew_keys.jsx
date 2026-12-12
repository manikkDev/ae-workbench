// Redundant-keyframe analysis and removal. The decision logic is lib/keyReduce.js (pure, unit-tested in Node);
// this file only reads AE keys into plain descriptors, applies removals, and proves the curve did not change.
(function () {
    $.evalFile(new File((new File($.fileName)).parent.fsName + "/lib/keyReduce.js"));
    var KR = KeyReduce;
    // Before/after render-value tolerance per unit, fixed in advance. Pixels is looser than the collinearity test because
    // AE evaluates spatial paths through arc-length tables: a removed collinear key moved mid-frame samples by 0.011 px in testing.
    var VERIFY = { pixels: 0.05, degrees: 0.001, percent: 0.001, color: 0.0001, generic: 0.0001 };
    function typeName(t) { return t === KeyframeInterpolationType.LINEAR ? "LINEAR" : (t === KeyframeInterpolationType.HOLD ? "HOLD" : "BEZIER"); }
    function numeric(p) {
        var t = p.propertyValueType;
        return t === PropertyValueType.OneD || t === PropertyValueType.TwoD || t === PropertyValueType.ThreeD || t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL || t === PropertyValueType.COLOR;
    }
    function unitOf(p) {
        var m = p.matchName;
        if (p.propertyValueType === PropertyValueType.COLOR) return "color";
        if (/Position|Anchor/.test(m)) return "pixels";
        if (/Rotate|Orientation/.test(m)) return "degrees";
        if (/Opacity|Scale/.test(m)) return "percent";
        return "generic";
    }
    function ownerLayer(p) { var x = p; while (x.parentProperty) x = x.parentProperty; return x; }
    function pathOf(p) { var parts = [], x = p; while (x.parentProperty) { parts.unshift(x.name); x = x.parentProperty; } return parts.join(" > "); }
    function describe(p) {
        var keys = [], i, sp = p.isSpatial, k;
        for (i = 1; i <= p.numKeys; i++) {
            k = { time: p.keyTime(i), value: p.keyValue(i), inType: typeName(p.keyInInterpolationType(i)), outType: typeName(p.keyOutInterpolationType(i)), roving: false };
            try { k.roving = p.keyRoving(i); } catch (e) {}
            if (sp) { k.inSpatialTangent = p.keyInSpatialTangent(i); k.outSpatialTangent = p.keyOutSpatialTangent(i); k.spatialAutoBezier = p.keySpatialAutoBezier(i); k.spatialContinuous = p.keySpatialContinuous(i); }
            keys.push(k);
        }
        return keys;
    }
    function targets(comp) {
        var out = [], sp = comp.selectedProperties, i, seen = {};
        function add(p) { if (p.propertyType === PropertyType.PROPERTY && numeric(p) && p.numKeys >= 3) { var id = ownerLayer(p).index + "|" + pathOf(p); if (!seen[id]) { seen[id] = 1; out.push(p); } } }
        for (i = 0; i < sp.length; i++) add(sp[i]);
        if (!out.length) { var sl = AEW.sel(comp); for (i = 0; i < sl.length; i++) AEW.walkProps(sl[i], add); } // nothing picked: every keyed property of the selected layers
        return out;
    }
    function compExpressions(comp) { var ex = []; AEW.eachExpr(comp, function (p, e) { ex.push(e); }); return ex; }
    function analyseAll(comp) {
        var ps = targets(comp), exprs = compExpressions(comp), res = [], i;
        if (!ps.length) AEW.fail("No keyframed properties with 3 or more keys in the selection", "Select layers or properties that have keyframes");
        for (i = 0; i < ps.length; i++) {
            var p = ps[i], sepLead = false, sepOn = false;
            try { sepLead = p.isSeparationLeader; sepOn = p.dimensionsSeparated; } catch (e) {}
            // Conservative: any expression in this comp that reads key count/index protects every property (cross-comp readers are not scanned).
            var a = KR.analyze(describe(p), { isSpatial: p.isSpatial, unit: unitOf(p), expressions: exprs, isSeparationLeader: sepLead, dimensionsSeparated: sepOn });
            var reasons = {}, k;
            for (k = 0; k < a.keys.length; k++) if (!a.keys[k].removable) reasons[a.keys[k].reason] = (reasons[a.keys[k].reason] || 0) + 1;
            res.push({ prop: p, layer: ownerLayer(p), analysis: a, info: { layer: ownerLayer(p).name, layerIndex: ownerLayer(p).index, property: pathOf(p), keys: p.numKeys, removable: a.removable.length, removableIndices: a.removable, protectedReasons: reasons, tolerance: KR.TOLERANCE[unitOf(p)], unit: unitOf(p) } });
        }
        return res;
    }
    function sample(p, fd) { // key times plus every half frame across the keyed span
        var t0 = p.keyTime(1), t1 = p.keyTime(p.numKeys), out = [], t, i;
        for (i = 1; i <= p.numKeys; i++) out.push({ t: p.keyTime(i), v: p.valueAtTime(p.keyTime(i), true) });
        for (t = t0; t <= t1 + 1e-9; t += fd / 2) out.push({ t: t, v: p.valueAtTime(t, true) });
        return out;
    }
    function maxDiff(a, b) { var m = 0, i, d; if (typeof a === "number") return Math.abs(a - b); for (i = 0; i < a.length; i++) { d = Math.abs(a[i] - b[i]); if (d > m) m = d; } return m; }

    AEW.def("keys.analyze", { label: "Find redundant keyframes", run: function () {
        var comp = AEW.needComp(), r = analyseAll(comp), out = [], total = 0, i;
        for (i = 0; i < r.length; i++) { out.push(r[i].info); total += r[i].info.removable; }
        return { properties: out, removableTotal: total, rule: "Only interior keys on straight linear segments are candidates; holds, eased/bezier, roving, spatially curved and expression-observed keys are protected." };
    } });

    AEW.def("keys.reduce", { label: "Remove redundant keyframes", mutates: true, run: function () {
        var comp = AEW.needComp(), r = analyseAll(comp), out = [], total = 0, i, k, worst = 0;
        for (i = 0; i < r.length; i++) {
            var p = r[i].prop, rem = r[i].analysis.removable;
            if (!rem.length) continue;
            if (r[i].layer.locked) AEW.fail("Layer '" + r[i].layer.name + "' is locked", "Unlock it or deselect it");
        }
        for (i = 0; i < r.length; i++) {
            p = r[i].prop; rem = r[i].analysis.removable;
            if (!rem.length) continue;
            var before = sample(p, comp.frameDuration), tol = VERIFY[r[i].info.unit], n0 = p.numKeys;
            AEW.touch();
            for (k = 0; k < rem.length; k++) p.removeKey(rem[k]); // already highest index first
            for (k = 0; k < before.length; k++) {
                var d = maxDiff(before[k].v, p.valueAtTime(before[k].t, true));
                if (d > worst) worst = d;
                if (d > tol) throw new Error("Curve changed on " + r[i].info.layer + " > " + r[i].info.property + " at " + before[k].t.toFixed(4) + "s (diff " + d + "); nothing was kept"); // dispatch rolls back
            }
            total += n0 - p.numKeys;
            out.push({ layer: r[i].info.layer, property: r[i].info.property, before: n0, after: p.numKeys, samplesChecked: before.length });
        }
        return { removed: total, properties: out, maxDeviation: worst };
    } });
})();
